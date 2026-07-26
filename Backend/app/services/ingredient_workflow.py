"""Ingredient aggregates, price history, and extracted-ingredient side effects."""

from __future__ import annotations

from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Any, Optional
from uuid import UUID

import re

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.contract import Contract, ContractExtractedIngredient
from app.models.ingredient import Ingredient, IngredientPriceHistory, IngredientVendorSource
from app.models.product import BOMItem
from app.models.vendor import Vendor


def lead_time_days_from_contract(contract: Contract) -> int:
    """Whole days from ``contract.contract_metadata`` (canonical key ``lead_time_days``; common aliases accepted)."""
    meta = contract.contract_metadata
    if not isinstance(meta, dict):
        return 0
    for key in (
        "lead_time_days",
        "leadTimeDays",
        "lead_time",
        "leadTime",
        "leadtimedays",
    ):
        v = meta.get(key)
        if v is not None:
            try:
                return max(0, int(float(v)))
            except (TypeError, ValueError):
                continue
    return 0


def moq_fields_from_extracted(extracted: ContractExtractedIngredient) -> tuple[float, Optional[str]]:
    try:
        moq = float(extracted.minimum_order_quantity or 0)
    except (TypeError, ValueError):
        moq = 0.0
    unit_raw = (extracted.minimum_order_quantity_unit or "").strip()
    if not unit_raw or unit_raw == "0":
        return moq, None
    return moq, unit_raw


def _f(x: Any) -> Optional[float]:
    if isinstance(x, dict):
        return price_json_to_latest_float(x)
    if x is None:
        return None
    return float(x)


