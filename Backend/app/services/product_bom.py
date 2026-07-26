"""Product BOM helpers: create lines, sync product_vendors, roll up cost, group by vendor."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from decimal import Decimal
import re
from typing import Any, Mapping, Sequence
from uuid import UUID

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundException
from app.models.ingredient import Ingredient, IngredientVendorSource
from app.models.product import BOMItem, Product, ProductVendor
from app.models.vendor import Vendor, VendorRiskAssessment

MAPPING_INDEPENDENT = "INDEPENDENT"
MAPPING_VENDOR_MAPPED = "VENDOR_MAPPED"


def wrap_month_year_cost(value: float) -> dict[str, float]:
    """Store a single line cost under the current UTC calendar month key (e.g. Apr-2026)."""
    from datetime import datetime, timezone

    key = datetime.now(timezone.utc).date().strftime("%b-%Y")
    return {key: round(float(value), 2)}


def _period_cost_dict(cost: Any) -> dict[str, float]:
    """Normalize BOM line cost JSON to period -> line total."""
    if cost is None:
        return {}
    if isinstance(cost, dict):
        out: dict[str, float] = {}
        for k, val in cost.items():
            try:
                out[str(k)] = round(float(val), 2)
            except (TypeError, ValueError):
                continue
        return out
    return {}


def _period_tuple_from_key(s: str) -> tuple[int, int] | None:
    """Parse a period key to (year, month) for ordering. Supports YYYY-MM and Mon-YYYY."""
    s = str(s or "").strip()
    m = re.match(r"^(?P<y>\d{4})-(?P<m>\d{2})$", s)
    if m:
        return (int(m.group("y")), int(m.group("m")))
    m2 = re.match(r"^(?P<mon>[A-Za-z]{3,9})[-\s](?P<y>\d{4})$", s)
    if m2:
        mon_prefix = m2.group("mon").strip().lower()[:3]
        months = {
            "jan": 1,
            "feb": 2,
            "mar": 3,
            "apr": 4,
            "may": 5,
            "jun": 6,
            "jul": 7,
            "aug": 8,
            "sep": 9,
            "oct": 10,
            "nov": 11,
            "dec": 12,
        }
        mon_num = months.get(mon_prefix)
        if mon_num:
            return (int(m2.group("y")), mon_num)
    return None


def _sort_period_keys(keys: list[str]) -> list[str]:
    """Chronological order for Mon-YYYY / YYYY-MM style keys."""

    def sort_key(k: str) -> tuple:
        t = _period_tuple_from_key(k)
        if t is not None:
            return (0, t[0], t[1])
        return (1, k)

    return sorted(keys, key=sort_key)


def normalize_unit_key(unit: str) -> str:
    """Canonical unit label; aligned with Frontend ProductFormPage normalizeUnitKey."""
    normalized = (unit or "").strip().lower()
    aliases: dict[str, str] = {
        "l": "L",
        "ml": "ml",
        "m l": "ml",
        "milliliter": "ml",
        "millilitre": "ml",
        "milliliters": "ml",
        "millilitres": "ml",
        "liters": "L",
        "litres": "L",
        "liter": "L",
        "litre": "L",
        "ltr": "L",
        "ltrs": "L",
        "gram": "g",
        "grams": "g",
        "gm": "g",
        "gms": "g",
        "kilogram": "kg",
        "kilograms": "kg",
        "kgs": "kg",
        "milligram": "mg",
        "milligrams": "mg",
        "ounce": "oz",
        "ounces": "oz",
        "pound": "lb",
        "pounds": "lb",
        "lbs": "lb",
        "unit": "unit",
        "units": "unit",
        "pc": "pcs",
        "piece": "pcs",
        "pieces": "pcs",
        "package": "pkg",
        "packages": "pkg",
    }
    return aliases.get(normalized, normalized)


def convert_quantity_between_units(quantity: float, from_unit_raw: str, to_unit_raw: str) -> float | None:
    """Convert quantity along mass or volume chains; None if incompatible (matches frontend)."""
    from_u = normalize_unit_key(from_unit_raw)
    to_u = normalize_unit_key(to_unit_raw)
    if from_u == to_u:
        return float(quantity)

    weight_to_gram: dict[str, float] = {
        "mg": 0.001,
        "g": 1.0,
        "kg": 1000.0,
        "oz": 28.349523125,
        "lb": 453.59237,
    }
    volume_to_ml: dict[str, float] = {
        "ml": 1.0,
        "L": 1000.0,
        "fl oz": 29.5735295625,
        "tsp": 4.92892159375,
        "tbsp": 14.78676478125,
        "cup": 236.5882365,
        "gal": 3785.411784,
    }

    wf = weight_to_gram.get(from_u)
    wt = weight_to_gram.get(to_u)
    if wf is not None and wt is not None:
        return (float(quantity) * wf) / wt

    vf = volume_to_ml.get(from_u)
    vt = volume_to_ml.get(to_u)
    if vf is not None and vt is not None:
        return (float(quantity) * vf) / vt

    return None


def quantity_in_ingredient_catalog_unit(
    quantity: float, bom_unit: str, catalog_unit: str
) -> float | None:
    """BOM qty expressed in ``ingredient.unit`` (catalog price basis). None if units cannot be converted."""
    converted = convert_quantity_between_units(quantity, bom_unit, catalog_unit)
    if converted is not None:
        return converted
    if normalize_unit_key(bom_unit) == normalize_unit_key(catalog_unit):
        return float(quantity)
    return None


def convert_unit_price_between_units(
    price_per_from_unit: float, from_unit: str, to_unit: str
) -> float:
    """Express ``price_per_from_unit`` (money per ``from_unit``) as money per ``to_unit`` (same material basis)."""
    fu = str(from_unit or "").strip()
    tu = str(to_unit or "").strip()
    if not fu or not tu or normalize_unit_key(fu) == normalize_unit_key(tu):
        return round(float(price_per_from_unit), 6)
    mult = quantity_in_ingredient_catalog_unit(1.0, tu, fu)
    if mult is None or mult <= 0:
        return round(float(price_per_from_unit), 6)
    return round(float(price_per_from_unit) * mult, 6)


def latest_period_key_from_price_json(v: Any) -> str | None:
    """Same chronology as ``_to_float`` on a dict: return the key for the latest period, else max-value key."""
    if not isinstance(v, dict) or not v:
        return None
    latest_dt = None
    latest_key: str | None = None
    latest_val: float | None = None
    fallback_max = float("-inf")
    fallback_key: str | None = None
    for k, val in v.items():
        try:
            fv = float(val)
        except (TypeError, ValueError):
            continue
        s = str(k or "").strip()
        dt = _period_tuple_from_key(s)
        if dt is not None:
            if latest_dt is None or dt > latest_dt:
                latest_dt = dt
                latest_key = s
                latest_val = fv
        else:
            if fv > fallback_max:
                fallback_max = fv
                fallback_key = s
    if latest_key is not None:
        return latest_key
    return fallback_key


def line_cost_json_for_period(line_total: float, period_key: str | None) -> dict[str, float]:
    """Store BOM line total under the IVS / pricing period key (not product creation date)."""
    from datetime import datetime, timezone

    key = period_key or datetime.now(timezone.utc).date().strftime("%b-%Y")
    return {key: round(float(line_total), 2)}


def merge_bom_line_cost_json(existing: Any, period_key: str | None, line_total: float) -> dict[str, float]:
    """Merge into existing month-year JSON; set or update one period without dropping others."""
    from datetime import datetime, timezone

    base = dict(_period_cost_dict(existing))
    key = period_key or datetime.now(timezone.utc).date().strftime("%b-%Y")
    base[key] = round(float(line_total), 2)
    return base


def _to_float(v: Any) -> float:
    if v is None:
        return 0.0
    if isinstance(v, dict):
        if not v:
            return 0.0
        # Prefer the latest month-year key if possible; fall back to numeric max.
        latest_dt = None
        latest_val: float | None = None
        fallback_vals: list[float] = []
        for k, val in v.items():
            try:
                fv = float(val)
            except (TypeError, ValueError):
                continue
            if fv is None:
                continue
            s = str(k or "").strip()
            # Supports: "Apr-2026", "April 2026", "2026-04"
            dt = _period_tuple_from_key(s)
            if dt is not None:
                if latest_dt is None or dt > latest_dt:
                    latest_dt = dt
                    latest_val = fv
            else:
                fallback_vals.append(fv)
        if latest_val is not None:
            return latest_val
        return max(fallback_vals) if fallback_vals else 0.0
    if isinstance(v, Decimal):
        return float(v)
    return float(v)


async def fetch_latest_risk_levels(
    db: AsyncSession, vendor_ids: Sequence[UUID]
) -> dict[UUID, str]:
    if not vendor_ids:
        return {}
    r = await db.execute(
        select(VendorRiskAssessment).where(VendorRiskAssessment.vendor_id.in_(vendor_ids))
    )
    rows = r.scalars().all()
    best: dict[UUID, VendorRiskAssessment] = {}
    for a in rows:
        cur = best.get(a.vendor_id)
        if cur is None or a.assessed_at > cur.assessed_at:
            best[a.vendor_id] = a
    return {vid: a.risk_level for vid, a in best.items()}


async def resolve_line_unit_price_and_period(
    db: AsyncSession,
    *,
    ingredient: Ingredient,
    vendor_id: UUID | None,
    mapping_type: str,
) -> tuple[float, str | None]:
    """Unit price (same rules as before) and the period key used for that price (IVS / ingredient JSON)."""
    if mapping_type == MAPPING_VENDOR_MAPPED and vendor_id is not None:
        r = await db.execute(
            select(IngredientVendorSource)
            .where(
                IngredientVendorSource.ingredient_id == ingredient.id,
                IngredientVendorSource.vendor_id == vendor_id,
                IngredientVendorSource.status == "Active",
            )
            .order_by(IngredientVendorSource.is_primary.desc())
            .limit(1)
        )
        ivs = r.scalar_one_or_none()
        if ivs is not None:
            pk = latest_period_key_from_price_json(ivs.price)
            return _to_float(ivs.price), pk
    cp = ingredient.current_price
    pk = latest_period_key_from_price_json(cp) if isinstance(cp, dict) else None
    return (_to_float(cp) or 0.0), pk


async def resolve_line_unit_price(
    db: AsyncSession,
    *,
    ingredient: Ingredient,
    vendor_id: UUID | None,
    mapping_type: str,
) -> float:
    u, _ = await resolve_line_unit_price_and_period(
        db, ingredient=ingredient, vendor_id=vendor_id, mapping_type=mapping_type
    )
    return u


async def catalog_effective_unit_price_and_period(
    db: AsyncSession,
    *,
    ingredient: Ingredient,
    vendor_id: UUID | None,
    mapping_type: str,
) -> tuple[float, str | None]:
    """$ per ``ingredient.unit`` from master ``current_price`` when > 0; else IVS converted to catalog unit."""
    master_raw = ingredient.current_price
    master = _to_float(master_raw)
    pk_master = latest_period_key_from_price_json(master_raw) if isinstance(master_raw, dict) else None

    if master > 0:
        return (master, pk_master)

    if mapping_type == MAPPING_VENDOR_MAPPED and vendor_id is not None:
        r = await db.execute(
            select(IngredientVendorSource)
            .where(
                IngredientVendorSource.ingredient_id == ingredient.id,
                IngredientVendorSource.vendor_id == vendor_id,
                IngredientVendorSource.status == "Active",
            )
            .order_by(IngredientVendorSource.is_primary.desc())
            .limit(1)
        )
        ivs = r.scalar_one_or_none()
        if ivs is not None:
            ivs_price = _to_float(ivs.price)
            pk = latest_period_key_from_price_json(ivs.price)
            n = quantity_in_ingredient_catalog_unit(1.0, ivs.unit, ingredient.unit)
            if n is not None and n > 0:
                return (ivs_price / n, pk)
            return (ivs_price, pk)

    r2 = await db.execute(
        select(IngredientVendorSource).where(
            IngredientVendorSource.ingredient_id == ingredient.id,
            IngredientVendorSource.status == "Active",
        )
    )
    best: tuple[float, str | None] | None = None
    for ivs in r2.scalars().all():
        ivs_price = _to_float(ivs.price)
        if ivs_price <= 0:
            continue
        pk = latest_period_key_from_price_json(ivs.price)
        n = quantity_in_ingredient_catalog_unit(1.0, ivs.unit, ingredient.unit)
        if n is None or n <= 0:
            continue
        per_cat = ivs_price / n
        if best is None or per_cat < best[0]:
            best = (per_cat, pk)
    if best is not None:
        return best
    return (0.0, pk_master)


async def bom_line_stored_cost_and_period(
    db: AsyncSession,
    *,
    ingredient: Ingredient,
    vendor_id: UUID | None,
    bom_quantity: float,
    bom_unit: str,
    mapping_type: str,
    override_line_total: float | None,
) -> tuple[float, str | None]:
    """Line total for ``bom_items.cost`` JSON and IVS/catalog period key."""
    if override_line_total is not None:
        _, period_key = await resolve_line_unit_price_and_period(
            db, ingredient=ingredient, vendor_id=vendor_id, mapping_type=mapping_type
        )
        return (round(float(override_line_total), 2), period_key)

    unit_price, period_key = await catalog_effective_unit_price_and_period(
        db, ingredient=ingredient, vendor_id=vendor_id, mapping_type=mapping_type
    )
    qty_cat = quantity_in_ingredient_catalog_unit(float(bom_quantity), bom_unit, ingredient.unit)
    if qty_cat is None:
        return (0.0, period_key)
    return (round(unit_price * qty_cat, 2), period_key)


async def compute_bom_line_cost(
    db: AsyncSession,
    *,
    ingredient_id: UUID,
    vendor_id: UUID | None,
    quantity: float,
    bom_unit: str,
    mapping_type: str,
    override_cost: float | None = None,
) -> float:
    i_res = await db.execute(select(Ingredient).where(Ingredient.id == ingredient_id))
    ingredient = i_res.scalar_one_or_none()
    if not ingredient:
        return 0.0
    total, _ = await bom_line_stored_cost_and_period(
        db,
        ingredient=ingredient,
        vendor_id=vendor_id,
        bom_quantity=float(quantity),
        bom_unit=str(bom_unit or ""),
        mapping_type=mapping_type,
        override_line_total=float(override_cost) if override_cost is not None else None,
    )
    return total


async def create_bom_items(
    db: AsyncSession,
    *,
    product_id: UUID,
    product_name: str,
    mapping_type: str,
    lines: Sequence[Any],
) -> None:
    """Create BOM rows from API ingredient lines (Pydantic models or duck-typed)."""
    for line in lines:
        i_res = await db.execute(select(Ingredient).where(Ingredient.id == line.ingredient_id))
        ingredient = i_res.scalar_one_or_none()
        if ingredient is None:
            raise NotFoundException("Ingredient", str(line.ingredient_id))

        eff_vendor: UUID | None = line.vendor_id if mapping_type == MAPPING_VENDOR_MAPPED else None
        vendor_name = None
        if eff_vendor is not None:
            v_res = await db.execute(select(Vendor).where(Vendor.id == eff_vendor))
            vendor = v_res.scalar_one_or_none()
            if vendor is None:
                raise NotFoundException("Vendor", str(eff_vendor))
            vendor_name = vendor.name

        qty = float(line.quantity)
        line_cost, period_key = await bom_line_stored_cost_and_period(
            db,
            ingredient=ingredient,
            vendor_id=eff_vendor,
            bom_quantity=qty,
            bom_unit=str(line.unit or ""),
            mapping_type=mapping_type,
            override_line_total=None,
        )

        from datetime import datetime, timezone

        now = datetime.now(timezone.utc)
        db.add(
            BOMItem(
                product_id=product_id,
                product_name=product_name,
                ingredient_id=ingredient.id,
                ingredient_name=ingredient.name,
                vendor_id=eff_vendor,
                vendor_name=vendor_name,
                quantity=qty,
                unit=line.unit,
                cost=line_cost_json_for_period(line_cost, period_key),
                created_at=now,
                updated_at=now,
            )
        )


async def sync_product_vendors(db: AsyncSession, product_id: UUID) -> None:
    await db.execute(delete(ProductVendor).where(ProductVendor.product_id == product_id))
    await db.flush()

    r = await db.execute(
        select(BOMItem.vendor_id)
        .where(BOMItem.product_id == product_id, BOMItem.vendor_id.isnot(None))
        .distinct()
    )
    vendor_ids = [row[0] for row in r.all()]
    if not vendor_ids:
        return

    v_res = await db.execute(select(Vendor).where(Vendor.id.in_(vendor_ids)))
    vendors = {v.id: v for v in v_res.scalars().all()}
    sorted_ids = sorted(vendor_ids, key=lambda x: str(x))

    from datetime import datetime, timezone

    now = datetime.now(timezone.utc)
    for i, vid in enumerate(sorted_ids):
        v = vendors.get(vid)
        db.add(
            ProductVendor(
                product_id=product_id,
                vendor_id=vid,
                vendor_name=v.name if v else None,
                is_primary=(i == 0),
                created_at=now,
            )
        )


def apply_product_margin(product: Product) -> None:
    """Margin % = (target_cost - unit_cost) / target_cost * 100. None when undefined or divide-by-zero."""
    if product.target_cost is None:
        product.margin = None
        return
    target = _to_float(product.target_cost)
    if target == 0:
        product.margin = None
        return
    if product.unit_cost is None:
        product.margin = None
        return
    unit = _to_float(product.unit_cost)
    product.margin = round((target - unit) / target * 100, 2)


async def calculate_product_cost(db: AsyncSession, product_id: UUID) -> None:
    """Sync ingredient_count, rollup ``product.unit_cost`` from BOM line period costs, and margin."""
    from datetime import datetime, timezone

    p_res = await db.execute(select(Product).where(Product.id == product_id))
    product = p_res.scalar_one_or_none()
    if product is None:
        return

    agg = await db.execute(
        select(func.count(BOMItem.id)).where(BOMItem.product_id == product_id)
    )
    count = int(agg.scalar_one() or 0)

    product.ingredient_count = count
    product.last_updated = datetime.now(timezone.utc)

    bom_r = await db.execute(select(BOMItem).where(BOMItem.product_id == product_id))
    bom_rows = list(bom_r.scalars().all())
    totals: dict[str, float] = defaultdict(float)
    for b in bom_rows:
        for pk, pv in _period_cost_dict(b.cost).items():
            totals[pk] = round(totals[pk] + float(pv), 6)
    if not totals:
        product.unit_cost = None
    else:
        ordered = _sort_period_keys(list(totals.keys()))
        product.unit_cost = {k: round(float(totals[k]), 2) for k in ordered}

    apply_product_margin(product)


@dataclass
class VendorBOMGroup:
    vendor_id: UUID | None
    vendor_name: str
    total_cost: float
    ingredients: list[dict[str, Any]]
    total_cost_by_period: dict[str, float] | None = None


async def group_bom_by_vendor(db: AsyncSession, product_id: UUID) -> list[VendorBOMGroup]:
    r = await db.execute(
        select(BOMItem).where(BOMItem.product_id == product_id).order_by(BOMItem.created_at)
    )
    items = list(r.scalars().all())
    ing_ids = {b.ingredient_id for b in items}
    catalog_by_ingredient: dict[UUID, str] = {}
    if ing_ids:
        iu = await db.execute(select(Ingredient.id, Ingredient.unit).where(Ingredient.id.in_(ing_ids)))
        for iid, iunit in iu.all():
            catalog_by_ingredient[iid] = (iunit or "").strip()

    buckets: dict[UUID | None, list[BOMItem]] = defaultdict(list)
    for b in items:
        buckets[b.vendor_id].append(b)

    vids = [k for k in buckets if k is not None]
    vendors_map: dict[UUID, Vendor] = {}
    if vids:
        vr = await db.execute(select(Vendor).where(Vendor.id.in_(vids)))
        vendors_map = {v.id: v for v in vr.scalars().all()}

    def sort_key(k: UUID | None) -> tuple[int, str]:
        if k is None:
            return (1, "")
        vn = vendors_map[k].name if k in vendors_map else ""
        return (0, vn.lower())

    out: list[VendorBOMGroup] = []
    for vid in sorted(buckets.keys(), key=sort_key):
        rows = buckets[vid]
        if vid is None:
            vname = "Independent"
        else:
            vname = vendors_map[vid].name if vid in vendors_map else (rows[0].vendor_name or "Unknown")
        total = sum(_to_float(b.cost) for b in rows)
        total_period: dict[str, float] = defaultdict(float)
        ing_list: list[dict[str, Any]] = []
        for b in rows:
            q = _to_float(b.quantity)
            c = _to_float(b.cost)
            unit_cost = round(c / q, 4) if q else 0.0
            period_totals = _period_cost_dict(b.cost)
            for pk, pv in period_totals.items():
                total_period[pk] = round(total_period[pk] + pv, 6)
            period_unit: dict[str, float] = {}
            if period_totals and q:
                for pk, pv in period_totals.items():
                    period_unit[pk] = round(pv / q, 4)
            ing_list.append(
                {
                    "ingredient_id": b.ingredient_id,
                    "name": b.ingredient_name or "",
                    "quantity": q,
                    "unit": b.unit,
                    "catalog_unit": catalog_by_ingredient.get(b.ingredient_id, ""),
                    "unit_cost": unit_cost,
                    "total_cost": round(c, 2),
                    "total_cost_by_period": period_totals if period_totals else None,
                    "unit_cost_by_period": period_unit if period_unit else None,
                }
            )
        out.append(
            VendorBOMGroup(
                vendor_id=vid,
                vendor_name=vname,
                total_cost=round(total, 2),
                ingredients=ing_list,
                total_cost_by_period=dict(total_period) if total_period else None,
            )
        )
    return out


async def bom_aggregates_by_vendor(
    db: AsyncSession, product_id: UUID
) -> Mapping[UUID | None, dict[str, float]]:
    r = await db.execute(select(BOMItem).where(BOMItem.product_id == product_id))
    by_v: dict[UUID | None, dict[str, float]] = defaultdict(lambda: {"ingredient_count": 0, "total_cost": 0.0})
    for b in r.scalars().all():
        key = b.vendor_id
        by_v[key]["ingredient_count"] += 1
        by_v[key]["total_cost"] += _to_float(b.cost)
    return by_v
