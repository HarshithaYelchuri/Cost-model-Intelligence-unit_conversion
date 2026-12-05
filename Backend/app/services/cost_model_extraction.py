"""Parse cost model files and idempotently upsert ingredient (and related) line items."""

from __future__ import annotations

import io
import re
from typing import Any
from uuid import UUID

import pandas as pd
from sqlalchemy import delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.contract import ContractExtractedIngredient, normalize_contract_extracted_line_category
from app.models.cost_model import CostModel, IngredientLineItem
from app.models.ingredient import Ingredient
from app.services.excel_cost_model_extractor import ExcelExtractionError, excel_cost_model_extractor


def normalize_row_key_name(name: str) -> str:
    return " ".join(str(name or "").lower().split())


def _name_tokens_cei(name: str | None) -> set[str]:
    if not name:
        return set()
    s = normalize_row_key_name(name)
    return {t for t in re.split(r"[^\w]+", s) if len(t) > 1}


def match_contract_extracted_ingredient(
    ceis: list[ContractExtractedIngredient],
    *,
    contract_extracted_ingredient_id: UUID | None = None,
    ingredient_id: UUID | None = None,
    ingredient_name: str = "",
) -> ContractExtractedIngredient | None:

    # Normalize input name
    n = normalize_row_key_name(ingredient_name)

    # 1. Direct ID match (keep this)
    if contract_extracted_ingredient_id:
        for c in ceis:
            if c.id == contract_extracted_ingredient_id:
                return c

    # 2. Ingredient ID match (keep this)
    if ingredient_id:
        for c in ceis:
            if c.matched_ingredient_id == ingredient_id:
                return c

    # -----------------------------------
    # ✅ STEP 1: FULL MATCH (STRICT)
    # -----------------------------------
    for c in ceis:
        if c.matched_ingredient_name:
            if normalize_row_key_name(c.matched_ingredient_name) == n:
                return c

    for c in ceis:
        if normalize_row_key_name(c.extracted_name) == n:
            return c

    # -----------------------------------
    # ✅ STEP 2: STARTS-WITH MATCH (FALLBACK) — only when exactly one contract line fits,
    # e.g. "Pineapple" must not silently pick "Pineapple Flavoring" over "Pineapple Chunks"
    # -----------------------------------
    prefix_hits = []
    for c in ceis:
        cn = normalize_row_key_name(c.extracted_name)
        mn = normalize_row_key_name(c.matched_ingredient_name) if c.matched_ingredient_name else ""
        if n and ((cn and cn.startswith(n)) or (mn and mn.startswith(n))):
            prefix_hits.append(c)
    if len(prefix_hits) == 1:
        return prefix_hits[0]

    # -----------------------------------
    # ❌ REMOVE EVERYTHING ELSE
    # -----------------------------------

    return None


MFG_CE_CATEGORY = "Manufacturing & conversion costs"


def _filter_cei_manufacturing(ceis: list[ContractExtractedIngredient]) -> list[ContractExtractedIngredient]:
    return [
        c
        for c in ceis
        if normalize_contract_extracted_line_category(c.line_category) == MFG_CE_CATEGORY
    ]


def _fuzzy_single_cei_match(
    item_name: str,
    candidates: list[ContractExtractedIngredient],
) -> ContractExtractedIngredient | None:
    """
    When strict name match fails (common for first cost model vs contract wording),
    return the only CEI whose extracted name contains the item text or vice versa.
    """
    n = normalize_row_key_name(item_name)
    if len(n) < 3:
        return None
    hits: list[ContractExtractedIngredient] = []
    for c in candidates:
        en = normalize_row_key_name(c.extracted_name)
        if not en:
            continue
        if n in en or en in n:
            hits.append(c)
            continue
        if c.matched_ingredient_name:
            mn = normalize_row_key_name(c.matched_ingredient_name)
            if mn and (n in mn or mn in n):
                hits.append(c)
    if len(hits) == 1:
        return hits[0]
    return None


