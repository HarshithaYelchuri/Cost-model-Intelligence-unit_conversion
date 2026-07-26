"""
Validate and normalize Azure OpenAI JSON output for contract extraction.
"""
from __future__ import annotations

import re
from typing import Any, List, Tuple

from pydantic import BaseModel, Field, field_validator

# contract_metadata (contract-level)
META_LEAD_TIME_DAYS = "lead_time_days"
# Legacy: MOQ was once stored on contract_metadata; strip if present
_META_MOQ_LEGACY = "minimum_order_quantity"
_META_MOQ_UNIT_LEGACY = "minimum_order_quantity_unit"

# Per-ingredient line (materials & ingredients rows); same keys as DB columns
ING_MINIMUM_ORDER_QUANTITY = "minimum_order_quantity"
ING_MINIMUM_ORDER_QUANTITY_UNIT = "minimum_order_quantity_unit"
ING_ALLOWABLE_CHANGE_FREQUENCY = "allowable_change_frequency"
ING_ALLOWABLE_FREQUENCY_PERIOD = "allowable_frequency_period"
# LLM / legacy alias
ING_ALLOWABLE_CHANGE_FREQUENCY_PERIOD = "allowable_change_frequency_period"
# Persisted on ContractExtractedIngredient.rules (only these two keys)
RULES_ALLOWABLE_CHANGE_PERIOD = "allowable_change_period"

# Canonical integer codes (stored on ContractExtractedIngredient.rules)
# Period: monthly=1, quarterly=3 (months per quarter), half-yearly/semi-annual=6, annual=12, fixed/unknown=0
# Legacy LLM/Azure outputs used 4 for "quarterly"; we normalize 4 → quarterly (3) everywhere.
PERIOD_CODE_FIXED = 0
PERIOD_CODE_MONTHLY = 1
PERIOD_CODE_QUARTERLY = 3
PERIOD_CODE_HALF_YEARLY = 6
PERIOD_CODE_ANNUALLY = 12
_VALID_PERIOD_CODES = frozenset(
    {PERIOD_CODE_FIXED, PERIOD_CODE_MONTHLY, PERIOD_CODE_QUARTERLY, PERIOD_CODE_HALF_YEARLY, PERIOD_CODE_ANNUALLY}
)
# Frequency: 0 = fixed / no contractual changes; 1 = price may adjust per contract
FREQ_CODE_FIXED = 0
FREQ_CODE_VARIABLE = 1


def _nonneg_int(v: Any) -> int:
    if v is None:
        return 0
    try:
        x = int(float(v))
    except (TypeError, ValueError):
        return 0
    return max(0, x)


def _nonneg_number(v: Any) -> int | float:
    if v is None:
        return 0
    try:
        x = float(v)
    except (TypeError, ValueError):
        return 0
    if x < 0:
        return 0
    if x == int(x):
        return int(x)
    return x


def normalize_contract_metadata(meta: dict[str, Any] | None) -> dict[str, Any]:
    """
    Shallow-copy LLM contract_metadata; enforce lead_time_days only.
    MOQ lives on each ingredient row, not here — remove legacy keys if the model still returns them.
    """
    base: dict[str, Any] = dict(meta) if isinstance(meta, dict) else {}
    base.pop(_META_MOQ_LEGACY, None)
    base.pop(_META_MOQ_UNIT_LEGACY, None)
    base[META_LEAD_TIME_DAYS] = _nonneg_int(base.get(META_LEAD_TIME_DAYS))
    return base


def _ingredient_change_text_blob(r: dict[str, Any]) -> str:
    parts: list[str] = []
    for k in (
        ING_ALLOWABLE_CHANGE_FREQUENCY,
        ING_ALLOWABLE_FREQUENCY_PERIOD,
        ING_ALLOWABLE_CHANGE_FREQUENCY_PERIOD,
        "notes",
        "additional_terms",
        "pricing_model",
    ):
        v = r.get(k)
        if v is not None and str(v).strip():
            parts.append(str(v))
    return " ".join(parts).lower()


