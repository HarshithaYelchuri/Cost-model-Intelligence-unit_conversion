"""Deterministic contract-based validation for cost models (unit_cost baseline, rule engine)."""

from __future__ import annotations

import json
import logging
import re
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.cost_model_flags import FlagCode
from app.domain.cost_model_status import CM_APPROVED, CM_PENDING, CM_VALIDATED, normalize_cost_model_status
from app.models.contract import Contract, ContractExtractedIngredient, ContractRawExtraction, ContractTerm
from app.models.cost_model import CostModel, IngredientLineItem, ManufacturingLineItem
from app.models.validation import ValidationCheck, ValidationReport
from app.services.azure_openai_service import azure_openai_service
from app.services.cost_model_extraction import (
    match_contract_extracted_ingredient,
    match_contract_extracted_for_manufacturing_line,
    normalize_row_key_name,
)
from app.services.ingredient_allowable_period import allowable_change_period_months_from_rules
from app.services.ingredient_workflow import _period_key_to_date

log = logging.getLogger(__name__)


def _v(code: FlagCode, message: str, details: dict[str, Any] | None = None) -> dict[str, Any]:
    out: dict[str, Any] = {"flag_code": code.value, "message": message}
    if details:
        out["details"] = details
    return out


def _cap_rate_of_change_pct(roc: float) -> float:
    """Bound % change for NUMERIC(5,2) column (max ~±999.99) when prior cost is tiny vs current."""
    cap = 999.99
    if roc > cap:
        return cap
    if roc < -cap:
        return -cap
    return float(roc)


UNIT_ALIASES: dict[str, str] = {
    "g": "g",
    "gram": "g",
    "grams": "g",
    "kg": "kg",
    "kilogram": "kg",
    "kilograms": "kg",
    "lb": "lb",
    "lbs": "lb",
    "pound": "lb",
    "pounds": "lb",
    "oz": "oz",
    "ounce": "oz",
    "ounces": "oz",
    "l": "l",
    "liter": "l",
    "litre": "l",
    "ml": "ml",
    "milliliter": "ml",
    "millilitre": "ml",
    # Common packaging — cannot convert to mass without pack size; alias to skip mismatch
    "cs": "cs",
    "case": "cs",
    "cases": "cs",
    "ea": "ea",
    "each": "ea",
}


def _canon_unit(u: str | None) -> str | None:
    if not u:
        return None
    k = str(u).strip().lower()
    return UNIT_ALIASES.get(k, k)


def _convert_unit_cost(unit_cost: float, from_u: str | None, to_u: str | None) -> tuple[float | None, bool]:
    """Express the same $/canonical-unit price in target unit (e.g. $/kg -> $/g)."""
    fu, tu = _canon_unit(from_u), _canon_unit(to_u)
    if not fu or not tu or fu == tu:
        return unit_cost, True
    # Incompatible economic units (case vs mass): cannot convert without pack metadata
    if ("cs" in (fu, tu) or "ea" in (fu, tu)) and fu != tu:
        return None, False
    factors: dict[tuple[str, str], float] = {
        ("kg", "g"): 1 / 1000.0,
        ("g", "kg"): 1000.0,
        ("l", "ml"): 1 / 1000.0,
        ("ml", "l"): 1000.0,
        ("lb", "oz"): 1 / 16.0,
        ("oz", "lb"): 16.0,
        # Mass ↔ mass (lb/kg/g/oz)
        ("lb", "g"): 1 / 453.592,
        ("g", "lb"): 453.592,
        ("oz", "g"): 1 / 28.3495,
        ("g", "oz"): 28.3495,
        ("lb", "kg"): 1 / 0.453592,
        ("kg", "lb"): 0.453592,
        ("kg", "oz"): 35.274,
        ("oz", "kg"): 1 / 35.274,
    }
    f = factors.get((fu, tu))
    if f is None:
        return None, False
    return unit_cost * f, True


def _iter_rules(blob: dict | list | None) -> list[dict[str, Any]]:
    if not blob:
        return []
    if isinstance(blob, list):
        return [x for x in blob if isinstance(x, dict)]
    if isinstance(blob, dict):
        r = blob.get("rules")
        if isinstance(r, list):
            return [x for x in r if isinstance(x, dict)]
        if blob.get("rule_type"):
            return [blob]
    return []


def _positive_unit_price(raw: Any) -> float | None:
    """Treat non-positive prices as missing so we fall back to contract extract."""
    if raw is None:
        return None
    try:
        v = float(raw)
    except (TypeError, ValueError):
        return None
    if v <= 0:
        return None
    return v


def _prior_from_cei_simple(cei: ContractExtractedIngredient | None) -> float | None:
    """Simple flow: prior = contract extracted_price (no unit conversion)."""
    if not cei or cei.extracted_price is None:
        return None
    return _positive_unit_price(cei.extracted_price)


def _baseline_price_from_cei(cei: ContractExtractedIngredient | None) -> float | None:
    """
    Contract baseline for first cost model (no previous month): ``extracted_price``, else common keys in ``rules``
    (LLM sometimes omits the column but leaves base_price/cost in rules).
    """
    if not cei:
        return None
    p = _prior_from_cei_simple(cei)
    if p is not None:
        return p
    rules = cei.rules
    if isinstance(rules, dict):
        for key in (
            "base_price",
            "cost",
            "list_price",
            "unit_price",
            "negotiated_price",
            "contract_price",
        ):
            q = _positive_unit_price(rules.get(key))
            if q is not None:
                return q
    return None


# --- Optional / legacy: unit-aligned prior (commented — enable if you need lb↔kg etc.) ---
# def _prior_from_cei_unit_aligned(
#     cei: ContractExtractedIngredient | None,
#     model_unit: str | None,
# ) -> float | None:
#     if not cei or cei.extracted_price is None:
#         return None
#     p = _positive_unit_price(cei.extracted_price)
#     if p is None:
#         return None
#     contract_unit = cei.extracted_unit
#     pu, ok = _convert_unit_cost(p, contract_unit, model_unit)
#     if ok:
#         return pu
#     if not model_unit:
#         return p
#     return p


def _normalize_zero_quantity(line: IngredientLineItem) -> None:
    """Business rule: quantity 0 is treated as 10; refresh total_cost when unit_cost is present."""
    if line.quantity is None:
        return
    try:
        if float(line.quantity) != 0.0:
            return
    except (TypeError, ValueError):
        return
    line.quantity = 10.0
    if line.unit_cost is not None:
        try:
            line.total_cost = float(line.quantity) * float(line.unit_cost)
        except (TypeError, ValueError):
            pass


def sync_ingredient_line_legacy_status(line: IngredientLineItem) -> None:
    vs, rs = line.validation_status, line.review_status
    if vs in ("UNMATCHED", "FLAGGED"):
        line.status = "Flagged"
    elif vs == "PASSED" and rs == "APPROVED":
        line.status = "Approved"
    elif rs == "APPROVED":
        line.status = "Approved"
    else:
        line.status = "Pending"


def sync_manufacturing_line_legacy_status(line: ManufacturingLineItem) -> None:
    vs, rs = line.validation_status, line.review_status
    if vs in ("UNMATCHED", "FLAGGED"):
        line.status = "Flagged"
    elif vs == "PASSED" and rs == "APPROVED":
        line.status = "Approved"
    elif rs == "APPROVED":
        line.status = "Approved"
    else:
        line.status = "Pending"


