"""Recompute vendors.total_spend (JSON: period key -> BOM-aggregated spend) from BOM × IVS pricing."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timezone
from typing import Dict, Iterable, Optional
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ingredient import Ingredient, IngredientVendorSource
from app.models.product import BOMItem, Product
from app.models.vendor import Vendor
from app.services.dashboard_data import _nearest_period_value
from app.services.product_bom import _period_cost_dict, _to_float


async def recompute_vendor_bom_spend_json(db: AsyncSession, vendor_id: UUID) -> Dict[str, float]:
    """Sum BOM line spends per period for one vendor (same rules as dashboard top vendors)."""
    bom_rows = (await db.execute(select(BOMItem))).scalars().all()
    product_ids = {b.product_id for b in bom_rows}
    primary_vendor_by_product: Dict[UUID, UUID | None] = {}
    if product_ids:
        pv_rows = (
            await db.execute(
                select(Product.id, Product.primary_vendor_id).where(Product.id.in_(product_ids))
            )
        ).all()
        primary_vendor_by_product = {row[0]: row[1] for row in pv_rows}

    ing_ids = {b.ingredient_id for b in bom_rows}
    ing_by_id: Dict[UUID, Ingredient] = {}
    if ing_ids:
        ir = await db.execute(select(Ingredient).where(Ingredient.id.in_(ing_ids)))
        ing_by_id = {i.id: i for i in ir.scalars().all()}

    ivs_rows = (
        await db.execute(select(IngredientVendorSource).where(IngredientVendorSource.status == "Active"))
    ).scalars().all()

    ivs_by_pair: Dict[tuple[UUID, UUID], list[IngredientVendorSource]] = defaultdict(list)
    for row in ivs_rows:
        ivs_by_pair[(row.ingredient_id, row.vendor_id)].append(row)
    for rows in ivs_by_pair.values():
        rows.sort(key=lambda x: (not x.is_primary, str(x.id)))

    period_totals: Dict[str, float] = defaultdict(float)
    default_period_key = datetime.now(timezone.utc).date().strftime("%b-%Y")

    for bom in bom_rows:
        vid = bom.vendor_id or primary_vendor_by_product.get(bom.product_id)
        if vid != vendor_id:
            continue
        qty = float(bom.quantity or 0)
        pair = (bom.ingredient_id, vid)
        ivs_list = ivs_by_pair.get(pair)
        raw_cost = bom.cost
        cost_json: Optional[dict[str, float]] = None
        if isinstance(raw_cost, dict):
            cost_json = _period_cost_dict(raw_cost)
        legacy_line_total: float | None = None
        if raw_cost is not None and not isinstance(raw_cost, dict):
            try:
                legacy_line_total = float(raw_cost)
            except (TypeError, ValueError):
                legacy_line_total = None

        price_json: dict | None = None
        if ivs_list:
            ivs = ivs_list[0]
            if isinstance(ivs.price, dict):
                price_json = ivs.price or None
            # non-dict IVS.price handled in empty period_keys branch via _to_float

        period_keys: set[str] = set()
        if price_json:
            period_keys |= {str(k) for k in price_json.keys()}
        if cost_json:
            period_keys |= {str(k) for k in cost_json.keys()}

        # No month keys on IVS or BOM (empty JSON, null, legacy scalar only, or IVS inactive):
        # still attribute spend using the same fallbacks as BOM line cost computation.
        if not period_keys:
            line_spend = 0.0
            if ivs_list:
                ivs = ivs_list[0]
                unit = _to_float(ivs.price)
                line_spend = qty * unit
            if line_spend <= 0 and legacy_line_total is not None and legacy_line_total > 0:
                line_spend = legacy_line_total
            if line_spend <= 0 and cost_json:
                line_spend = _to_float(cost_json)
            if line_spend <= 0:
                ing = ing_by_id.get(bom.ingredient_id)
                if ing is not None and ing.current_price is not None:
                    line_spend = qty * _to_float(ing.current_price)
            if line_spend > 0:
                period_totals[default_period_key] += line_spend
            continue

        for canonical_key in period_keys:
            line_spend = 0.0
            if ivs_list:
                ivs = ivs_list[0]
                pj = ivs.price if isinstance(ivs.price, dict) else None
                unit_cost = _nearest_period_value(pj, canonical_key)
                if unit_cost <= 0 and not isinstance(ivs.price, dict):
                    unit_cost = _to_float(ivs.price)
                line_spend = qty * unit_cost
            if line_spend <= 0 and cost_json:
                line_spend = _nearest_period_value(cost_json, canonical_key)
            if line_spend <= 0:
                ing = ing_by_id.get(bom.ingredient_id)
                if ing is not None and ing.current_price is not None:
                    line_spend = qty * _to_float(ing.current_price)
            if line_spend > 0:
                period_totals[canonical_key] += line_spend

    out = {k: round(v, 2) for k, v in period_totals.items() if v > 0}
    return dict(sorted(out.items()))


async def refresh_vendor_bom_spend(db: AsyncSession, vendor_id: UUID) -> None:
    """Persist recomputed period totals to vendors.total_spend."""
    payload = await recompute_vendor_bom_spend_json(db, vendor_id)
    await db.execute(update(Vendor).where(Vendor.id == vendor_id).values(total_spend=payload))


async def refresh_vendor_bom_spend_many(db: AsyncSession, vendor_ids: Iterable[UUID | None]) -> None:
    """Recompute BOM spend JSON for each distinct non-null vendor id."""
    seen: set[UUID] = set()
    for vid in vendor_ids:
        if vid is not None and vid not in seen:
            seen.add(vid)
            await refresh_vendor_bom_spend(db, vid)


async def effective_vendor_ids_for_product(db: AsyncSession, product_id: UUID) -> set[UUID]:
    """Distinct vendors attributed from BOM lines (explicit vendor or product primary)."""
    p = (await db.execute(select(Product).where(Product.id == product_id))).scalar_one_or_none()
    primary = p.primary_vendor_id if p else None
    boms = (await db.execute(select(BOMItem).where(BOMItem.product_id == product_id))).scalars().all()
    out: set[UUID] = set()
    for bom in boms:
        vid = bom.vendor_id or primary
        if vid:
            out.add(vid)
    return out


async def refresh_vendors_touched_by_product_bom(
    db: AsyncSession,
    product_id: UUID,
    *,
    prior_vendor_ids: Optional[set[UUID]] = None,
) -> None:
    """Recompute ``vendors.total_spend`` for vendors tied to this product's BOM before and/or after a mutation.

    Include *prior* when a line is removed or its attributed vendor changes, so vendors who no longer
    appear on this product still get their global totals updated.
    """
    current = await effective_vendor_ids_for_product(db, product_id)
    combined = set(current)
    if prior_vendor_ids:
        combined |= prior_vendor_ids
    await refresh_vendor_bom_spend_many(db, combined)