def _blob_has_adjustment_cadence(blob: str) -> bool:
    if not blob:
        return False
    return any(
        x in blob
        for x in (
            "monthly",
            "each month",
            "per month",
            "quarter",
            "quarterly",
            "semi-annual",
            "semiannual",
            "semi annual",
            "half-year",
            "half year",
            "half yearly",
            "bi-annual",
            "biannual",
            "annual",
            "annually",
            "yearly",
            "per annum",
            "each year",
            "cpi",
            "indexation",
            "index adjustment",
            "price adjustment",
            "escalat",
        )
    )


def _blob_implies_fixed_pricing(blob: str) -> bool:
    if not blob:
        return False
    b = blob
    if re.search(r"\bfixed\b", b) or "firm price" in b or "fixed price" in b:
        return True
    if "not subject to" in b and "adjust" in b:
        return True
    if "non-adjustable" in b or "no adjustment" in b or "shall not increase" in b:
        return True
    return False


def _period_code_from_text(blob: str) -> int:
    """Map free text to period code: 1 monthly, 3 quarterly, 6 half-yearly, 12 annual, else 0."""
    if not blob:
        return PERIOD_CODE_FIXED
    b = blob
    if ("semi" in b and "annual" in b) or "semiannual" in b:
        return PERIOD_CODE_HALF_YEARLY
    if "half" in b and "year" in b:
        return PERIOD_CODE_HALF_YEARLY
    if "biannual" in b or "bi-annual" in b:
        return PERIOD_CODE_HALF_YEARLY
    # Quarter before month so "per quarter" does not match "month"
    if (
        "quarter" in b
        or "quarterly" in b
        or "quaterly" in b
        or "quater" in b
        or re.search(r"\bqtr\b", b)
    ):
        return PERIOD_CODE_QUARTERLY
    if "month" in b or "monthly" in b:
        return PERIOD_CODE_MONTHLY
    if "annual" in b or "annually" in b or "yearly" in b or "per annum" in b or "each year" in b:
        return PERIOD_CODE_ANNUALLY
    return PERIOD_CODE_FIXED


def _scalar_to_period_code(raw: Any) -> int | None:
    if raw is None or (isinstance(raw, str) and not str(raw).strip()):
        return None
    if isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        i = int(raw)
        if i == 4:
            return PERIOD_CODE_QUARTERLY
        return i if i in _VALID_PERIOD_CODES else None
    s = str(raw).strip().lower()
    if s in ("0", "fixed", "none", "n/a", "na"):
        return PERIOD_CODE_FIXED
    if s in ("1", "monthly", "per month", "each month"):
        return PERIOD_CODE_MONTHLY
    if s in ("3", "4", "quarterly", "quarter", "each quarter", "qtr", "quaterly", "quater"):
        return PERIOD_CODE_QUARTERLY
    if s in ("6", "semi-annual", "semiannual", "half-yearly", "half yearly", "half-year", "biannual"):
        return PERIOD_CODE_HALF_YEARLY
    if s in ("12", "annual", "annually", "yearly", "per annum"):
        return PERIOD_CODE_ANNUALLY
    if s.isdigit():
        i = int(s)
        if i == 4:
            return PERIOD_CODE_QUARTERLY
        return i if i in _VALID_PERIOD_CODES else None
    return _period_code_from_text(s)