def _find_prior_manufacturing_line(
    prev_lines: list[ManufacturingLineItem],
    line: ManufacturingLineItem,
) -> ManufacturingLineItem | None:
    if line.contract_extracted_ingredient_id:
        for p in prev_lines:
            if p.contract_extracted_ingredient_id == line.contract_extracted_ingredient_id:
                return p
    n = normalize_row_key_name(line.item)
    for p in prev_lines:
        if normalize_row_key_name(p.item) == n:
            return p
    return None


def _match_cei(
    line: IngredientLineItem,
    ceis: list[ContractExtractedIngredient],
) -> ContractExtractedIngredient | None:
    return match_contract_extracted_ingredient(
        ceis,
        contract_extracted_ingredient_id=line.contract_extracted_ingredient_id,
        ingredient_id=line.ingredient_id,
        ingredient_name=line.ingredient_name or "",
    )


async def get_baseline_prices(
    db: AsyncSession,
    cost_model: CostModel,
) -> dict[UUID, tuple[float, str | None]]:
    """
    Baseline unit prices keyed by ingredient_id as (unit_cost, unit) for unit alignment.

    Exactly one source per cost model:
    1. Previous model — if previous_cost_model_id is set (that model's ingredient lines).
    2. Else — contract (contract_extracted_ingredients matched_ingredient_id + extracted_price).
    """
    out: dict[UUID, tuple[float, str | None]] = {}
    if cost_model.previous_cost_model_id:
        r = await db.execute(
            select(IngredientLineItem).where(
                IngredientLineItem.cost_model_id == cost_model.previous_cost_model_id
            )
        )
        for li in r.scalars().all():
            if li.ingredient_id is not None and li.unit_cost is not None:
                out[li.ingredient_id] = (float(li.unit_cost), li.unit)
        return out
    if cost_model.contract_id:
        r = await db.execute(
            select(ContractExtractedIngredient).where(
                ContractExtractedIngredient.contract_id == cost_model.contract_id
            )
        )
        for cei in r.scalars().all():
            if cei.matched_ingredient_id is not None and cei.extracted_price is not None:
                out[cei.matched_ingredient_id] = (float(cei.extracted_price), cei.extracted_unit)
    return out


def _allowable_pct_from_cei(cei: ContractExtractedIngredient | None) -> float:
    """
    Allowable % cap from CEI.rules.allowable_change_frequency (0–100), or legacy keys.
    """

    if not cei or not cei.rules:
        return 100.0

    rules = cei.rules

    if not isinstance(rules, dict):
        return 100.0

    v = rules.get("allowable_change_frequency")
    if v is not None:
        try:
            f = float(v)
        except (TypeError, ValueError):
            f = None
        else:
            if 0 <= f <= 100:
                return f
            # Legacy: stored 0/1 frequency code
            if f in (0.0, 1.0) and f == int(f):
                return 100.0

    for key in ("allowable_percentage", "allowable_percent", "max_price_change_percent"):
        lv = rules.get(key)
        if lv is not None:
            try:
                x = float(lv)
            except (TypeError, ValueError):
                continue
            if 0 <= x <= 100:
                return x

    return 100.0


def _period_code_label(code: int) -> str:
    return {
        0: "fixed",
        1: "monthly",
        3: "quarterly",
        4: "quarterly",
        6: "semi-annual",
        12: "annual",
    }.get(int(code), "")


def _allowable_frequency_display(cei: ContractExtractedIngredient | None, allowable_pct: float) -> str:
    """
    Maps CEI rules + numeric cap to ingredient_line_items.allowable_change_frequency (VARCHAR 50).
    Rules store period 12 for both annual cadence and fixed pricing; use % cap to label.
    """
    cap = f"{allowable_pct:.2f}%"
    if not cei:
        return cap[:50]
    period_lbl = ""
    blob = cei.rules
    if isinstance(blob, dict):
        pc = blob.get("allowable_change_period")
        if pc is None:
            pc = blob.get("allowable_frequency_period")
        if pc is not None:
            try:
                ic = int(float(pc))
                if ic == 12 and allowable_pct <= 0:
                    period_lbl = "fixed"
                else:
                    period_lbl = _period_code_label(ic)
            except (TypeError, ValueError):
                period_lbl = ""
    if period_lbl:
        return f"{period_lbl} ({cap})"[:50]
    return f"≤{cap} Δ"[:50]


def _cadence_word_from_cei(cei: ContractExtractedIngredient | None) -> str:
    """e.g. monthly, quarterly — from rules.allowable_change_period."""
    if not cei or not isinstance(cei.rules, dict):
        return ""
    blob = cei.rules
    pc = blob.get("allowable_change_period")
    if pc is None:
        pc = blob.get("allowable_frequency_period")
    if pc is None:
        return ""
    try:
        ic = int(float(pc))
    except (TypeError, ValueError):
        return ""
    return _period_code_label(ic)


def _match_pricing_term_for_line(
    cei: ContractExtractedIngredient | None,
    line: IngredientLineItem,
    terms: list[ContractTerm],
) -> ContractTerm | None:
    """Best-effort Pricing term whose text relates to this ingredient (for clause / page display)."""
    pricing = [t for t in terms if getattr(t, "category", None) == "Pricing"]
    if not pricing:
        return None
    name_key = normalize_row_key_name(line.ingredient_name or "")
    cei_key = normalize_row_key_name(cei.extracted_name) if cei else ""
    name_compact = name_key.replace(" ", "").replace("-", "") if name_key else ""
    cei_compact = cei_key.replace(" ", "").replace("-", "") if cei_key else ""
    best: tuple[int, ContractTerm] | None = None
    for t in pricing:
        ev = (t.extracted_value or "").lower()
        ev_compact = ev.replace(" ", "").replace("-", "")
        score = 0
        if name_compact and len(name_compact) > 2 and name_compact in ev_compact:
            score += 18
        if cei_compact and len(cei_compact) > 2 and cei_compact in ev_compact:
            score += 18
        for tok in name_key.split():
            if len(tok) >= 4 and tok in ev:
                score += 4
        if score > 0 and (best is None or score > best[0]):
            best = (score, t)
    if best:
        return best[1]
    for t in pricing:
        ev = (t.extracted_value or "").lower()
        if any(
            k in ev
            for k in (
                "price adjustment",
                "price change",
                "escalation",
                "annual adjustment",
                "monthly",
                "quarterly",
            )
        ):
            return t
    return None


def _format_term_ref(term: ContractTerm) -> str:
    parts = [term.clause.strip()] if term.clause else []
    pr = (term.page_ref or "").strip()
    if pr:
        parts.append(f"p. {pr}")
    return " · ".join(parts) if parts else ""


def _linked_terms_to_clause_ref(linked: list[Any]) -> str | None:
    """Format LLM linked_contract_terms for ValidationCheck.clause_ref (max 255)."""
    parts: list[str] = []
    for lt in linked or []:
        if not isinstance(lt, dict):
            continue
        cl = str(lt.get("clause") or "").strip()
        pr = str(lt.get("page_ref") or "").strip()
        if cl and pr:
            parts.append(f"{cl} (p. {pr})")
        elif cl:
            parts.append(cl)
        elif pr:
            parts.append(f"p. {pr}")
    if not parts:
        return None
    return " · ".join(parts)[:255]


def _sanitize_summary_link_label(label: str) -> str:
    """Labels appear inside [[kind:uuid|label]] — no ] or [[ sequences."""
    s = (label or "").replace("[[", "").replace("]]", "").strip()
    return (s[:200] if s else "View in contract")


def strip_summary_link_tokens(text: str) -> str:
    """Remove deep-link tokens for plain-text rollups / tooltips."""
    if not text:
        return ""
    return re.sub(
        r"\[\[(?:term|cei):[0-9a-f-]{36}\|[^\]]*\]\]",
        "",
        text,
        flags=re.IGNORECASE,
    ).strip()