def match_contract_extracted_for_manufacturing_line(
    all_ceis: list[ContractExtractedIngredient],
    *,
    contract_extracted_ingredient_id: UUID | None,
    item_name: str,
) -> ContractExtractedIngredient | None:
    """
    Map a manufacturing cost row to a contract_extracted_ingredients row.

    Prefer CEI rows tagged ``Manufacturing & conversion costs``; then full extract (same as raw materials);
    then a single fuzzy containment match so first-period models validate against the contract baseline.
    """
    mfg_only = _filter_cei_manufacturing(all_ceis)
    if mfg_only:
        m = match_contract_extracted_ingredient(
            mfg_only,
            contract_extracted_ingredient_id=contract_extracted_ingredient_id,
            ingredient_id=None,
            ingredient_name=item_name or "",
        )
        if m is not None:
            return m
    m = match_contract_extracted_ingredient(
        all_ceis,
        contract_extracted_ingredient_id=contract_extracted_ingredient_id,
        ingredient_id=None,
        ingredient_name=item_name or "",
    )
    if m is not None:
        return m
    fuzzy = _fuzzy_single_cei_match(item_name, all_ceis)
    if fuzzy is not None:
        return fuzzy
    if mfg_only:
        return _fuzzy_single_cei_match(item_name, mfg_only)
    return None


def source_row_key_for_ingredient(name: str, index: int) -> str:
    return f"ing:{normalize_row_key_name(name)}:{index}"


def _cap_rate_of_change_pct(roc: float) -> float:
    """Match DB NUMERIC(5,2) on ingredient_line_items.rate_of_change (max ±999.99)."""
    cap = 999.99
    if roc > cap:
        return cap
    if roc < -cap:
        return -cap
    return float(roc)


def _parse_cost_model_file(content: bytes, filename: str) -> dict[str, Any]:
    fn = (filename or "").lower()
    if fn.endswith((".xlsx", ".xls")):
        return excel_cost_model_extractor.extract_from_bytes(content, filename)
    if fn.endswith(".csv"):
        return _parse_cost_model_csv(content, filename)
    raise ExcelExtractionError("Unsupported file type; use .xlsx, .xls, or .csv")


def _parse_cost_model_csv(content: bytes, filename: str) -> dict[str, Any]:
    """Best-effort CSV: expect columns similar to Excel ingredient export."""
    try:
        df = pd.read_csv(io.BytesIO(content))
    except Exception as e:
        raise ExcelExtractionError(f"Failed to read CSV: {e!s}") from e
    cols = {c.lower().strip(): c for c in df.columns}
    name_col = cols.get("ingredient") or cols.get("name") or cols.get("item")
    if not name_col:
        raise ExcelExtractionError("CSV must contain an Ingredient (or name) column")
    ingredients: list[dict[str, Any]] = []
    for _, row in df.iterrows():
        raw_name = row.get(name_col)
        if raw_name is None or (isinstance(raw_name, float) and pd.isna(raw_name)):
            continue
        ingredient_name = str(raw_name).strip()
        if not ingredient_name:
            continue
        def num(key_variants: list[str]) -> float | None:
            for k in key_variants:
                if k in cols and cols[k] in row:
                    v = row[cols[k]]
                    if v is not None and not (isinstance(v, float) and pd.isna(v)):
                        try:
                            return float(v)
                        except (TypeError, ValueError):
                            pass
            return None

        ingredients.append(
            {
                "ingredient_name": ingredient_name,
                "quantity": num(["quantity", "qty"]),
                "unit_cost": num(["unit cost", "unit_cost", "unitcost"]),
                "units_per_case": num(["units per case", "units_per_case", "unitspercase"]),
                "total_cost": num(["total cost", "total_cost", "totalcost"]),
                "prior_cost": num(["prior fob cost", "prior_cost", "prior cost", "priorfob"]),
                "notes": str(row[cols["notes"]]).strip() if "notes" in cols else None,
            }
        )
    return {
        "pricing_effective": None,
        "ingredients": ingredients,
        "manufacturing": [],
        "freight": [],
        "delivered_pricing": [],
        "total_fob_price": None,
        "shrink_percentage": None,
        "metadata": {"filename": filename, "source": "csv"},
    }