def _normalize_ingredient_change_codes(r: dict[str, Any]) -> None:
    """
    Set integer codes for downstream math:
    - allowable_change_frequency: 0 = fixed / not applicable, 1 = may change per contract.
    - allowable_frequency_period: 0 fixed/unknown, 1 monthly, 3 quarterly, 6 half-yearly, 12 annual.
    Missing or non-actionable values → fixed (0, 0).
    """
    blob = _ingredient_change_text_blob(r)
    p_raw = r.get(ING_ALLOWABLE_FREQUENCY_PERIOD)
    if p_raw is None:
        p_raw = r.get(ING_ALLOWABLE_CHANGE_FREQUENCY_PERIOD)

    period = _scalar_to_period_code(p_raw)
    if period is None:
        period = _period_code_from_text(blob)

    fixed_row = _blob_implies_fixed_pricing(blob) and not _blob_has_adjustment_cadence(blob)
    if fixed_row or (period == PERIOD_CODE_FIXED and not _blob_has_adjustment_cadence(blob)):
        r[ING_ALLOWABLE_CHANGE_FREQUENCY] = FREQ_CODE_FIXED
        r[ING_ALLOWABLE_FREQUENCY_PERIOD] = PERIOD_CODE_FIXED
        r.pop(ING_ALLOWABLE_CHANGE_FREQUENCY_PERIOD, None)
        return

    if period == PERIOD_CODE_FIXED and _blob_has_adjustment_cadence(blob):
        period = _period_code_from_text(blob)

    if period == PERIOD_CODE_FIXED:
        r[ING_ALLOWABLE_FREQUENCY_PERIOD] = PERIOD_CODE_FIXED
        r[ING_ALLOWABLE_CHANGE_FREQUENCY] = FREQ_CODE_FIXED
    else:
        r[ING_ALLOWABLE_FREQUENCY_PERIOD] = period
        r[ING_ALLOWABLE_CHANGE_FREQUENCY] = FREQ_CODE_VARIABLE

    r.pop(ING_ALLOWABLE_CHANGE_FREQUENCY_PERIOD, None)


_LB_TO_KG = 0.45359237
_OZ_TO_KG = 0.028349523125


def _norm_unit_token(raw: object) -> str:
    return " ".join(str(raw or "").lower().replace("/", " ").split())


# Tokens that imply price/MOQ are per mass — converted to kg for storage (see normalize_ingredient_units_to_canonical).
_MASS_CLASSIFIERS: list[tuple[frozenset[str], str, float]] = [
    (frozenset({"kg", "kgs", "kilogram", "kilograms", "kilo"}), "kg", 1.0),
    (frozenset({"g", "gram", "grams", "gm"}), "g", 0.001),
    (frozenset({"lb", "lbs", "pound", "pounds"}), "lb", _LB_TO_KG),
    (frozenset({"oz", "ounce", "ounces"}), "oz", _OZ_TO_KG),
    (frozenset({"tonne", "metric ton", "metric tons", "mt"}), "tonne", 1000.0),
    (frozenset({"ton", "tons", "short ton", "short tons", "us ton", "us tons"}), "ton_us", 907.18474),
]


def _classify_mass_unit(unit_raw: object) -> tuple[str | None, float]:
    """
    Map a unit string to (canonical_code, kg_per_one_display_unit).
    canonical_code is used for MOQ alignment; kg_per_one_display_unit converts price → $/kg.
    Returns (None, 0.0) when not a mass unit we normalize.
    """
    t = _norm_unit_token(unit_raw)
    if not t:
        return None, 0.0
    # Strip common "per X" noise
    for prefix in ("per ",):
        if t.startswith(prefix):
            t = t[len(prefix) :].strip()
    # Single token or first token
    first = t.split()[0] if t else ""
    for aliases, code, kg_per in _MASS_CLASSIFIERS:
        if first in aliases or t in aliases:
            return code, kg_per
    return None, 0.0


def _moq_unit_matches_price_mass(price_code: str | None, moq_unit_raw: object) -> bool:
    m_code, _ = _classify_mass_unit(moq_unit_raw)
    if not price_code or not m_code:
        return False
    return price_code == m_code