_MONTHS_BY_PREFIX = {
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


def period_key_from_date(d: date) -> str:
    """e.g. 2026-04-06 -> 'Apr-2026'."""
    return d.strftime("%b-%Y")


_ISO_YM_RE = re.compile(r"^(?P<y>\d{4})-(?P<m>\d{2})$")
_MON_YEAR_RE = re.compile(r"^(?P<mon>[A-Za-z]{3,9})[-\s](?P<y>\d{4})$")


def _period_key_to_date(key: str) -> Optional[date]:
    s = str(key or "").strip()
    if not s:
        return None
    m = _ISO_YM_RE.match(s)
    if m:
        return date(int(m.group("y")), int(m.group("m")), 1)
    m = _MON_YEAR_RE.match(s)
    if not m:
        return None
    mon_raw = m.group("mon").strip().lower()
    mon_prefix = mon_raw[:3]
    mon_num = _MONTHS_BY_PREFIX.get(mon_prefix)
    if not mon_num:
        return None
    return date(int(m.group("y")), mon_num, 1)


def price_json_to_latest_float(price_json: Any) -> Optional[float]:
    """
    Accepts either a numeric or a JSON month->price mapping.

    Selection rule:
    - If keys can be parsed to dates, use the max date.
    - Otherwise, use the max numeric value.
    """
    if price_json is None:
        return None
    if isinstance(price_json, (int, float, Decimal)):
        return float(price_json)
    if isinstance(price_json, str):
        try:
            return float(price_json)
        except (TypeError, ValueError):
            return None
    if not isinstance(price_json, dict):
        return None
    if not price_json:
        return None

    latest_dt: Optional[date] = None
    latest_val: Optional[float] = None
    fallback_vals: list[float] = []
    for k, v in price_json.items():
        try:
            fv = float(v)
        except (TypeError, ValueError):
            continue
        dt = _period_key_to_date(str(k))
        if dt is not None:
            if latest_dt is None or dt > latest_dt:
                latest_dt = dt
                latest_val = fv
        else:
            fallback_vals.append(fv)
    if latest_val is not None:
        return latest_val
    return max(fallback_vals) if fallback_vals else None


def price_json_to_all_values(price_json: Any) -> list[float]:
    """Return all numeric values from a JSON mapping, dropping non-numerics."""
    if not isinstance(price_json, dict):
        v = price_json_to_latest_float(price_json)
        return [v] if v is not None else []
    out: list[float] = []
    for v in price_json.values():
        try:
            out.append(float(v))
        except (TypeError, ValueError):
            continue
    return out


def spread_pct(low: Optional[float], high: Optional[float]) -> Optional[float]:
    if low is None or high is None or low <= 0:
        return None
    return round(((high - low) / low) * 100, 2)


def derive_sourcing_risk(active_vendor_count: int) -> str:
    if active_vendor_count <= 0:
        return "none"
    if active_vendor_count == 1:
        return "single_source"
    return "multi_sourced"


def derive_ingredient_status(active_vendor_count: int) -> str:
    if active_vendor_count <= 0:
        return "Unavailable"
    if active_vendor_count == 1:
        return "Limited"
    return "Available"


async def append_price_history(
    db: AsyncSession,
    *,
    ingredient_id: UUID,
    price: float,
    unit: str,
    vendor_id: Optional[UUID] = None,
    contract_id: Optional[UUID] = None,
    source: str = "manual",
) -> None:
    row = IngredientPriceHistory(
        ingredient_id=ingredient_id,
        vendor_id=vendor_id,
        contract_id=contract_id,
        price=price,
        unit=unit,
        effective_date=date.today(),
        source=source,
        recorded_at=datetime.now(timezone.utc),
    )
    db.add(row)


async def sync_ingredient_prices_from_history(
    db: AsyncSession, ingredient_id: UUID
) -> tuple[Optional[float], Optional[float], Optional[float]]:
    """Last two history points by effective_date desc, recorded_at desc → current, previous, pct."""
    r = await db.execute(
        select(IngredientPriceHistory)
        .where(IngredientPriceHistory.ingredient_id == ingredient_id)
        .order_by(IngredientPriceHistory.effective_date.desc(), IngredientPriceHistory.recorded_at.desc())
        .limit(2)
    )
    rows = list(r.scalars().all())
    if not rows:
        return None, None, None
    cur = _f(rows[0].price)
    prev = _f(rows[1].price) if len(rows) > 1 else None
    pct = None
    if cur is not None and prev is not None and prev > 0:
        pct = round(((cur - prev) / prev) * 100, 2)
    return cur, prev, pct


async def load_stats_for_ingredients(
    db: AsyncSession, ingredient_ids: list[UUID]
) -> dict[UUID, dict[str, Any]]:
    if not ingredient_ids:
        return {}
    out: dict[UUID, dict[str, Any]] = {
        iid: {
            "vendor_count": 0,
            "active_vendor_count": 0,
            "lowest_active": None,
            "highest_active": None,
        }
        for iid in ingredient_ids
    }

    r = await db.execute(select(IngredientVendorSource).where(IngredientVendorSource.ingredient_id.in_(ingredient_ids)))
    sources = list(r.scalars().all())
    for src in sources:
        st = out[src.ingredient_id]
        st["vendor_count"] += 1
        if src.status != "Active":
            continue
        st["active_vendor_count"] += 1
        price_val = price_json_to_latest_float(src.price)
        if price_val is None:
            continue
        if st["lowest_active"] is None or price_val < st["lowest_active"]:
            st["lowest_active"] = price_val
        if st["highest_active"] is None or price_val > st["highest_active"]:
            st["highest_active"] = price_val

    return out


async def load_primary_vendor_for_ingredients(
    db: AsyncSession, ingredient_ids: list[UUID]
) -> dict[UUID, tuple[Optional[UUID], Optional[str]]]:
    """Prefer is_primary row; else lowest-price Active source."""
    if not ingredient_ids:
        return {}
    r = await db.execute(
        select(IngredientVendorSource, Vendor.name)
        .join(Vendor, IngredientVendorSource.vendor_id == Vendor.id)
        .where(
            IngredientVendorSource.ingredient_id.in_(ingredient_ids),
            IngredientVendorSource.is_primary.is_(True),
        )
    )
    primary: dict[UUID, tuple[Optional[UUID], Optional[str]]] = {}
    for src, vname in r.all():
        primary[src.ingredient_id] = (src.vendor_id, vname)

    missing = [i for i in ingredient_ids if i not in primary]
    if not missing:
        return primary

    r2 = await db.execute(
        select(IngredientVendorSource, Vendor.name)
        .join(Vendor, IngredientVendorSource.vendor_id == Vendor.id)
        .where(
            IngredientVendorSource.ingredient_id.in_(missing),
            IngredientVendorSource.status == "Active",
        )
    )

    rows = list(r2.all())
    # Deterministic: lowest latest price, then oldest created_at.
    rows.sort(
        key=lambda t: (
            price_json_to_latest_float(t[0].price) if price_json_to_latest_float(t[0].price) is not None else float("inf"),
            t[0].created_at,
            str(t[0].id),
        )
    )
    for src, vname in rows:
        if src.ingredient_id in primary:
            continue
        primary[src.ingredient_id] = (src.vendor_id, vname)
        if len(primary) == len(ingredient_ids):
            break
    return primary


async def count_bom_usages(db: AsyncSession, ingredient_id: UUID) -> int:
    r = await db.execute(select(func.count()).select_from(BOMItem).where(BOMItem.ingredient_id == ingredient_id))
    return int(r.scalar() or 0)


def display_price_unit(
    ingredient: Ingredient,
    lowest_active: Optional[float],
    primary_unit_from_source: Optional[str],
) -> tuple[Optional[float], str]:
    if lowest_active is not None:
        return lowest_active, primary_unit_from_source or ingredient.unit
    if ingredient.current_price is not None:
        p = ingredient.current_price
        if isinstance(p, Decimal):
            p = float(p)
        return float(p), ingredient.unit
    return None, ingredient.unit


async def ensure_vendor_source_for_extracted_link(
    db: AsyncSession,
    *,
    ingredient_id: UUID,
    contract: Contract,
    extracted: ContractExtractedIngredient,
    clear_other_primary: bool = False,
) -> IngredientVendorSource:
    """Create or update vendor source when linking extraction to master ingredient."""
    vendor_id = contract.vendor_id
    v_row = await db.execute(select(Vendor).where(Vendor.id == vendor_id))
    vendor = v_row.scalar_one()

    price = float(extracted.extracted_price or 0)
    key = period_key_from_date(contract.start_date) if getattr(contract, "start_date", None) else period_key_from_date(date.today())
    price_json = {key: price}
    unit = extracted.extracted_unit or "kg"
    lt = lead_time_days_from_contract(contract)
    moq, moq_u = moq_fields_from_extracted(extracted)
    neg_at = contract.uploaded_at

    existing = await db.execute(
        select(IngredientVendorSource).where(
            IngredientVendorSource.ingredient_id == ingredient_id,
            IngredientVendorSource.vendor_id == vendor_id,
            IngredientVendorSource.contract_id == contract.id,
        )
    )
    src = existing.scalar_one_or_none()
    contract_ref = contract.title

    if clear_other_primary:
        primaries = await db.execute(
            select(IngredientVendorSource).where(
                IngredientVendorSource.ingredient_id == ingredient_id,
                IngredientVendorSource.is_primary.is_(True),
            )
        )
        for p in primaries.scalars().all():
            p.is_primary = False

    if src:
        src.price = price_json
        src.unit = unit
        src.vendor_name = vendor.name
        src.contract_ref = contract_ref
        src.status = "Active"
        src.lead_time_days = lt
        src.moq = moq
        src.moq_unit = moq_u
        src.last_negotiated = neg_at
        await db.flush()
        await db.refresh(src)
        return src

    src = IngredientVendorSource(
        ingredient_id=ingredient_id,
        vendor_id=vendor_id,
        vendor_name=vendor.name,
        contract_id=contract.id,
        contract_ref=contract_ref,
        price=price_json,
        unit=unit,
        is_primary=False,
        lead_time_days=lt,
        moq=moq,
        moq_unit=moq_u,
        last_negotiated=neg_at,
        status="Active",
    )
    db.add(src)
    await db.flush()
    await db.refresh(src)
    return src


async def create_vendor_source_for_new_ingredient_from_extracted(
    db: AsyncSession,
    *,
    ingredient: Ingredient,
    contract: Contract,
    extracted: ContractExtractedIngredient,
) -> IngredientVendorSource:
    vendor_id = contract.vendor_id
    v_row = await db.execute(select(Vendor).where(Vendor.id == vendor_id))
    vendor = v_row.scalar_one()
    price = float(extracted.extracted_price or 0)
    key = period_key_from_date(contract.start_date) if getattr(contract, "start_date", None) else period_key_from_date(date.today())
    price_json = {key: price}
    unit = extracted.extracted_unit or ingredient.unit
    lt = lead_time_days_from_contract(contract)
    moq, moq_u = moq_fields_from_extracted(extracted)
    neg_at = contract.uploaded_at

    primaries = await db.execute(
        select(IngredientVendorSource).where(
            IngredientVendorSource.ingredient_id == ingredient.id,
            IngredientVendorSource.is_primary.is_(True),
        )
    )
    for p in primaries.scalars().all():
        p.is_primary = False

    src = IngredientVendorSource(
        ingredient_id=ingredient.id,
        vendor_id=vendor_id,
        vendor_name=vendor.name,
        contract_id=contract.id,
        contract_ref=contract.title,
        price=price_json,
        unit=unit,
        is_primary=True,
        lead_time_days=lt,
        moq=moq,
        moq_unit=moq_u,
        last_negotiated=neg_at,
        status="Active",
    )
    db.add(src)
    ingredient.primary_vendor = vendor.name
    ingredient.current_price = price
    await db.flush()
    await db.refresh(src)
    return src