async def _match_ingredient_id(db: AsyncSession, name: str) -> UUID | None:
    q = normalize_row_key_name(name)
    if not q:
        return None
    result = await db.execute(
        select(Ingredient).where(Ingredient.name.ilike(f"%{name.strip()}%")).limit(5)
    )
    rows = result.scalars().all()
    for ing in rows:
        if normalize_row_key_name(ing.name) == q:
            return ing.id
    # partial match is only trusted when it is unambiguous
    return rows[0].id if len(rows) == 1 else None


async def apply_parsed_cost_model_lines(
    db: AsyncSession,
    cost_model_id: UUID,
    parsed: dict[str, Any],
) -> dict[str, Any]:
    """
    Replace all line items on cost_model_id from an in-memory parsed dict (same shape as Excel/CSV extract).
    """
    cm_result = await db.execute(select(CostModel).where(CostModel.id == cost_model_id))
    cm = cm_result.scalar_one_or_none()
    if not cm:
        raise ValueError("Cost model not found")
    if not cm.contract_id:
        raise ValueError("Cost model has no contract_id; cannot map contract ingredients")

    from app.models.cost_model import ManufacturingLineItem, FreightLineItem, DeliveredPricingItem

    # Delete ALL existing ingredient line items first to prevent duplicates
    # This ensures the cost model always reflects exactly what's in the uploaded file
    await db.execute(
        delete(IngredientLineItem).where(IngredientLineItem.cost_model_id == cost_model_id)
    )
    await db.flush()

    cei_all_r = await db.execute(
        select(ContractExtractedIngredient).where(ContractExtractedIngredient.contract_id == cm.contract_id)
    )
    contract_ceis = list(cei_all_r.scalars().all())

    ingredients = parsed.get("ingredients") or []
    for idx, ing_data in enumerate(ingredients):
        name = str(ing_data.get("ingredient_name") or "Unknown Ingredient").strip()
        key = source_row_key_for_ingredient(name, idx)
        ing_id = await _match_ingredient_id(db, name)
        cei = match_contract_extracted_ingredient(contract_ceis, ingredient_id=ing_id, ingredient_name=name)
        cei_id = cei.id if cei else None

        notes = ing_data.get("notes")

        # Unit from contract extract (MOQ unit), then extracted price unit, then notes
        unit: str | None = None
        if cei is not None:
            mu = (cei.minimum_order_quantity_unit or "").strip()
            if mu and mu != "0":
                unit = mu[:50]
            else:
                eu = (cei.extracted_unit or "").strip()
                if eu:
                    unit = eu[:50]
        if unit is None and notes and isinstance(notes, str):
            m = re.search(r"\b(per\s+)?(kg|g|lb|lbs|oz|ml|l)\b", notes, re.I)
            if m:
                unit = m.group(2).lower()
        explicit_unit = ing_data.get("unit")
        if explicit_unit is not None and str(explicit_unit).strip():
            unit = str(explicit_unit).strip()[:50]

        # Prior, rate %, allowable: filled only after Run validation — not at Excel extract
        payload = dict(
            ingredient_id=ing_id,
            contract_extracted_ingredient_id=cei_id,
            ingredient_name=name,
            quantity=ing_data.get("quantity"),
            unit_cost=ing_data.get("unit_cost"),
            units_per_case=ing_data.get("units_per_case"),
            total_cost=ing_data.get("total_cost"),
            prior_cost=None,
            rate_of_change=None,
            allowable_change_frequency=None,
            notes=notes,
            unit=unit,
            source_row_key=key,
            validation_status="PENDING",
            review_status="PENDING",
            violations=[],
            status="Pending",
        )

        item = IngredientLineItem(cost_model_id=cost_model_id, **payload)
        db.add(item)

    await db.flush()

    # Replace non-ingredient sections (no idempotency keys yet)
    for model in (ManufacturingLineItem, FreightLineItem, DeliveredPricingItem):
        prev = await db.execute(select(model).where(model.cost_model_id == cost_model_id))
        for row in prev.scalars().all():
            await db.delete(row)

    for row in parsed.get("manufacturing") or []:
        roc = row.get("rate_of_change")
        if roc is not None:
            try:
                roc = _cap_rate_of_change_pct(float(roc))
            except (TypeError, ValueError):
                roc = None
        # Same CEI resolution as raw materials: ingredient catalog id (if any) + name match, then mfg fallback.
        item_name = str(row.get("item") or "Manufacturing").strip()
        ing_id_mfg = await _match_ingredient_id(db, item_name)
        mcei_row = match_contract_extracted_ingredient(
            contract_ceis,
            ingredient_id=ing_id_mfg,
            ingredient_name=item_name,
        )
        if mcei_row is None:
            mcei_row = match_contract_extracted_for_manufacturing_line(
                contract_ceis,
                contract_extracted_ingredient_id=None,
                item_name=item_name,
            )
        mcei_id = mcei_row.id if mcei_row else None
        db.add(
            ManufacturingLineItem(
                cost_model_id=cost_model_id,
                contract_extracted_ingredient_id=mcei_id,
                item=item_name,
                cost=row.get("cost"),
                prior_cost=row.get("prior_cost"),
                rate_of_change=roc,
                status="Pending",
                validation_status="PENDING",
                review_status="PENDING",
                violations=[],
            )
        )

    for row in parsed.get("freight") or []:
        loc = row.get("freight_location") or row.get("location") or "Unknown"
        db.add(
            FreightLineItem(
                cost_model_id=cost_model_id,
                freight_location=str(loc),
                less_than_10000=row.get("less_than_10000"),
                twenty_thousand=row.get("twenty_thousand"),
                ftl=row.get("ftl"),
                target_order_bracket=row.get("target_order_bracket"),
                freight_per_cs=row.get("freight_per_cs"),
            )
        )

    for row in parsed.get("delivered_pricing") or []:
        price = row.get("delivered_price_per_cs")
        if price is None:
            continue
        db.add(
            DeliveredPricingItem(
                cost_model_id=cost_model_id,
                location=str(row.get("location") or "Unknown"),
                delivered_price_per_cs=float(price),
            )
        )

    total_ing = sum(float(x.get("total_cost") or 0) for x in ingredients)
    cm.ingredients_cost = total_ing
    cm.line_items = len(ingredients) + len(parsed.get("manufacturing") or []) + len(parsed.get("freight") or []) + len(parsed.get("delivered_pricing") or [])
    cm.total_cost = total_ing
    cm.total_fob_price = parsed.get("total_fob_price")
    if parsed.get("pricing_effective"):
        cm.period = cm.period or str(parsed["pricing_effective"])

    await db.flush()
    return parsed


async def extract_and_upsert_cost_model_lines(
    db: AsyncSession,
    cost_model_id: UUID,
    file_content: bytes,
    filename: str,
) -> dict[str, Any]:
    """
    Idempotent upsert of ingredient lines from parsed file.
    Also refreshes manufacturing, freight, delivered pricing (delete children + re-insert for simplicity).
    """
    cm_result = await db.execute(select(CostModel).where(CostModel.id == cost_model_id))
    cm = cm_result.scalar_one_or_none()
    if not cm:
        raise ValueError("Cost model not found")
    if not cm.contract_id:
        raise ValueError("Cost model has no contract_id; cannot map contract ingredients")

    parsed = _parse_cost_model_file(file_content, filename)
    return await apply_parsed_cost_model_lines(db, cost_model_id, parsed)