def normalize_ingredient_units_to_canonical(row: dict[str, Any]) -> dict[str, Any]:
    """
    Normalize mass-based **unit** and **price** to kg (and MOQ when its unit matches the price unit).
    Appends a short audit fragment to notes when conversion runs. Leaves case/each/% and unknown units unchanged.
    """
    r = dict(row)
    unit_raw = r.get("unit")
    price_code, kg_per_price_unit = _classify_mass_unit(unit_raw)
    if not price_code or kg_per_price_unit <= 0:
        return r

    bp = r.get("base_price")
    price_f: float | None = None
    if bp is not None:
        try:
            price_f = float(bp)
        except (TypeError, ValueError):
            price_f = None
    if price_f is None:
        return r

    # Already per kg — only normalize labels (kgs → kg) without changing numbers.
    if price_code == "kg" and abs(kg_per_price_unit - 1.0) < 1e-9:
        r["unit"] = "kg"
        moq_u_raw = r.get(ING_MINIMUM_ORDER_QUANTITY_UNIT)
        if moq_u_raw and str(moq_u_raw).strip() not in ("", "0"):
            if _classify_mass_unit(moq_u_raw)[0] == "kg":
                r[ING_MINIMUM_ORDER_QUANTITY_UNIT] = "kg"
        return r

    # $/kg after conversion from $/U where 1 U = kg_per_price_unit kg
    price_per_kg = price_f / kg_per_price_unit
    orig_u = str(unit_raw).strip()[:30] if unit_raw is not None else ""
    note = f"Normalized units: {price_f:g} /{orig_u or price_code} → {price_per_kg:.6g} /kg (mass basis)."
    prev = (r.get("notes") or "").strip()
    r["notes"] = f"{note} {prev}" if prev else note
    r["base_price"] = price_per_kg
    r["unit"] = "kg"

    moq_u_raw = r.get(ING_MINIMUM_ORDER_QUANTITY_UNIT)
    moq = r.get(ING_MINIMUM_ORDER_QUANTITY)
    if moq_u_raw is None or str(moq_u_raw).strip() in ("", "0"):
        return r
    if not _moq_unit_matches_price_mass(price_code, moq_u_raw):
        return r
    try:
        moq_f = float(moq)
    except (TypeError, ValueError):
        return r
    if moq_f <= 0:
        return r
    m_code, kg_per_moq_unit = _classify_mass_unit(moq_u_raw)
    if not m_code or kg_per_moq_unit <= 0:
        return r
    # Convert MOQ mass to kg: moq * kg_per_moq_unit
    r[ING_MINIMUM_ORDER_QUANTITY] = moq_f * kg_per_moq_unit
    r[ING_MINIMUM_ORDER_QUANTITY_UNIT] = "kg"
    return r


def normalize_ingredient_row_dict(row: dict[str, Any]) -> dict[str, Any]:
    """Merge LLM aliases, MOQ defaults, and pricing / frequency fields for one ingredient row."""
    r = dict(row)
    if r.get("base_price") is None and r.get("cost") is not None:
        r["base_price"] = r.get("cost")
    mq = r.get(ING_MINIMUM_ORDER_QUANTITY)
    if mq is None:
        mq = r.get("moq")
    r[ING_MINIMUM_ORDER_QUANTITY] = _nonneg_number(mq)
    u = r.get(ING_MINIMUM_ORDER_QUANTITY_UNIT)
    if u is None:
        u = r.get("moq_units")
    if u is None:
        r[ING_MINIMUM_ORDER_QUANTITY_UNIT] = "0"
    else:
        s = str(u).strip()
        r[ING_MINIMUM_ORDER_QUANTITY_UNIT] = "0" if not s else s[:100]
    _normalize_ingredient_change_codes(r)
    r.pop("cost", None)
    r.pop("moq", None)
    r.pop("moq_units", None)
    return normalize_ingredient_units_to_canonical(r)


def _optional_percentage_from_ingredient(ing_data: dict[str, Any]) -> float | None:
    """Parse allowable % from LLM/DI fields (e.g. '5', '5%', '5.5')."""
    for key in ("allowable_percentage", "allowable_percent", "max_price_change_percent"):
        v = ing_data.get(key)
        if v is None or (isinstance(v, str) and not str(v).strip()):
            continue
        s = str(v).replace("%", "").replace(",", "").strip()
        if not s:
            continue
        try:
            x = float(s)
        except (TypeError, ValueError):
            continue
        if 0 <= x <= 100:
            return x
    return None


_FIXED_PCT_PHRASES = (
    "fixed per term",
    "fixed price",
    "firm price",
    "fixed for the term",
    "no adjustment",
    "non-adjustable",
    "not subject to change",
    "shall not increase",
    "per term fixed",
    "fixed for",
)