def _find_contract_term_id(
    terms: list[ContractTerm],
    clause: str | None,
    page_ref: str | None,
) -> UUID | None:
    cn = (clause or "").strip().lower()
    pr = (page_ref or "").strip().lower()
    if not cn and not pr:
        return None
    if cn:
        for t in terms:
            tc = (t.clause or "").strip().lower()
            tp = (t.page_ref or "").strip().lower()
            if tc == cn:
                if not pr or tp == pr:
                    return t.id
        for t in terms:
            tc = (t.clause or "").strip().lower()
            tp = (t.page_ref or "").strip().lower()
            if cn in tc or tc in cn:
                if not pr or tp == pr:
                    return t.id
    if pr:
        for t in terms:
            tp = (t.page_ref or "").strip().lower()
            if tp == pr:
                return t.id
    return None


def _append_contract_deep_link_tokens(
    summary: str,
    *,
    terms: list[ContractTerm],
    linked_contract_terms: list[Any] | None,
    line: IngredientLineItem | ManufacturingLineItem,
    cei_label: str | None,
    fallback_term_id: UUID | None,
) -> str:
    """Append [[term:uuid|label]] and [[cei:uuid|label]] for frontend contract navigation."""
    out = (summary or "").strip()
    seen_term: set[str] = set()
    chunks: list[str] = []

    if linked_contract_terms:
        for lt in linked_contract_terms:
            if not isinstance(lt, dict):
                continue
            tid = _find_contract_term_id(
                terms,
                str(lt.get("clause") or "") or None,
                str(lt.get("page_ref") or "") or None,
            )
            if not tid or str(tid) in seen_term:
                continue
            seen_term.add(str(tid))
            cl = str(lt.get("clause") or "").strip()
            pr = str(lt.get("page_ref") or "").strip()
            if cl and pr:
                lbl = _sanitize_summary_link_label(f"{cl} (p. {pr})")
            else:
                lbl = _sanitize_summary_link_label(cl or pr or "Contract term")
            chunks.append(f"[[term:{tid}|{lbl}]]")

    if fallback_term_id and str(fallback_term_id) not in seen_term:
        t_obj = next((x for x in terms if x.id == fallback_term_id), None)
        if t_obj:
            lbl = _sanitize_summary_link_label(_format_term_ref(t_obj) or t_obj.clause or "Contract term")
            chunks.append(f"[[term:{fallback_term_id}|{lbl}]]")

    if line.contract_extracted_ingredient_id:
        uid = line.contract_extracted_ingredient_id
        lbl = _sanitize_summary_link_label(
            cei_label or "Extracted pricing line",
        )
        chunks.append(f"[[cei:{uid}|{lbl}]]")

    if chunks:
        return (out + (" " if out else "") + " ".join(chunks)).strip()
    return out


def _is_negligible_deviation_vs_prior(
    unit_cost: float | None,
    resolved_prior: float | None,
    roc: float | None,
) -> bool:
    """
    True when there is no meaningful price change vs prior baseline (treat as deviation = 0 for messaging).

    When prior or current price is missing, we do not report a month-over-month deviation.
    """
    if resolved_prior is None or unit_cost is None:
        return True
    try:
        rp = float(resolved_prior)
        uc = float(unit_cost)
    except (TypeError, ValueError):
        return True
    if rp <= 0:
        return True
    # Absolute $ match or tiny float drift
    if abs(uc - rp) <= max(1e-6, abs(rp) * 1e-12):
        return True
    if roc is None:
        return True
    try:
        r = float(roc)
    except (TypeError, ValueError):
        return True
    return abs(r) < 1e-6


def _within_limit_price_change_summary(
    cm: CostModel,
    line: IngredientLineItem,
    cei: ContractExtractedIngredient | None,
    roc: float | None,
    allowable_pct: float,
    prior_line: IngredientLineItem | None,
    term_ref: str | None,
) -> str:
    """Summary when |deviation %| > 0 but ≤ allowable % (PASSED) — not used when deviation ≈ 0."""
    roc_s = f"{float(roc):+.2f}%" if roc is not None else "0%"
    cap_s = f"{float(allowable_pct):.2f}%"
    cadence = _cadence_word_from_cei(cei) or "contract"
    allow_col = (line.allowable_change_frequency or "").strip()
    freq_phrase = allow_col if allow_col else f"{cadence} cap ({cap_s})"

    if cm.previous_cost_model_id and prior_line is not None:
        ref_phrase = "vs the prior month"
    elif cm.previous_cost_model_id:
        ref_phrase = "vs the prior cost model period"
    else:
        ref_phrase = "vs the contract baseline"

    core = (
        f"Deviation {roc_s} {ref_phrase}; within the allowable change frequency/limit ({freq_phrase})."
    )
    if term_ref:
        core = f"{core} Contract: {term_ref}."
    return core


async def _fetch_latest_contract_raw_excerpt(db: AsyncSession, contract_id: UUID) -> str:
    r = await db.execute(
        select(ContractRawExtraction)
        .where(ContractRawExtraction.contract_id == contract_id)
        .order_by(ContractRawExtraction.created_at.desc())
        .limit(1)
    )
    m = r.scalar_one_or_none()
    if not m or not m.payload:
        return ""
    try:
        return json.dumps(m.payload, default=str)[:80_000]
    except (TypeError, ValueError):
        return str(m.payload)[:80_000]


def _issues_to_linked_contract_terms(issues: list[Any] | None) -> list[dict[str, str]]:
    """Map compliance LLM issue rows to {clause, page_ref} for term-id resolution."""
    out: list[dict[str, str]] = []
    if not isinstance(issues, list):
        return out
    for iss in issues:
        if not isinstance(iss, dict):
            continue
        clause = str(iss.get("contract_section") or iss.get("clause") or "").strip()
        pr = str(iss.get("page_ref") or "").strip()
        tr = str(iss.get("term_reference") or "").strip()
        if not clause and tr:
            clause = tr[:500]
        if clause or pr:
            out.append({"clause": clause, "page_ref": pr})
    return out


def _ctx_fallback_term_id(ctx: dict[str, Any]) -> UUID | None:
    ft_raw = ctx.get("fallback_term_id")
    if isinstance(ft_raw, UUID):
        return ft_raw
    if ft_raw:
        try:
            return UUID(str(ft_raw))
        except ValueError:
            return None
    return None