def _parse_pct_cap_for_rules(ing_data: dict[str, Any]) -> float:
    """
    Numeric % cap for rules.allowable_change_frequency (0 = fixed / no % change, up to 100).
    Uses raw DI/LLM fields and notes before persistence.
    """
    p = _optional_percentage_from_ingredient(ing_data)
    if p is not None:
        return float(p)
    parts: list[str] = []
    for k in ("allowable_percentage", "notes", "additional_terms", "allowable_period"):
        v = ing_data.get(k)
        if v is not None and str(v).strip():
            parts.append(str(v))
    blob = " ".join(parts).lower()
    if not blob.strip():
        return 100.0
    for phrase in _FIXED_PCT_PHRASES:
        if phrase in blob:
            return 0.0
    for m in re.finditer(r"(\d+(?:\.\d+)?)\s*\%", blob):
        try:
            x = float(m.group(1))
            return max(0.0, min(100.0, x))
        except ValueError:
            continue
    m2 = re.search(
        r"\b(?:up to|max(?:imum)?|not to exceed|cap|limit of)\s*(\d+(?:\.\d+)?)\s*\%?",
        blob,
    )
    if m2:
        try:
            x = float(m2.group(1))
            return max(0.0, min(100.0, x))
        except ValueError:
            pass
    if _blob_implies_fixed_pricing(blob) and not _blob_has_adjustment_cadence(blob):
        return 0.0
    return 100.0


def _parse_period_for_rules(ing_data: dict[str, Any]) -> int:
    """
    rules.allowable_change_period: 1 monthly, 3 quarterly (months), 6 half-yearly, 12 annual or fixed.
    Internal pipeline still uses 0 for fixed; persisted rules use 12 for fixed/unknown cadence.
    Quarterly (incl. typo quaterly) resolves to 3. Legacy numeric 4 is treated as quarterly.
    """
    ap = ing_data.get("allowable_period")
    if ap is not None and str(ap).strip():
        c = _scalar_to_period_code(ap)
        if c is not None:
            pi = c
        else:
            pi = _period_code_from_text(str(ap).lower())
        if pi != PERIOD_CODE_FIXED:
            return pi
        # fall through to remap 0 → 12 for rules
    blob_parts: list[str] = []
    v = ing_data.get("allowable_change_frequency")
    if isinstance(v, str) and v.strip():
        blob_parts.append(v)
    for k in ("notes", "additional_terms"):
        v2 = ing_data.get(k)
        if isinstance(v2, str) and v2.strip():
            blob_parts.append(v2)
    if blob_parts:
        pc = _period_code_from_text(" ".join(blob_parts).lower())
        if pc != PERIOD_CODE_FIXED:
            return pc
    p = ing_data.get(ING_ALLOWABLE_FREQUENCY_PERIOD)
    if p is None:
        p = ing_data.get(ING_ALLOWABLE_CHANGE_FREQUENCY_PERIOD)
    try:
        pi = int(float(p)) if p is not None else PERIOD_CODE_FIXED
    except (TypeError, ValueError):
        pi = PERIOD_CODE_FIXED
    if pi == 4:
        pi = PERIOD_CODE_QUARTERLY
    pi = pi if pi in _VALID_PERIOD_CODES else PERIOD_CODE_FIXED
    # Persist fixed / unknown (internal 0) as 12; quarterly=3, monthly=1, etc. unchanged
    if pi == PERIOD_CODE_FIXED:
        return PERIOD_CODE_ANNUALLY
    return pi


def contract_extracted_ingredient_rules_blob(ing_data: dict[str, Any]) -> dict[str, Any]:
    """
    ContractExtractedIngredient.rules: exactly two keys.
    - allowable_change_frequency: float % cap from raw extraction (0 if fixed / per-term fixed).
    - allowable_change_period: int 1 monthly, 3 quarterly, 6 half-yearly, 12 annual or fixed (unknown).
    """
    return {
        ING_ALLOWABLE_CHANGE_FREQUENCY: _parse_pct_cap_for_rules(ing_data),
        RULES_ALLOWABLE_CHANGE_PERIOD: _parse_period_for_rules(ing_data),
    }

MAX_TERMS = 500
MAX_INGREDIENTS = 2000
MAX_CLAUSE_LEN = 255
MAX_EXTRACTED_VALUE_LEN = 4_000
MAX_PAGE_REF_LEN = 100


class LLMTermRow(BaseModel):
    clause: str = Field(default="Clause", max_length=MAX_CLAUSE_LEN)
    category: str | None = None
    extracted_value: str = Field(default="", max_length=MAX_EXTRACTED_VALUE_LEN)
    confidence: int = Field(default=0, ge=0, le=100)
    page_ref: str | None = Field(default=None, max_length=MAX_PAGE_REF_LEN)

    @field_validator("clause", mode="before")
    @classmethod
    def coerce_clause(cls, v: Any) -> str:
        if v is None:
            return "Clause"
        s = str(v).strip()
        return s[:MAX_CLAUSE_LEN] if s else "Clause"

    @field_validator("extracted_value", mode="before")
    @classmethod
    def coerce_value(cls, v: Any) -> str:
        if v is None:
            return ""
        return str(v)[:MAX_EXTRACTED_VALUE_LEN]

    @field_validator("page_ref", mode="before")
    @classmethod
    def coerce_page_ref(cls, v: Any) -> str | None:
        if v is None:
            return None
        s = str(v).strip()
        if not s:
            return None
        return s[:MAX_PAGE_REF_LEN]

    @field_validator("confidence", mode="before")
    @classmethod
    def coerce_confidence(cls, v: Any) -> int:
        if v is None:
            return 0
        try:
            x = int(float(v))
        except (TypeError, ValueError):
            return 0
        return max(0, min(100, x))


class LLMIngredientRow(BaseModel):
    ingredient_name: str | None = None
    name: str | None = None
    line_category: str | None = Field(default=None, max_length=100)
    code: str | None = Field(default=None, max_length=50)
    base_price: Any = None
    cost: Any = None
    unit: str | None = Field(default=None, max_length=20)
    minimum_order_quantity: Any = None
    minimum_order_quantity_unit: Any = None
    moq: Any = None
    moq_units: Any = None
    allowable_change_frequency: Any = None
    allowable_frequency_period: Any = None
    allowable_change_frequency_period: Any = None
    allowable_percentage: Any = None
    allowable_period: Any = None
    notes: str | None = Field(default=None, max_length=2000)
    additional_terms: str | None = Field(default=None, max_length=2000)
    pricing_model: str | None = Field(default=None, max_length=500)
    rules: Any = None
    confidence: int = Field(default=85, ge=0, le=100)

    @field_validator("ingredient_name", "name", mode="before")
    @classmethod
    def coerce_name(cls, v: Any) -> str | None:
        if v is None:
            return None
        s = str(v).strip()
        return s[:255] if s else None

    @field_validator("code", mode="before")
    @classmethod
    def coerce_code(cls, v: Any) -> str | None:
        if v is None:
            return None
        s = str(v).strip()
        if not s:
            return None
        return s[:50]

    @field_validator("unit", mode="before")
    @classmethod
    def coerce_unit(cls, v: Any) -> str | None:
        if v is None:
            return None
        s = str(v).strip()
        if not s:
            return None
        return s[:20]

    @field_validator("line_category", mode="before")
    @classmethod
    def coerce_line_category(cls, v: Any) -> str | None:
        if v is None:
            return None
        s = str(v).strip()
        if not s:
            return None
        return s[:100]

    @field_validator("notes", "additional_terms", mode="before")
    @classmethod
    def coerce_notes(cls, v: Any) -> str | None:
        if v is None:
            return None
        s = str(v).strip()
        if not s:
            return None
        return s[:2000]

    @field_validator("pricing_model", mode="before")
    @classmethod
    def coerce_pricing_model(cls, v: Any) -> str | None:
        if v is None:
            return None
        s = str(v).strip()
        if not s:
            return None
        return s[:500]

    @field_validator("allowable_change_frequency", "allowable_frequency_period", "allowable_change_frequency_period", mode="before")
    @classmethod
    def coerce_acf_afp(cls, v: Any) -> Any:
        if v is None:
            return None
        if isinstance(v, bool):
            return None
        if isinstance(v, (int, float)):
            return int(v) if float(v) == int(float(v)) else float(v)
        s = str(v).strip()
        if not s:
            return None
        return s[:500]

    @field_validator("confidence", mode="before")
    @classmethod
    def coerce_ic(cls, v: Any) -> int:
        if v is None:
            return 85
        try:
            x = int(float(v))
        except (TypeError, ValueError):
            return 85
        return max(0, min(100, x))