def _llm_issues_to_violations(issues: list[Any]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    if not isinstance(issues, list):
        return out
    for iss in issues:
        if not isinstance(iss, dict):
            continue
        typ = str(iss.get("type") or FlagCode.PRICE_DEVIATION.value)
        desc = (
            str(iss.get("description") or "").strip()
            or str(iss.get("error") or "").strip()
            or str(iss.get("what") or "").strip()
        )
        details = {k: v for k, v in iss.items() if k != "type" and v is not None}
        out.append(
            {
                "flag_code": typ,
                "message": desc or typ,
                "details": details,
            }
        )
    return out


def _find_prior_ingredient_line(
    prev_lines: list[IngredientLineItem],
    line: IngredientLineItem,
) -> IngredientLineItem | None:
    if line.ingredient_id:
        for p in prev_lines:
            if p.ingredient_id == line.ingredient_id:
                return p
    if line.contract_extracted_ingredient_id:
        for p in prev_lines:
            if p.contract_extracted_ingredient_id == line.contract_extracted_ingredient_id:
                return p
    n = normalize_row_key_name(line.ingredient_name)
    for p in prev_lines:
        if normalize_row_key_name(p.ingredient_name) == n:
            return p
    return None


def _anchor_month_index(cm: CostModel) -> int | None:
    """Calendar month bucket as year*12+month for cadence deltas between cost models."""
    for raw in (cm.period, cm.target_period):
        d = _period_key_to_date(str(raw or "").strip())
        if d is not None:
            return d.year * 12 + d.month
    if cm.initiated_on is not None:
        d = cm.initiated_on
        return d.year * 12 + d.month
    if cm.uploaded_at is not None:
        d = cm.uploaded_at.date()
        return d.year * 12 + d.month
    return None


def _unit_prices_meaningfully_differ(newer: float | None, older: float | None) -> bool:
    pu = _positive_unit_price(newer)
    po = _positive_unit_price(older)
    if pu is None or po is None or po <= 0:
        return False
    roc = (pu - po) / po * 100.0
    return not _is_negligible_deviation_vs_prior(pu, po, roc)


def _ingredient_line_human_approved(li: IngredientLineItem | None) -> bool:
    """Cadence anchor uses reviewer-approved rows only (Review column APPROVED)."""
    if li is None:
        return False
    return (li.review_status or "").strip().upper() == "APPROVED"


def _last_adjustment_month_for_ingredient_chain(
    chain: list[CostModel],
    lines_by_cm: dict[UUID, list[IngredientLineItem]],
    template: IngredientLineItem,
    cei: ContractExtractedIngredient | None,
) -> tuple[int | None, str | None]:
    """
    Month index of the most recent **human-approved** price move: meaningful MoM change where the
    newer period's line has review_status APPROVED, else oldest-on-chain vs contract baseline when
    that oldest line is approved. Skips (current, immediate predecessor). Pending / unreviewed
    months do not reset the quarterly (or other) cadence clock.
    """
    if len(chain) < 2:
        return None, None
    for j in range(1, len(chain)):
        if j == 1:
            continue
        newer_cm, older_cm = chain[j - 1], chain[j]
        li_new = _find_prior_ingredient_line(lines_by_cm.get(newer_cm.id, []), template)
        li_old = _find_prior_ingredient_line(lines_by_cm.get(older_cm.id, []), template)
        if li_new is None or li_old is None:
            continue
        if not _ingredient_line_human_approved(li_new):
            continue
        try:
            uc_n = float(li_new.unit_cost) if li_new.unit_cost is not None else None
            uc_o = float(li_old.unit_cost) if li_old.unit_cost is not None else None
        except (TypeError, ValueError):
            continue
        if _unit_prices_meaningfully_differ(uc_n, uc_o):
            mi = _anchor_month_index(newer_cm)
            lbl = (newer_cm.period or newer_cm.target_period or "").strip() or None
            return mi, lbl
    oldest_cm = chain[-1]
    li_o = _find_prior_ingredient_line(lines_by_cm.get(oldest_cm.id, []), template)
    if li_o is None or li_o.unit_cost is None or not cei:
        return None, None
    if not _ingredient_line_human_approved(li_o):
        return None, None
    try:
        uc_o = float(li_o.unit_cost)
    except (TypeError, ValueError):
        return None, None
    base = _baseline_price_from_cei(cei)
    if base is None or not _unit_prices_meaningfully_differ(uc_o, base):
        return None, None
    return _anchor_month_index(oldest_cm), (oldest_cm.period or oldest_cm.target_period or "").strip() or None


async def _load_cost_model_chain_newest_first(db: AsyncSession, cm: CostModel) -> list[CostModel]:
    ordered_ids: list[UUID] = []
    seen: set[UUID] = set()
    cur: CostModel | None = cm
    while cur is not None and cur.id not in seen:
        seen.add(cur.id)
        ordered_ids.append(cur.id)
        pid = cur.previous_cost_model_id
        if not pid:
            break
        r = await db.execute(select(CostModel).where(CostModel.id == pid))
        cur = r.scalar_one_or_none()
    if not ordered_ids:
        return []
    r2 = await db.execute(select(CostModel).where(CostModel.id.in_(ordered_ids)))
    by_id = {m.id: m for m in r2.scalars().all()}
    return [by_id[i] for i in ordered_ids if i in by_id]


def _cadence_period_violation_message(
    period_months: int,
    last_period_label: str | None,
    cadence_word: str,
) -> str:
    ref = last_period_label or "the last reviewer-approved adjustment"
    return (
        f"Price changed vs the prior cost model, but the contract allows adjustments on a {cadence_word} basis "
        f"(every {period_months} month(s)). The last reviewer-approved price move for this line was in {ref}; "
        "this period is too soon for another adjustment."
    )


async def assert_previous_cost_model_approved_for_validation(db: AsyncSession, cm: CostModel) -> None:
    """Block validation when a chained previous-period model exists but is not yet Approved."""
    pid = cm.previous_cost_model_id
    if not pid:
        return
    prev_r = await db.execute(select(CostModel).where(CostModel.id == pid))
    prev = prev_r.scalar_one_or_none()
    if not prev:
        raise ValueError(
            "The previous cost model referenced by this model is missing. "
            "Fix the version chain before running validation."
        )
    if cm.contract_id and prev.contract_id and cm.contract_id != prev.contract_id:
        raise ValueError(
            "The previous cost model is not linked to the same contract as this model."
        )
    if normalize_cost_model_status(prev.status) != CM_APPROVED:
        prev_label = (prev.period or prev.name or "the prior period").strip()
        raise ValueError(
            f"Validation cannot run until the previous cost model for this contract ({prev_label}) "
            f'is approved (current status: {prev.status or "unknown"}).'
        )


async def run_contract_validation(
    db: AsyncSession,
    cost_model_id: UUID,
    reviewer_id: UUID | None = None,
) -> ValidationReport:
    cm_r = await db.execute(select(CostModel).where(CostModel.id == cost_model_id))
    cm = cm_r.scalar_one_or_none()
    if not cm:
        raise ValueError(f"Cost model {cost_model_id} not found")
    if not cm.contract_id:
        raise ValueError("Cost model has no contract_id")

    await assert_previous_cost_model_approved_for_validation(db, cm)

    cei_r = await db.execute(
        select(ContractExtractedIngredient).where(ContractExtractedIngredient.contract_id == cm.contract_id)
    )
    ceis = list(cei_r.scalars().all())

    terms_r = await db.execute(select(ContractTerm).where(ContractTerm.contract_id == cm.contract_id))
    terms = list(terms_r.scalars().all())

    prev_lines: list[IngredientLineItem] = []
    if cm.previous_cost_model_id:
        pl_r = await db.execute(
            select(IngredientLineItem).where(
                IngredientLineItem.cost_model_id == cm.previous_cost_model_id
            )
        )
        prev_lines = list(pl_r.scalars().all())

    cm_chain = await _load_cost_model_chain_newest_first(db, cm)
    chain_cm_ids = [c.id for c in cm_chain]
    ingredient_lines_by_cm: dict[UUID, list[IngredientLineItem]] = {}
    if chain_cm_ids:
        chain_ili_r = await db.execute(
            select(IngredientLineItem).where(IngredientLineItem.cost_model_id.in_(chain_cm_ids))
        )
        for li in chain_ili_r.scalars().all():
            ingredient_lines_by_cm.setdefault(li.cost_model_id, []).append(li)

    lines_r = await db.execute(
        select(IngredientLineItem).where(IngredientLineItem.cost_model_id == cost_model_id)
    )
    lines = list(lines_r.scalars().all())

    report_r = await db.execute(select(ValidationReport).where(ValidationReport.cost_model_id == cost_model_id))
    report = report_r.scalar_one_or_none()
    if not report:
        report = ValidationReport(
            cost_model_id=cost_model_id,
            cost_model_name=cm.name,
            vendor_name=cm.vendor_name,
            status="In Progress",
            reviewed_by=reviewer_id,
        )
        db.add(report)
        await db.flush()
    else:
        report.status = "In Progress"
        old_chk = await db.execute(select(ValidationCheck).where(ValidationCheck.report_id == report.id))
        for c in old_chk.scalars().all():
            await db.delete(c)
        await db.flush()

    any_flagged = False
    any_unmatched = False
    pending_llm: list[tuple[IngredientLineItem | ManufacturingLineItem, dict[str, Any], str]] = []
    pending_llm_within_limit: list[tuple[IngredientLineItem, dict[str, Any]]] = []
    ingredient_pass_clause_refs: dict[UUID, str] = {}
    cadence_extras_after_llm: list[tuple[IngredientLineItem, dict[str, Any]]] = []

    for line in lines:
        _normalize_zero_quantity(line)
        violations: list[dict[str, Any]] = []
        cei = _match_cei(line, ceis)
        has_contract_row = cei is not None

        if not has_contract_row:
            violations.append(
                _v(
                    FlagCode.NEW_INGREDIENT,
                    "Ingredient not found in previous cost model or contract extract",
                )
            )
            violations.append(_v(FlagCode.NO_CONTRACT_MATCH, "No contract line matched this ingredient"))
            line.validation_status = "UNMATCHED"
            line.review_status = "PENDING"
            line.violations = violations
            line.rate_of_change = None
            line.prior_cost = None
            sync_ingredient_line_legacy_status(line)
            any_unmatched = True
            continue

        if cei and not line.contract_extracted_ingredient_id:
            line.contract_extracted_ingredient_id = cei.id

        # model_unit = line.unit
        # contract_unit = cei.extracted_unit if cei else None
        # unit_ok = True
        # if cei and model_unit and contract_unit:
        #     _, unit_ok = _convert_unit_cost(1.0, contract_unit, model_unit)
        #     if not unit_ok:
        #         violations.append(
        #             _v(
        #                 FlagCode.UNIT_MISMATCH,
        #                 f"Cannot convert contract unit {contract_unit!r} to model unit {model_unit!r}",
        #             )
        #         )
        # elif prior_line and not cei and model_unit and prior_line.unit:
        #     _, unit_ok = _convert_unit_cost(1.0, prior_line.unit, model_unit)
        #     if not unit_ok:
        #         violations.append(
        #             _v(
        #                 FlagCode.UNIT_MISMATCH,
        #                 f"Cannot convert prior model unit {prior_line.unit!r} to model unit {model_unit!r}",
        #             )
        #         )

        # Prior source:
        # - No previous_cost_model_id (root / first upload): contract_extracted_ingredients.extracted_price
        #   for the matched CEI row (contract_id on cost model), then baseline_map by ingredient_id.
        # # - With previous_cost_model_id: prior month line, then baseline_map, then CEI as last resort.
        resolved_prior: float | None = None
        prior_line = _find_prior_ingredient_line(prev_lines, line) if prev_lines else None
        if prior_line and prior_line.unit_cost is not None:
            p = _positive_unit_price(prior_line.unit_cost)
            if p is not None:
                resolved_prior = float(p)
        if resolved_prior is None:
            resolved_prior = _baseline_price_from_cei(cei)

        line.prior_cost = resolved_prior

        unit_cost = float(line.unit_cost) if line.unit_cost is not None else None
        roc: float | None = None
        # % change vs baseline (contract price or prior month's unit cost): (current − prior) / prior × 100
        if unit_cost is not None and resolved_prior is not None and resolved_prior > 0:
            roc = (unit_cost - resolved_prior) / resolved_prior * 100.0
            line.rate_of_change = _cap_rate_of_change_pct(roc)
        else:
            roc = None
            line.rate_of_change = None

        # if resolved_prior is None:
        #     _prior_msg = (
        #         "No baseline unit cost from previous cost model"
        #         if cm.previous_cost_model_id
        #         else "No baseline unit cost from contract extract"
        #     )
        #     violations.append(_v(FlagCode.PRIOR_COST_MISSING, _prior_msg))

        # if unit_cost is None:
        #     violations.append(_v(FlagCode.PRIOR_COST_MISSING, "Model unit_cost is required for validation"))

        allowable_pct = _allowable_pct_from_cei(cei)
        if cei:
            line.allowable_change_frequency = _allowable_frequency_display(cei, allowable_pct)

        roc_exceeds = (
            cei is not None
            and roc is not None
            and allowable_pct is not None
            and abs(roc) > allowable_pct
        )

        period_months = (
            allowable_change_period_months_from_rules(cei.rules if isinstance(cei.rules, dict) else None)
            if cei
            else None
        )
        cadence_violates = False
        cadence_violation_entry: dict[str, Any] | None = None
        if (
            period_months is not None
            and period_months > 0
            and cei is not None
            and unit_cost is not None
            and not _is_negligible_deviation_vs_prior(unit_cost, resolved_prior, roc)
        ):
            last_mi, last_lbl = _last_adjustment_month_for_ingredient_chain(
                cm_chain, ingredient_lines_by_cm, line, cei
            )
            cur_mi = _anchor_month_index(cm)
            if (
                last_mi is not None
                and cur_mi is not None
                and cur_mi >= last_mi
                and (cur_mi - last_mi) < period_months
            ):
                cadence_violates = True
                cw = _cadence_word_from_cei(cei) or f"{period_months}-month"
                cadence_violation_entry = _v(
                    FlagCode.CADENCE_PERIOD_VIOLATION,
                    _cadence_period_violation_message(period_months, last_lbl, cw),
                    {
                        "allowable_change_period_months": period_months,
                        "last_approved_adjustment_period": last_lbl,
                        "current_period": cm.period or cm.target_period,
                        "months_since_last_adjustment": cur_mi - last_mi,
                    },
                )

        if roc_exceeds or cadence_violates:
            line.validation_status = "FLAGGED"
            line.review_status = "PENDING"
            line.violations = []
            line.agent_summary = None

            any_flagged = True

            if roc_exceeds:
                matched_flag_term = _match_pricing_term_for_line(cei, line, terms) if cei else None
                pending_llm.append(
                    (
                        line,
                        {
                            "rate_of_change": roc,
                            "allowable_pct": allowable_pct,
                            "unit_cost": unit_cost,
                            "prior_cost": resolved_prior,
                            "cei": {
                                "extracted_name": cei.extracted_name if cei else None,
                                "extracted_price": float(cei.extracted_price) if cei and cei.extracted_price else None,
                                "extracted_unit": cei.extracted_unit if cei else None,
                                "rules": cei.rules if cei else None,
                            },
                            "fallback_term_id": matched_flag_term.id if matched_flag_term else None,
                            "cei_label": (cei.extracted_name or "")[:200] if cei else None,
                        },
                        "ingredient",
                    )
                )

            if cadence_violates and cadence_violation_entry is not None:
                if roc_exceeds:
                    cadence_extras_after_llm.append((line, cadence_violation_entry))
                else:
                    line.violations = [cadence_violation_entry]
                    matched_cd_term = _match_pricing_term_for_line(cei, line, terms) if cei else None
                    line.agent_summary = _append_contract_deep_link_tokens(
                        cadence_violation_entry["message"],
                        terms=terms,
                        linked_contract_terms=None,
                        line=line,
                        cei_label=(cei.extracted_name or "")[:200] if cei else None,
                        fallback_term_id=matched_cd_term.id if matched_cd_term else None,
                    ) or str(cadence_violation_entry.get("message") or "")

        else:
            line.validation_status = "PASSED"
            line.review_status = "APPROVED"
            line.violations = []
            line.agent_summary = None

            # Negligible deviation vs prior → leave agent_summary empty ("all checks passed" in UI).
            # Non-zero deviation but |roc| ≤ allowable → explain deviation + contract refs.
            deviation_nonzero = not _is_negligible_deviation_vs_prior(
                unit_cost, resolved_prior, roc
            )
            within_limit_detail = deviation_nonzero and cei is not None
            if within_limit_detail:
                matched_term = _match_pricing_term_for_line(cei, line, terms)
                term_ref = _format_term_ref(matched_term) if matched_term else None
                pending_llm_within_limit.append(
                    (
                        line,
                        {
                            "rate_of_change": roc,
                            "allowable_pct": allowable_pct,
                            "unit_cost": unit_cost,
                            "prior_cost": resolved_prior,
                            "cei": {
                                "extracted_name": cei.extracted_name if cei else None,
                                "extracted_price": float(cei.extracted_price)
                                if cei and cei.extracted_price
                                else None,
                                "extracted_unit": cei.extracted_unit if cei else None,
                                "rules": cei.rules if cei else None,
                            },
                            "fallback_summary": _within_limit_price_change_summary(
                                cm, line, cei, float(roc), allowable_pct, prior_line, term_ref
                            ),
                            "fallback_clause_ref": term_ref,
                            "fallback_term_id": matched_term.id if matched_term else None,
                            "cei_label": (cei.extracted_name or "")[:200] if cei else None,
                        },
                    )
                )

        sync_ingredient_line_legacy_status(line)

    prev_mfg_lines: list[ManufacturingLineItem] = []
    if cm.previous_cost_model_id:
        pm_r = await db.execute(
            select(ManufacturingLineItem).where(
                ManufacturingLineItem.cost_model_id == cm.previous_cost_model_id
            )
        )
        prev_mfg_lines = list(pm_r.scalars().all())

    mfg_r = await db.execute(
        select(ManufacturingLineItem).where(ManufacturingLineItem.cost_model_id == cost_model_id)
    )
    mfg_lines = list(mfg_r.scalars().all())

    for mline in mfg_lines:
        violations: list[dict[str, Any]] = []
        mcei = match_contract_extracted_for_manufacturing_line(
            ceis,
            contract_extracted_ingredient_id=mline.contract_extracted_ingredient_id,
            item_name=mline.item or "",
        )
        has_contract_row = mcei is not None

        if not has_contract_row:
            violations.append(
                _v(
                    FlagCode.NEW_INGREDIENT,
                    "Manufacturing line not found in previous cost model or contract extract",
                )
            )
            violations.append(_v(FlagCode.NO_CONTRACT_MATCH, "No contract line matched this manufacturing cost"))
            mline.validation_status = "UNMATCHED"
            mline.review_status = "PENDING"
            mline.violations = violations
            mline.allowable_change_frequency = None
            # No CEI → no allowable % label; still show MoM prior / ROC when previous month exists
            prior_um = _find_prior_manufacturing_line(prev_mfg_lines, mline) if prev_mfg_lines else None
            resolved_um: float | None = None
            if prior_um and prior_um.cost is not None:
                p0 = _positive_unit_price(prior_um.cost)
                if p0 is not None:
                    resolved_um = float(p0)
            mline.prior_cost = resolved_um
            line_cost_um = float(mline.cost) if mline.cost is not None else None
            if (
                line_cost_um is not None
                and resolved_um is not None
                and resolved_um > 0
            ):
                roc_um = (line_cost_um - resolved_um) / resolved_um * 100.0
                mline.rate_of_change = _cap_rate_of_change_pct(roc_um)
            else:
                mline.rate_of_change = None
            sync_manufacturing_line_legacy_status(mline)
            any_unmatched = True
            continue

        if mcei and not mline.contract_extracted_ingredient_id:
            mline.contract_extracted_ingredient_id = mcei.id

        resolved_prior_m: float | None = None
        prior_mline = _find_prior_manufacturing_line(prev_mfg_lines, mline) if prev_mfg_lines else None
        if prior_mline and prior_mline.cost is not None:
            p = _positive_unit_price(prior_mline.cost)
            if p is not None:
                resolved_prior_m = float(p)
        if resolved_prior_m is None:
            resolved_prior_m = _baseline_price_from_cei(mcei)

        mline.prior_cost = resolved_prior_m

        line_cost = float(mline.cost) if mline.cost is not None else None
        roc_m: float | None = None
        if line_cost is not None and resolved_prior_m is not None and resolved_prior_m > 0:
            roc_m = (line_cost - resolved_prior_m) / resolved_prior_m * 100.0
            mline.rate_of_change = _cap_rate_of_change_pct(roc_m)
        else:
            roc_m = None
            mline.rate_of_change = None

        allowable_pct_m = _allowable_pct_from_cei(mcei)
        if mcei:
            mline.allowable_change_frequency = _allowable_frequency_display(mcei, allowable_pct_m)

        roc_exceeds_m = (
            mcei is not None
            and roc_m is not None
            and allowable_pct_m is not None
            and abs(roc_m) > allowable_pct_m
        )

        if roc_exceeds_m:
            mline.validation_status = "FLAGGED"
            mline.review_status = "PENDING"
            mline.violations = []
            mline.agent_summary = None
            any_flagged = True
            pending_llm.append(
                (
                    mline,
                    {
                        "rate_of_change": roc_m,
                        "allowable_pct": allowable_pct_m,
                        "unit_cost": line_cost,
                        "prior_cost": resolved_prior_m,
                        "cei": {
                            "extracted_name": mcei.extracted_name if mcei else None,
                            "extracted_price": float(mcei.extracted_price) if mcei and mcei.extracted_price else None,
                            "extracted_unit": mcei.extracted_unit if mcei else None,
                            "rules": mcei.rules if mcei else None,
                        },
                    },
                    "manufacturing",
                )
            )
        else:
            mline.validation_status = "PASSED"
            mline.review_status = "APPROVED"
            mline.violations = []
            mline.agent_summary = None

        sync_manufacturing_line_legacy_status(mline)

    overall_summary: str = ""
    llm_configured = azure_openai_service.is_configured()
    need_shared_llm_payload = llm_configured and (bool(pending_llm) or bool(pending_llm_within_limit))

    cei_payload: list[dict[str, Any]] = []
    terms_payload: list[dict[str, Any]] = []
    raw_excerpt = ""
    contract_record_excerpt = ""

    if need_shared_llm_payload:
        cei_payload = [
            {
                "extracted_name": c.extracted_name,
                "extracted_price": float(c.extracted_price) if c.extracted_price is not None else None,
                "extracted_unit": c.extracted_unit,
                "rules": c.rules,
            }
            for c in ceis
        ]
        terms_payload = [
            {
                "clause": t.clause,
                "category": t.category,
                "extracted_value": t.extracted_value,
                "page_ref": t.page_ref,
                "llm_enrichment": t.llm_enrichment,
            }
            for t in terms
        ]
        raw_excerpt = await _fetch_latest_contract_raw_excerpt(db, cm.contract_id)
        contract_rec_r = await db.execute(select(Contract).where(Contract.id == cm.contract_id))
        contract_row = contract_rec_r.scalar_one_or_none()
        if contract_row:
            contract_record_excerpt = json.dumps(
                {
                    "title": contract_row.title,
                    "type": contract_row.type,
                    "start_date": str(contract_row.start_date),
                    "end_date": str(contract_row.end_date),
                    "vendor_name": contract_row.vendor_name,
                    "contract_metadata": contract_row.contract_metadata,
                },
                default=str,
            )

    if pending_llm and llm_configured:
        flagged_payload: list[dict[str, Any]] = []
        for row, ctx, kind in pending_llm:
            display_name = row.ingredient_name if kind == "ingredient" else (row.item or "")
            flagged_payload.append(
                {
                    "ingredient_name": display_name,
                    "line_kind": kind,
                    "unit_cost": ctx.get("unit_cost"),
                    "prior_cost": ctx.get("prior_cost"),
                    "rate_of_change_pct": ctx.get("rate_of_change"),
                    "allowable_change_pct": ctx.get("allowable_pct"),
                    "contract_extracted": ctx.get("cei"),
                }
            )
        try:
            parsed = azure_openai_service.compliance_validate_flagged_ingredients(
                flagged_payload,
                cei_payload,
                terms_payload,
                raw_excerpt,
                contract_record_excerpt,
            )
            overall_summary = str(parsed.get("overall_summary") or "")

            llm_by_key: dict[str, dict[str, Any]] = {}
            for entry in parsed.get("ingredients") or []:
                if not isinstance(entry, dict):
                    continue
                name = str(entry.get("ingredient_name") or "").strip()
                if name:
                    llm_by_key[normalize_row_key_name(name)] = entry

            for row, ctx, kind in pending_llm:
                name_for_key = row.ingredient_name if kind == "ingredient" else (row.item or "")
                key = normalize_row_key_name(name_for_key)
                entry = llm_by_key.get(key)
                if not entry and name_for_key:
                    low = key.lower()
                    for k, v in llm_by_key.items():
                        if k.lower() == low or k in low or low in k:
                            entry = v
                            break

                roc = ctx.get("rate_of_change") or 0
                lim = ctx.get("allowable_pct") or 0
                fallback_msg = f"Change {float(roc):.2f}% exceeds allowable {float(lim):.2f}%"

                if entry and isinstance(entry.get("issues"), list):
                    parsed_v = _llm_issues_to_violations(entry["issues"])
                    issue_list = entry.get("issue_list") or []
                    if parsed_v:
                        row.violations = parsed_v
                    elif issue_list:
                        row.violations = [
                            _v(FlagCode.PRICE_DEVIATION, str(x), None) for x in issue_list if str(x).strip()
                        ]
                    else:
                        row.violations = [
                            _v(
                                FlagCode.PRICE_DEVIATION,
                                fallback_msg,
                                {"limit": lim, "rate_of_change": roc},
                            )
                        ]
                    summary_base = str(entry.get("summary") or "").strip()
                    linked_flag = _issues_to_linked_contract_terms(
                        entry.get("issues") if isinstance(entry.get("issues"), list) else None
                    )
                    f_tid = _ctx_fallback_term_id(ctx)
                    row.agent_summary = _append_contract_deep_link_tokens(
                        summary_base,
                        terms=terms,
                        linked_contract_terms=linked_flag or None,
                        line=row,
                        cei_label=ctx.get("cei_label"),
                        fallback_term_id=f_tid,
                    ) or (summary_base or None)
                else:
                    row.violations = [
                        _v(
                            FlagCode.PRICE_DEVIATION,
                            fallback_msg,
                            {"limit": lim, "rate_of_change": roc},
                        )
                    ]
                    f_tid = _ctx_fallback_term_id(ctx)
                    row.agent_summary = _append_contract_deep_link_tokens(
                        fallback_msg,
                        terms=terms,
                        linked_contract_terms=None,
                        line=row,
                        cei_label=ctx.get("cei_label"),
                        fallback_term_id=f_tid,
                    )
        except Exception as exc:
            log.warning("Compliance LLM batch failed, using deterministic violations: %s", exc)
            for row, ctx, _kind in pending_llm:
                roc = ctx.get("rate_of_change") or 0
                lim = ctx.get("allowable_pct") or 0
                fallback_msg = f"Change {float(roc):.2f}% exceeds allowable {float(lim):.2f}% (LLM error)"
                row.violations = [
                    _v(
                        FlagCode.PRICE_DEVIATION,
                        fallback_msg,
                        {"limit": lim, "rate_of_change": roc},
                    )
                ]
                f_tid = _ctx_fallback_term_id(ctx)
                row.agent_summary = _append_contract_deep_link_tokens(
                    fallback_msg,
                    terms=terms,
                    linked_contract_terms=None,
                    line=row,
                    cei_label=ctx.get("cei_label"),
                    fallback_term_id=f_tid,
                )
    elif pending_llm:
        for row, ctx, _kind in pending_llm:
            roc = ctx.get("rate_of_change") or 0
            lim = ctx.get("allowable_pct") or 0
            fallback_msg = (
                f"Change {float(roc):.2f}% exceeds allowable {float(lim):.2f}% (Azure OpenAI not configured)"
            )
            row.violations = [
                _v(
                    FlagCode.PRICE_DEVIATION,
                    fallback_msg,
                    {"limit": lim, "rate_of_change": roc},
                )
            ]
            f_tid = _ctx_fallback_term_id(ctx)
            row.agent_summary = _append_contract_deep_link_tokens(
                fallback_msg,
                terms=terms,
                linked_contract_terms=None,
                line=row,
                cei_label=ctx.get("cei_label"),
                fallback_term_id=f_tid,
            )

    for row, extra_v in cadence_extras_after_llm:
        if not row.violations:
            row.violations = []
        row.violations.append(extra_v)

    within_limit_overall_from_llm = ""
    if pending_llm_within_limit and llm_configured:
        within_rows: list[dict[str, Any]] = []
        for line, ctx in pending_llm_within_limit:
            within_rows.append(
                {
                    "ingredient_name": line.ingredient_name,
                    "unit_cost": ctx.get("unit_cost"),
                    "prior_cost": ctx.get("prior_cost"),
                    "rate_of_change_pct": ctx.get("rate_of_change"),
                    "allowable_change_pct": ctx.get("allowable_pct"),
                    "contract_extracted": ctx.get("cei"),
                    "validation_outcome": "WITHIN_ALLOWABLE_LIMIT",
                }
            )
        try:
            parsed_wl = azure_openai_service.compliance_summarize_within_limit_ingredients(
                within_rows,
                cei_payload,
                terms_payload,
                raw_excerpt,
                contract_record_excerpt,
            )
            wl_os = str(parsed_wl.get("overall_summary") or "")
            within_limit_overall_from_llm = wl_os
            if wl_os.strip():
                overall_summary = (
                    (overall_summary.strip() + "\n\n" + wl_os.strip())
                    if overall_summary.strip()
                    else wl_os.strip()
                )

            wl_by_key: dict[str, dict[str, Any]] = {}
            for entry in parsed_wl.get("ingredients") or []:
                if not isinstance(entry, dict):
                    continue
                name = str(entry.get("ingredient_name") or "").strip()
                if name:
                    wl_by_key[normalize_row_key_name(name)] = entry

            for line, ctx in pending_llm_within_limit:
                key = normalize_row_key_name(line.ingredient_name or "")
                entry = wl_by_key.get(key)
                if not entry and line.ingredient_name:
                    low = key.lower()
                    for k, v in wl_by_key.items():
                        if k.lower() == low or k in low or low in k:
                            entry = v
                            break

                summary_text = str(entry.get("summary") or "").strip() if entry else ""
                linked = entry.get("linked_contract_terms") if entry else None
                cref_llm = _linked_terms_to_clause_ref(linked if isinstance(linked, list) else [])

                if not summary_text:
                    summary_text = str(ctx.get("fallback_summary") or "").strip()

                ft_raw = ctx.get("fallback_term_id")
                f_tid: UUID | None = ft_raw if isinstance(ft_raw, UUID) else None
                if f_tid is None and ft_raw:
                    try:
                        f_tid = UUID(str(ft_raw))
                    except ValueError:
                        f_tid = None

                line.agent_summary = _append_contract_deep_link_tokens(
                    summary_text,
                    terms=terms,
                    linked_contract_terms=linked if isinstance(linked, list) else None,
                    line=line,
                    cei_label=ctx.get("cei_label"),
                    fallback_term_id=f_tid,
                ) or None

                if cref_llm:
                    ingredient_pass_clause_refs[line.id] = cref_llm
                else:
                    fb = ctx.get("fallback_clause_ref")
                    if fb:
                        ingredient_pass_clause_refs[line.id] = str(fb)[:255]
        except Exception as exc:
            log.warning("Within-limit compliance LLM failed, using deterministic summaries: %s", exc)
            for line, ctx in pending_llm_within_limit:
                fb = str(ctx.get("fallback_summary") or "")
                ft_raw = ctx.get("fallback_term_id")
                f_tid: UUID | None = ft_raw if isinstance(ft_raw, UUID) else None
                if f_tid is None and ft_raw:
                    try:
                        f_tid = UUID(str(ft_raw))
                    except ValueError:
                        f_tid = None
                line.agent_summary = _append_contract_deep_link_tokens(
                    fb,
                    terms=terms,
                    linked_contract_terms=None,
                    line=line,
                    cei_label=ctx.get("cei_label"),
                    fallback_term_id=f_tid,
                ) or None
                fbref = ctx.get("fallback_clause_ref")
                if fbref:
                    ingredient_pass_clause_refs[line.id] = str(fbref)[:255]
    elif pending_llm_within_limit:
        for line, ctx in pending_llm_within_limit:
            fb = str(ctx.get("fallback_summary") or "")
            ft_raw = ctx.get("fallback_term_id")
            f_tid: UUID | None = ft_raw if isinstance(ft_raw, UUID) else None
            if f_tid is None and ft_raw:
                try:
                    f_tid = UUID(str(ft_raw))
                except ValueError:
                    f_tid = None
            line.agent_summary = _append_contract_deep_link_tokens(
                fb,
                terms=terms,
                linked_contract_terms=None,
                line=line,
                cei_label=ctx.get("cei_label"),
                fallback_term_id=f_tid,
            ) or None
            fbref = ctx.get("fallback_clause_ref")
            if fbref:
                ingredient_pass_clause_refs[line.id] = str(fbref)[:255]

    within_limit_notes: list[str] = []
    for line, _ctx in pending_llm_within_limit:
        note = strip_summary_link_tokens((line.agent_summary or "").strip())
        if len(note) > 240:
            note = note[:237] + "..."
        within_limit_notes.append(f"{line.ingredient_name}: {note}")

    if within_limit_notes and not within_limit_overall_from_llm.strip():
        block = "Within allowable limits — price updates vs prior reference: " + "; ".join(
            within_limit_notes[:30]
        )
        overall_summary = (
            (overall_summary.strip() + "\n\n" if overall_summary.strip() else "") + block
        )

    checks: list[ValidationCheck] = []

    for line in lines:

        if line.validation_status == "UNMATCHED":
            checks.append(
                ValidationCheck(
                    report_id=report.id,
                    check_name=f"Ingredient: {line.ingredient_name}",
                    category="ingredient",
                    result="Fail",
                    expected="Baseline or contract match",
                    actual="NEW_INGREDIENT",
                    variance="",
                    explanation="NEW_INGREDIENT; NO_CONTRACT_MATCH",
                )
            )

        elif line.validation_status == "PASSED":
            uc = float(line.unit_cost) if line.unit_cost is not None else None
            expl = (line.agent_summary or "").strip() or "All checks passed."
            cref = ingredient_pass_clause_refs.get(line.id)

            checks.append(
                ValidationCheck(
                    report_id=report.id,
                    check_name=f"Ingredient: {line.ingredient_name}",
                    category="ingredient",
                    result="Pass",
                    expected="Compliant",
                    actual=str(uc),
                    variance=f"{line.rate_of_change or 0}%",
                    explanation=expl,
                    clause_ref=cref,
                )
            )

        else:
            viols = line.violations if isinstance(line.violations, list) else []
            msgs: list[str] = []
            for v in viols:
                if isinstance(v, dict) and v.get("message"):
                    msgs.append(str(v["message"]))
                elif isinstance(v, str):
                    msgs.append(v)
            explanation = "; ".join(msgs) if msgs else "FLAGGED"
            checks.append(
                ValidationCheck(
                    report_id=report.id,
                    check_name=f"Ingredient: {line.ingredient_name}",
                    category="ingredient",
                    result="Fail",
                    expected="No violations",
                    actual=json.dumps(viols, default=str)[:2000],
                    variance=f"{line.rate_of_change or 0}%",
                    explanation=explanation,
                )
            )

    for mline in mfg_lines:
        if mline.validation_status == "UNMATCHED":
            checks.append(
                ValidationCheck(
                    report_id=report.id,
                    check_name=f"Manufacturing: {mline.item}",
                    category="manufacturing",
                    result="Fail",
                    expected="Baseline or contract match",
                    actual="UNMATCHED_MANUFACTURING",
                    variance="",
                    explanation="UNMATCHED_MANUFACTURING; NO_CONTRACT_MATCH",
                )
            )
        elif mline.validation_status == "PASSED":
            cst = float(mline.cost) if mline.cost is not None else None
            checks.append(
                ValidationCheck(
                    report_id=report.id,
                    check_name=f"Manufacturing: {mline.item}",
                    category="manufacturing",
                    result="Pass",
                    expected="Compliant",
                    actual=str(cst),
                    variance=f"{mline.rate_of_change or 0}%",
                    explanation="All applicable rules passed",
                )
            )
        else:
            viols_m = mline.violations if isinstance(mline.violations, list) else []
            msgs_m: list[str] = []
            for v in viols_m:
                if isinstance(v, dict) and v.get("message"):
                    msgs_m.append(str(v["message"]))
                elif isinstance(v, str):
                    msgs_m.append(v)
            explanation_m = "; ".join(msgs_m) if msgs_m else "FLAGGED"
            checks.append(
                ValidationCheck(
                    report_id=report.id,
                    check_name=f"Manufacturing: {mline.item}",
                    category="manufacturing",
                    result="Fail",
                    expected="No violations",
                    actual=json.dumps(viols_m, default=str)[:2000],
                    variance=f"{mline.rate_of_change or 0}%",
                    explanation=explanation_m,
                )
            )

    # Save checks
    for chk in checks:
        db.add(chk)

    # Summary calculations
    total = len(checks)
    passed = sum(1 for c in checks if c.result == "Pass")
    discrepancies = total - passed

    report.total_checks = total
    report.passed_checks = passed
    report.discrepancies = discrepancies
    report.overall_score = int((passed / total) * 100) if total else 100
    report.status = "Passed" if discrepancies == 0 else "Failed"
    report.completed_at = datetime.now(timezone.utc)

    report.summary_json = {
        "engine": "contract_deterministic_llm",
        "flagged_lines": any_flagged,
        "unmatched_lines": any_unmatched,
        "overall_summary": overall_summary,
    }

    # Cost model status: flags / unmatched → Pending; all pass → Validated
    if any_flagged or any_unmatched:
        cm.status = CM_PENDING
    else:
        cm.status = CM_VALIDATED

    cm.validated_at = datetime.now(timezone.utc)
    cm.validated_by = reviewer_id

    await db.flush()
    await db.refresh(report)

    return report