class LLMContractParseRoot(BaseModel):
    """Root object returned by parse_contract_terms."""

    contract_metadata: dict[str, Any] = Field(default_factory=dict)
    terms: List[Any] = Field(default_factory=list)
    ingredients: List[Any] = Field(default_factory=list)


def validate_llm_parse(raw: dict[str, Any] | None) -> Tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    """
    Coerce OpenAI JSON into safe structures. Drops invalid rows.
    Returns (terms_as_dicts, ingredients_as_dicts, contract_metadata).
    """
    if not raw or not isinstance(raw, dict):
        return [], [], {}
    root = LLMContractParseRoot.model_validate(
        {
            "contract_metadata": raw.get("contract_metadata") if isinstance(raw.get("contract_metadata"), dict) else {},
            "terms": raw.get("terms") if isinstance(raw.get("terms"), list) else [],
            "ingredients": raw.get("ingredients") if isinstance(raw.get("ingredients"), list) else [],
        }
    )
    meta = root.contract_metadata
    terms_out: list[dict[str, Any]] = []
    for item in root.terms[:MAX_TERMS]:
        if not isinstance(item, dict):
            continue
        try:
            row = LLMTermRow.model_validate(item)
            terms_out.append(row.model_dump())
        except Exception:
            continue
    ing_out: list[dict[str, Any]] = []
    for item in root.ingredients[:MAX_INGREDIENTS]:
        if not isinstance(item, dict):
            continue
        try:
            row = LLMIngredientRow.model_validate(item)
            ing_out.append(normalize_ingredient_row_dict(row.model_dump(mode="python")))
        except Exception:
            continue
    return terms_out, ing_out, normalize_contract_metadata(meta)


def validate_ingredient_table_list(raw_list: list[Any]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for item in raw_list[:MAX_INGREDIENTS]:
        if not isinstance(item, dict):
            continue
        try:
            row = LLMIngredientRow.model_validate(
                {
                    "ingredient_name": item.get("ingredient_name") or item.get("name"),
                    "name": item.get("name"),
                    "line_category": item.get("line_category") or item.get("cost_category"),
                    "code": item.get("code"),
                    "base_price": item.get("base_price"),
                    "cost": item.get("cost"),
                    "unit": item.get("unit"),
                    "minimum_order_quantity": item.get("minimum_order_quantity"),
                    "minimum_order_quantity_unit": item.get("minimum_order_quantity_unit"),
                    "moq": item.get("moq"),
                    "moq_units": item.get("moq_units"),
                    "allowable_change_frequency": item.get("allowable_change_frequency"),
                    "allowable_frequency_period": item.get("allowable_frequency_period")
                    or item.get(ING_ALLOWABLE_CHANGE_FREQUENCY_PERIOD),
                    "allowable_change_frequency_period": item.get(ING_ALLOWABLE_CHANGE_FREQUENCY_PERIOD),
                    "allowable_percentage": item.get("allowable_percentage"),
                    "allowable_period": item.get("allowable_period"),
                    "notes": item.get("notes"),
                    "additional_terms": item.get("additional_terms"),
                    "pricing_model": item.get("pricing_model"),
                    "rules": item.get("rules"),
                    "confidence": item.get("confidence", 85),
                }
            )
            out.append(normalize_ingredient_row_dict(row.model_dump(mode="python")))
        except Exception:
            continue
    return out
