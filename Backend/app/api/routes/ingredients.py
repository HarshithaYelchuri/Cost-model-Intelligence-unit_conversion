from __future__ import annotations

from datetime import datetime, timezone
from typing import List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import and_, case, delete, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, ConflictException, NotFoundException
from app.core.ingredient_price_limits import clamp_ingredient_price_change_pct
from app.database import get_db
from app.models.contract import (
    CONTRACT_EXTRACTED_INGREDIENT_LINE_CATEGORY,
    Contract,
    ContractExtractedIngredient,
)
from app.models.ingredient import Ingredient, IngredientPriceHistory, IngredientVendorSource, UnmappedIngredient
from app.models.product import BOMItem, Product
from app.services.product_bom import _to_float as bom_cost_to_float
from app.models.user import User
from app.models.vendor import Vendor
from app.services.vendor_bom_spend import refresh_vendor_bom_spend
from app.schemas.common import MessageResponse, PaginatedResponse
from app.schemas.ingredient import (
    AssignUnmappedVendorRequest,
    ContractExtractedListItem,
    CreateIngredientFromExtractedRequest,
    IngredientCreate,
    IngredientDetailResponse,
    IngredientListItem,
    IngredientPriceTrend,
    IngredientProductUsageResponse,
    IngredientResponse,
    IngredientSummaryResponse,
    IngredientSourcingSummary,
    IngredientTabCounts,
    IngredientUpdate,
    IngredientVendorPriceResponse,
    LinkableContractForVendorSource,
    LinkExtractedIngredientRequest,
    MapUnmappedRequest,
    ContractWithExtractedMaterialsItem,
    PriceHistoryResponse,
    UnmappedIngredientResponse,
    VendorSourceCreate,
    VendorSourceResponse,
    VendorSourceUpdate,
)
from app.services.contract_extracted_actions import (
    create_new_ingredient_from_extracted_row,
    ignore_contract_extracted_row,
    link_extracted_to_master_ingredient,
)
from app.services.ingredient_workflow import (
    append_price_history,
    count_bom_usages,
    derive_ingredient_status,
    derive_sourcing_risk,
    display_price_unit,
    lead_time_days_from_contract,
    load_primary_vendor_for_ingredients,
    load_stats_for_ingredients,
    moq_fields_from_extracted,
    spread_pct,
    price_json_to_latest_float,
    period_key_from_date,
    sync_ingredient_prices_from_history,
)

router = APIRouter(prefix="/ingredients", tags=["Ingredients"])


def _ingredient_vendor_source_contract_selectable():
    """
    IVS rows suitable for sourcing UIs: no contract, or linked contract exists and is not archived
    or soft-deleted. Requires ``Contract`` outer-joined on ``IngredientVendorSource.contract_id``.
    """
    return or_(
        IngredientVendorSource.contract_id.is_(None),
        and_(
            Contract.id.isnot(None),
            Contract.is_archived.is_(False),
            Contract.deleted_at.is_(None),
        ),
    )


def _match_tier(score: Optional[int], matched_id: Optional[UUID]) -> str:
    if matched_id is None or score is None or score == 0:
        return "new"
    if score >= 85:
        return "high"
    if score >= 60:
        return "partial"
    return "low"


async def _enriched_vendor_sources(db: AsyncSession, ingredient_id: UUID) -> List[VendorSourceResponse]:
    r = await db.execute(
        select(IngredientVendorSource, Vendor.name)
        .join(Vendor, IngredientVendorSource.vendor_id == Vendor.id)
        .outerjoin(Contract, IngredientVendorSource.contract_id == Contract.id)
        .where(IngredientVendorSource.ingredient_id == ingredient_id)
        .where(_ingredient_vendor_source_contract_selectable())
        .order_by(IngredientVendorSource.is_primary.desc(), IngredientVendorSource.created_at.desc())
    )
    pairs = list(r.all())
    active_prices = [price_json_to_latest_float(s.price) for s, _ in pairs if s.status == "Active"]
    active_prices = [p for p in active_prices if p is not None]
    low = min(active_prices) if active_prices else None
    high = max(active_prices) if active_prices else None
    multi = len(active_prices) > 1
    out: List[VendorSourceResponse] = []
    for src, vname in pairs:
        price = price_json_to_latest_float(src.price) or 0.0
        is_active = src.status == "Active"
        is_best = bool(multi and is_active and low is not None and price == low)
        pct_vs = None
        if is_active and low is not None and low > 0 and price > low:
            pct_vs = round(((price - low) / low) * 100, 1)
        out.append(
            VendorSourceResponse(
                id=src.id,
                ingredient_id=src.ingredient_id,
                vendor_id=src.vendor_id,
                vendor_name=vname,
                contract_id=src.contract_id,
                contract_ref=src.contract_ref,
                price=price,
                unit=src.unit,
                is_primary=src.is_primary,
                lead_time_days=src.lead_time_days,
                moq=float(src.moq),
                moq_unit=src.moq_unit,
                status=src.status,
                last_negotiated=src.last_negotiated,
                created_at=src.created_at,
                is_best_price=is_best,
                pct_vs_best=pct_vs if multi else None,
                range_min=low,
                range_max=high,
            )
        )
    return out


async def _sync_ingredient_availability_from_vendor_sources(
    db: AsyncSession, ingredient_id: UUID
) -> None:
    """
    If the ingredient has at least one vendor source row but zero Active sources,
    set ingredient status to Unavailable. If there is at least one Active source and
    the ingredient is Unavailable, set status back to Available.
    """
    n_total_r = await db.execute(
        select(func.count())
        .select_from(IngredientVendorSource)
        .where(IngredientVendorSource.ingredient_id == ingredient_id)
    )
    n_total = int(n_total_r.scalar_one() or 0)
    if n_total == 0:
        return
    n_active_r = await db.execute(
        select(func.count())
        .select_from(IngredientVendorSource)
        .where(
            IngredientVendorSource.ingredient_id == ingredient_id,
            IngredientVendorSource.status == "Active",
        )
    )
    n_active = int(n_active_r.scalar_one() or 0)
    ing_row = await db.execute(select(Ingredient).where(Ingredient.id == ingredient_id))
    ing = ing_row.scalar_one_or_none()
    if not ing:
        return
    if n_active == 0:
        ing.status = "Unavailable"
    elif ing.status == "Unavailable":
        ing.status = "Available"


async def _sync_master_price_from_primary_vendor_source(
    db: AsyncSession,
    ingredient_id: UUID,
    source: IngredientVendorSource,
    *,
    price_touched: bool,
    primary_touched: bool,
) -> None:
    """
    When the primary Active vendor source's price or primary flag changes, align
    ingredients.current_price / previous_price / price_change and append history
    so the master row matches what the ingredient edit form does.
    """
    if not source.is_primary or source.status != "Active":
        return
    if not (price_touched or primary_touched):
        return

    ing_row = await db.execute(select(Ingredient).where(Ingredient.id == ingredient_id))
    ing = ing_row.scalar_one_or_none()
    if not ing:
        return

    new_p = price_json_to_latest_float(source.price)
    if new_p is None:
        return
    old_cur = float(ing.current_price) if ing.current_price is not None else None
    if old_cur is not None and abs(old_cur - new_p) < 1e-9:
        return

    ing.previous_price = ing.current_price
    if ing.previous_price is not None and float(ing.previous_price) > 0:
        ing.price_change = clamp_ingredient_price_change_pct(
            ((new_p - float(ing.previous_price)) / float(ing.previous_price)) * 100
        )
    else:
        ing.price_change = None
    ing.current_price = new_p
    if source.vendor_name:
        ing.primary_vendor = source.vendor_name
    await append_price_history(
        db,
        ingredient_id=ingredient_id,
        price=new_p,
        unit=source.unit,
        vendor_id=source.vendor_id,
        contract_id=source.contract_id,
        source="vendor_source_update",
    )


def _ingredient_response(ing: Ingredient) -> IngredientResponse:
    return IngredientResponse.model_validate(ing)


async def _build_list_item(
    db: AsyncSession,
    ing: Ingredient,
    stats: dict,
    primary_map: dict[UUID, tuple[Optional[UUID], Optional[str]]],
) -> IngredientListItem:
    vid, vname = primary_map.get(ing.id, (None, None))
    vc = int(stats.get("vendor_count", 0))
    avc = int(stats.get("active_vendor_count", 0))
    low_a = stats.get("lowest_active")
    high_a = stats.get("highest_active")
    disp, dunit = display_price_unit(ing, low_a, None)
    spr = spread_pct(low_a, high_a)
    hist_cur, hist_prev, hist_pct = await sync_ingredient_prices_from_history(db, ing.id)
    price_change_pct = hist_pct
    if price_change_pct is None and ing.price_change is not None:
        price_change_pct = float(ing.price_change)
    base = _ingredient_response(ing)
    derived = derive_ingredient_status(avc)
    add_vendors = max(0, vc - 1)
    return IngredientListItem(
        **base.model_dump(),
        primary_vendor_id=vid,
        primary_vendor_name=vname or ing.primary_vendor,
        vendor_count=vc,
        active_vendor_count=avc,
        additional_vendor_count=add_vendors,
        display_price=disp,
        display_unit=dunit or ing.unit,
        price_change_pct=price_change_pct,
        lowest_active_price=low_a,
        highest_active_price=high_a,
        price_spread_pct=spr,
        derived_status=derived,
    )


# ─── Static routes (before /{ingredient_id}) ─────────────────────

# Contract-extracted tab: materials / raw-material lines only; active contracts (not archived; not expired/superseded).
def _contract_extracted_materials_lines_scope():
    return and_(
        Contract.is_archived.is_(False),
        Contract.status.notin_(("Expired", "Superseded")),
        or_(
            ContractExtractedIngredient.line_category == CONTRACT_EXTRACTED_INGREDIENT_LINE_CATEGORY,
            ContractExtractedIngredient.line_category.is_(None),
        ),
    )


@router.get("/summary", response_model=IngredientSummaryResponse)
async def ingredients_summary(db: AsyncSession = Depends(get_db)):
    master = await db.execute(select(func.count()).select_from(Ingredient))
    unmapped = await db.execute(select(func.count()).select_from(UnmappedIngredient))
    scope = _contract_extracted_materials_lines_scope()
    ext_total = await db.execute(
        select(func.count())
        .select_from(ContractExtractedIngredient)
        .join(Contract, ContractExtractedIngredient.contract_id == Contract.id)
        .where(scope)
    )
    pending = await db.execute(
        select(func.count())
        .select_from(ContractExtractedIngredient)
        .join(Contract, ContractExtractedIngredient.contract_id == Contract.id)
        .where(scope, ContractExtractedIngredient.status == "Pending Review")
    )
    linked = await db.execute(
        select(func.count())
        .select_from(ContractExtractedIngredient)
        .join(Contract, ContractExtractedIngredient.contract_id == Contract.id)
        .where(scope, ContractExtractedIngredient.status == "Linked")
    )
    created = await db.execute(
        select(func.count())
        .select_from(ContractExtractedIngredient)
        .join(Contract, ContractExtractedIngredient.contract_id == Contract.id)
        .where(scope, ContractExtractedIngredient.status == "Created New")
    )
    ignored = await db.execute(
        select(func.count())
        .select_from(ContractExtractedIngredient)
        .join(Contract, ContractExtractedIngredient.contract_id == Contract.id)
        .where(scope, ContractExtractedIngredient.status == "Ignored")
    )
    return IngredientSummaryResponse(
        master_ingredient_count=int(master.scalar() or 0),
        extracted_pending_count=int(pending.scalar() or 0),
        extracted_linked_count=int(linked.scalar() or 0),
        extracted_created_new_count=int(created.scalar() or 0),
        extracted_ignored_count=int(ignored.scalar() or 0),
        extracted_total_count=int(ext_total.scalar() or 0),
        unmapped_count=int(unmapped.scalar() or 0),
    )


@router.get(
    "/contract-extracted/contracts",
    response_model=List[ContractWithExtractedMaterialsItem],
)
async def list_contracts_with_extracted_material_lines(db: AsyncSession = Depends(get_db)):
    """Distinct contracts that have at least one extracted materials line (same rules as the Contract Extracted tab)."""
    stmt = (
        select(Contract.id, Contract.title, Vendor.name)
        .select_from(Contract)
        .join(Vendor, Contract.vendor_id == Vendor.id)
        .join(ContractExtractedIngredient, ContractExtractedIngredient.contract_id == Contract.id)
        .where(_contract_extracted_materials_lines_scope())
        .group_by(Contract.id, Contract.title, Vendor.name)
        .order_by(Contract.title)
    )
    result = await db.execute(stmt)
    return [
        ContractWithExtractedMaterialsItem(id=cid, title=title, vendor_name=vname)
        for cid, title, vname in result.all()
    ]


@router.get("/contract-extracted", response_model=PaginatedResponse[ContractExtractedListItem])
async def list_contract_extracted_ingredients(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=500),
    status: Optional[str] = None,
    contract_id: Optional[UUID] = Query(
        None,
        description="If set, only rows extracted from this contract (combine with status for both filters).",
    ),
    search: Optional[str] = None,
    sort_by: Optional[str] = "extracted_at",
    sort_order: Optional[str] = "desc",
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(ContractExtractedIngredient, Contract, Vendor, User.name, Ingredient.category)
        .join(Contract, ContractExtractedIngredient.contract_id == Contract.id)
        .join(Vendor, Contract.vendor_id == Vendor.id)
        .outerjoin(User, ContractExtractedIngredient.reviewed_by == User.id)
        .outerjoin(Ingredient, ContractExtractedIngredient.matched_ingredient_id == Ingredient.id)
        .where(_contract_extracted_materials_lines_scope())
    )
    if contract_id:
        stmt = stmt.where(ContractExtractedIngredient.contract_id == contract_id)
    if status:
        stmt = stmt.where(ContractExtractedIngredient.status == status)
    if search:
        term = f"%{search}%"
        stmt = stmt.where(
            or_(
                ContractExtractedIngredient.extracted_name.ilike(term),
                Vendor.name.ilike(term),
                Contract.title.ilike(term),
            )
        )
    count_stmt = select(func.count()).select_from(stmt.subquery())
    total = int((await db.execute(count_stmt)).scalar() or 0)

    sort_map = {
        "extracted_at": ContractExtractedIngredient.extracted_at,
        "confidence": ContractExtractedIngredient.confidence,
        "match_score": ContractExtractedIngredient.match_score,
        "extracted_name": ContractExtractedIngredient.extracted_name,
    }
    col = sort_map.get(sort_by or "extracted_at", ContractExtractedIngredient.extracted_at)
    stmt = stmt.order_by(col.desc() if sort_order == "desc" else col.asc())
    offset = (page - 1) * page_size
    stmt = stmt.offset(offset).limit(page_size)
    result = await db.execute(stmt)
    items: List[ContractExtractedListItem] = []
    for cei, contract, vendor, reviewer_name, matched_category in result.all():
        items.append(
            ContractExtractedListItem(
                id=cei.id,
                contract_id=cei.contract_id,
                contract_title=cei.contract_title or contract.title,
                vendor_id=vendor.id,
                vendor_name=vendor.name,
                extracted_name=cei.extracted_name,
                line_category=cei.line_category,
                extracted_code=cei.extracted_code,
                extracted_price=float(cei.extracted_price) if cei.extracted_price is not None else None,
                extracted_unit=cei.extracted_unit,
                minimum_order_quantity=float(cei.minimum_order_quantity),
                minimum_order_quantity_unit=cei.minimum_order_quantity_unit,
                confidence=cei.confidence,
                matched_ingredient_id=cei.matched_ingredient_id,
                matched_ingredient_name=cei.matched_ingredient_name,
                matched_ingredient_category=str(matched_category).strip() if matched_category else None,
                match_score=cei.match_score,
                match_tier=_match_tier(cei.match_score, cei.matched_ingredient_id),
                status=cei.status,
                extracted_at=cei.extracted_at,
                reviewed_by=cei.reviewed_by,
                reviewed_by_name=reviewer_name,
                reviewed_at=cei.reviewed_at,
                review_notes=cei.review_notes,
            )
        )
    total_pages = (total + page_size - 1) // page_size if page_size else 0
    return PaginatedResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )


@router.get("/unmapped", response_model=List[UnmappedIngredientResponse])
async def list_unmapped_ingredients(db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(UnmappedIngredient).order_by(UnmappedIngredient.name))
    return [UnmappedIngredientResponse.model_validate(u) for u in result.scalars().all()]


@router.post("/unmapped/{unmapped_id}/map", response_model=MessageResponse)
async def map_unmapped_ingredient(
    unmapped_id: UUID,
    body: MapUnmappedRequest,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(UnmappedIngredient).where(UnmappedIngredient.id == unmapped_id))
    unmapped = result.scalar_one_or_none()
    if not unmapped:
        raise NotFoundException("Unmapped Ingredient", str(unmapped_id))

    i_result = await db.execute(select(Ingredient).where(Ingredient.id == body.ingredient_id))
    ingredient = i_result.scalar_one_or_none()
    if not ingredient:
        raise NotFoundException("Ingredient", str(body.ingredient_id))

    unmapped.ingredient_id = body.ingredient_id
    await db.flush()
    return MessageResponse(message=f"Unmapped ingredient '{unmapped.name}' mapped to '{ingredient.name}'")


@router.post("/unmapped/{unmapped_id}/assign-vendor", response_model=MessageResponse)
async def assign_vendor_to_unmapped(
    unmapped_id: UUID,
    body: AssignUnmappedVendorRequest,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(UnmappedIngredient).where(UnmappedIngredient.id == unmapped_id))
    unmapped = result.scalar_one_or_none()
    if not unmapped:
        raise NotFoundException("Unmapped Ingredient", str(unmapped_id))

    target_ingredient_id: Optional[UUID] = body.ingredient_id or unmapped.ingredient_id
    ingredient: Ingredient | None = None

    if target_ingredient_id:
        i_result = await db.execute(select(Ingredient).where(Ingredient.id == target_ingredient_id))
        ingredient = i_result.scalar_one_or_none()
        if not ingredient:
            raise NotFoundException("Ingredient", str(target_ingredient_id))
    else:
        # No master row yet: create one from the unmapped row (matches “pick vendor” UX on the list screen).
        base_code = (unmapped.code or "").strip() or f"UMAP-{str(unmapped.id).replace('-', '')[:10].upper()}"
        code = base_code
        if await db.scalar(select(func.count()).select_from(Ingredient).where(Ingredient.code == code)):
            code = f"UMAP-{str(unmapped.id).replace('-', '').upper()}"
        if len(code) > 50:
            code = code[:50]
        ingredient = Ingredient(
            code=code,
            name=unmapped.name,
            category=unmapped.category or "Uncategorized",
            unit=unmapped.unit or "kg",
            current_price=float(unmapped.current_price) if unmapped.current_price is not None else None,
            primary_vendor=None,
            origin=None,
            status="Available",
        )
        db.add(ingredient)
        await db.flush()
        target_ingredient_id = ingredient.id

    v_result = await db.execute(select(Vendor).where(Vendor.id == body.vendor_id))
    vendor = v_result.scalar_one_or_none()
    if not vendor:
        raise NotFoundException("Vendor", str(body.vendor_id))

    contract_ref = None
    price_key = period_key_from_date(datetime.now(timezone.utc).date())
    if body.contract_id:
        c_row = await db.execute(select(Contract).where(Contract.id == body.contract_id))
        c = c_row.scalar_one_or_none()
        if c:
            contract_ref = c.title
            if getattr(c, "start_date", None):
                price_key = period_key_from_date(c.start_date)

    price = float(unmapped.current_price or 0)
    unit = unmapped.unit or ingredient.unit
    price_json = {price_key: price}

    existing = await db.execute(
        select(IngredientVendorSource).where(
            IngredientVendorSource.ingredient_id == target_ingredient_id,
            IngredientVendorSource.vendor_id == body.vendor_id,
            IngredientVendorSource.contract_id == body.contract_id,
        )
    )
    if existing.scalar_one_or_none():
        await db.delete(unmapped)
        await db.flush()
        return MessageResponse(message="Vendor already linked; unmapped row cleared")

    primaries = await db.execute(
        select(IngredientVendorSource).where(
            IngredientVendorSource.ingredient_id == target_ingredient_id,
            IngredientVendorSource.is_primary.is_(True),
        )
    )
    for p in primaries.scalars().all():
        p.is_primary = False

    src = IngredientVendorSource(
        ingredient_id=target_ingredient_id,
        vendor_id=body.vendor_id,
        vendor_name=vendor.name,
        contract_id=body.contract_id,
        contract_ref=contract_ref,
        price=price_json,
        unit=unit,
        is_primary=True,
        lead_time_days=0,
        moq=0,
        status="Active",
    )
    db.add(src)
    ingredient.primary_vendor = vendor.name
    if price > 0:
        ingredient.current_price = price
    await append_price_history(
        db,
        ingredient_id=target_ingredient_id,
        price=price,
        unit=unit,
        vendor_id=body.vendor_id,
        contract_id=body.contract_id,
        source="unmapped_assign",
    )
    await db.delete(unmapped)
    await db.flush()
    return MessageResponse(message="Vendor assigned and unmapped row removed")


@router.get("/vendor-sources/all", response_model=List[VendorSourceResponse])
async def list_all_vendor_sources(db: AsyncSession = Depends(get_db)):
    r = await db.execute(
        select(IngredientVendorSource, Vendor.name, Contract.title)
        .join(Vendor, IngredientVendorSource.vendor_id == Vendor.id)
        .outerjoin(Contract, IngredientVendorSource.contract_id == Contract.id)
        .where(_ingredient_vendor_source_contract_selectable())
        .order_by(IngredientVendorSource.ingredient_id)
    )
    return [
        VendorSourceResponse(
            id=s.id,
            ingredient_id=s.ingredient_id,
            vendor_id=s.vendor_id,
            vendor_name=vn,
            contract_id=s.contract_id,
            contract_ref=(s.contract_ref or ctitle) if (s.contract_ref or ctitle) else None,
            price=price_json_to_latest_float(s.price) or 0.0,
            unit=s.unit,
            is_primary=s.is_primary,
            lead_time_days=s.lead_time_days,
            moq=float(s.moq),
            moq_unit=s.moq_unit,
            status=s.status,
            last_negotiated=s.last_negotiated,
            created_at=s.created_at,
        )
        for s, vn, ctitle in r.all()
    ]


@router.get("/vendor-sources/linkable-contracts", response_model=List[LinkableContractForVendorSource])
async def list_linkable_contracts_for_vendor_source(
    vendor_id: UUID = Query(..., description="Vendor for the ingredient vendor source row"),
    ingredient_name: str = Query(..., min_length=1, max_length=255, description="Master ingredient name; must equal extracted_name on a line"),
    db: AsyncSession = Depends(get_db),
):
    """
    Contracts whose extracted materials lines include an exact `extracted_name` match to `ingredient_name`
    and whose `contracts.vendor_id` equals the request vendor.
    """
    name = ingredient_name.strip()
    if not name:
        raise BadRequestException("ingredient_name is required")
    scope = _contract_extracted_materials_lines_scope()
    stmt = (
        select(Contract.id, Contract.title)
        .join(ContractExtractedIngredient, ContractExtractedIngredient.contract_id == Contract.id)
        .where(
            scope,
            Contract.vendor_id == vendor_id,
            ContractExtractedIngredient.extracted_name == name,
        )
        .distinct()
        .order_by(Contract.title.asc())
    )
    r = await db.execute(stmt)
    return [LinkableContractForVendorSource(id=row[0], title=row[1]) for row in r.all()]


# ─── Master list ─────────────────────────────────────────────────


@router.get("", response_model=PaginatedResponse[IngredientListItem])
async def list_ingredients(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=500),
    status: Optional[str] = None,
    category: Optional[str] = None,
    vendor: Optional[str] = None,
    vendor_id: Optional[UUID] = None,
    search: Optional[str] = None,
    sort_by: Optional[str] = "name",
    sort_order: Optional[str] = "asc",
    db: AsyncSession = Depends(get_db),
):
    stats_subq = (
        select(
            IngredientVendorSource.ingredient_id.label("iid"),
            func.count(IngredientVendorSource.id).label("vendor_count"),
            func.coalesce(
                func.sum(case((IngredientVendorSource.status == "Active", 1), else_=0)),
                0,
            ).label("active_vendor_count"),
        ).group_by(IngredientVendorSource.ingredient_id)
    ).subquery()

    filters = []
    if status:
        filters.append(Ingredient.status == status)
    if category:
        filters.append(Ingredient.category == category)
    if search:
        term = f"%{search}%"
        filters.append(or_(Ingredient.name.ilike(term), Ingredient.code.ilike(term)))
    if vendor_id:
        filters.append(
            exists().where(
                IngredientVendorSource.ingredient_id == Ingredient.id,
                IngredientVendorSource.vendor_id == vendor_id,
            )
        )
    elif vendor:
        term = f"%{vendor}%"
        filters.append(
            or_(
                Ingredient.primary_vendor.ilike(term),
                exists(
                    select(1)
                    .select_from(IngredientVendorSource)
                    .join(Vendor, IngredientVendorSource.vendor_id == Vendor.id)
                    .where(
                        IngredientVendorSource.ingredient_id == Ingredient.id,
                        Vendor.name.ilike(term),
                    )
                ),
            )
        )

    count_stmt = select(func.count(Ingredient.id))
    for f in filters:
        count_stmt = count_stmt.where(f)
    total = int((await db.execute(count_stmt)).scalar() or 0)

    stmt = select(
        Ingredient,
        func.coalesce(stats_subq.c.vendor_count, 0).label("vc"),
        func.coalesce(stats_subq.c.active_vendor_count, 0).label("avc"),
    ).outerjoin(stats_subq, Ingredient.id == stats_subq.c.iid)
    for f in filters:
        stmt = stmt.where(f)

    order_map = {
        "name": Ingredient.name,
        "code": Ingredient.code,
        "category": Ingredient.category,
        "status": Ingredient.status,
        "last_updated": Ingredient.last_updated,
        # With JSON-by-month vendor pricing, we sort by the master ingredient's current_price for stability.
        "display_price": Ingredient.current_price,
        "vendor_count": func.coalesce(stats_subq.c.vendor_count, 0),
    }
    ob = order_map.get(sort_by or "name", Ingredient.name)
    stmt = stmt.order_by(ob.desc() if sort_order == "desc" else ob.asc())

    offset = (page - 1) * page_size
    stmt = stmt.offset(offset).limit(page_size)
    rows = (await db.execute(stmt)).all()

    ids = [row[0].id for row in rows]
    stats_by_id = await load_stats_for_ingredients(db, ids)
    primary_map = await load_primary_vendor_for_ingredients(db, ids)

    list_items: List[IngredientListItem] = []
    for row in rows:
        ing = row[0]
        st = stats_by_id[ing.id]
        list_items.append(await _build_list_item(db, ing, st, primary_map))

    total_pages = (total + page_size - 1) // page_size if page_size else 0
    return PaginatedResponse(
        items=list_items,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )


# ─── Per-ingredient routes ─────────────────────────────────────────


@router.get("/{ingredient_id}/vendors", response_model=List[IngredientVendorPriceResponse])
async def list_ingredient_vendors(ingredient_id: UUID, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Ingredient).where(Ingredient.id == ingredient_id))
    if not result.scalar_one_or_none():
        raise NotFoundException("Ingredient", str(ingredient_id))

    r = await db.execute(
        select(IngredientVendorSource, Vendor.name)
        .join(Vendor, IngredientVendorSource.vendor_id == Vendor.id)
        .outerjoin(Contract, IngredientVendorSource.contract_id == Contract.id)
        .where(IngredientVendorSource.ingredient_id == ingredient_id)
        .where(_ingredient_vendor_source_contract_selectable())
        .order_by(IngredientVendorSource.is_primary.desc(), IngredientVendorSource.created_at.desc())
    )
    return [
        IngredientVendorPriceResponse(
            vendor_id=src.vendor_id,
            vendor_name=vn or "",
            price=price_json_to_latest_float(src.price) or 0.0,
            is_primary=src.is_primary,
        )
        for src, vn in r.all()
    ]


@router.get("/{ingredient_id}/product-usages", response_model=List[IngredientProductUsageResponse])
async def list_ingredient_product_usages(ingredient_id: UUID, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Ingredient).where(Ingredient.id == ingredient_id))
    if not result.scalar_one_or_none():
        raise NotFoundException("Ingredient", str(ingredient_id))

    r = await db.execute(
        select(BOMItem, Product, Vendor.name)
        .join(Product, BOMItem.product_id == Product.id)
        .outerjoin(Vendor, BOMItem.vendor_id == Vendor.id)
        .where(BOMItem.ingredient_id == ingredient_id)
        .order_by(Product.name, BOMItem.created_at)
    )
    out: List[IngredientProductUsageResponse] = []
    for bom, prod, vname in r.all():
        out.append(
            IngredientProductUsageResponse(
                product_id=bom.product_id,
                product_name=prod.name,
                vendor_id=bom.vendor_id,
                vendor_name=vname or bom.vendor_name,
                quantity=float(bom.quantity),
                unit=bom.unit,
                cost=bom_cost_to_float(bom.cost) if bom.cost is not None else None,
                percentage=float(bom.percentage) if bom.percentage is not None else None,
            )
        )
    return out


@router.get("/{ingredient_id}/detail", response_model=IngredientDetailResponse)
async def get_ingredient_detail(ingredient_id: UUID, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Ingredient).where(Ingredient.id == ingredient_id))
    ing = result.scalar_one_or_none()
    if not ing:
        raise NotFoundException("Ingredient", str(ingredient_id))

    stats = (await load_stats_for_ingredients(db, [ingredient_id])).get(
        ingredient_id,
        {"vendor_count": 0, "active_vendor_count": 0, "lowest_active": None, "highest_active": None},
    )
    avc = stats["active_vendor_count"]
    low_a, high_a = stats.get("lowest_active"), stats.get("highest_active")
    vs_count = await db.execute(
        select(func.count()).select_from(IngredientVendorSource).where(IngredientVendorSource.ingredient_id == ingredient_id)
    )
    bom_count = await count_bom_usages(db, ingredient_id)
    hist_cur, hist_prev, hist_pct = await sync_ingredient_prices_from_history(db, ingredient_id)
    cur_p = hist_cur
    prev_p = hist_prev
    if cur_p is None and ing.current_price is not None:
        cur_p = float(ing.current_price)
    if prev_p is None and ing.previous_price is not None:
        prev_p = float(ing.previous_price)
    pct = hist_pct
    if pct is None and ing.price_change is not None:
        pct = float(ing.price_change)

    return IngredientDetailResponse(
        ingredient=_ingredient_response(ing),
        tab_counts=IngredientTabCounts(vendor_sources=int(vs_count.scalar() or 0), product_usages=bom_count),
        sourcing=IngredientSourcingSummary(
            active_vendor_count=avc,
            lowest_price=low_a,
            highest_price=high_a,
            price_spread_pct=spread_pct(low_a, high_a),
            sourcing_risk=derive_sourcing_risk(avc),
        ),
        price_trend=IngredientPriceTrend(current_price=cur_p, previous_price=prev_p, change_pct=pct),
        derived_status=derive_ingredient_status(avc),
    )


@router.get("/{ingredient_id}", response_model=IngredientResponse)
async def get_ingredient(ingredient_id: UUID, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Ingredient).where(Ingredient.id == ingredient_id))
    ingredient = result.scalar_one_or_none()
    if not ingredient:
        raise NotFoundException("Ingredient", str(ingredient_id))
    return _ingredient_response(ingredient)


@router.post("", response_model=IngredientResponse, status_code=201)
async def create_ingredient(
    body: IngredientCreate,
    db: AsyncSession = Depends(get_db),
):
    existing = await db.execute(select(Ingredient).where(Ingredient.code == body.code))
    if existing.scalar_one_or_none():
        raise ConflictException(f"Ingredient with code '{body.code}' already exists")

    payload = body.model_dump(exclude={"vendor_id", "contract_id"})
    ingredient = Ingredient(**payload, created_by=None)
    db.add(ingredient)
    await db.flush()
    await db.refresh(ingredient)

    if body.vendor_id:
        v_result = await db.execute(select(Vendor).where(Vendor.id == body.vendor_id))
        vendor = v_result.scalar_one_or_none()
        if not vendor:
            raise NotFoundException("Vendor", str(body.vendor_id))
        contract_ref = None
        price_key = period_key_from_date(datetime.now(timezone.utc).date())
        if body.contract_id:
            c_result = await db.execute(select(Contract).where(Contract.id == body.contract_id))
            c = c_result.scalar_one_or_none()
            if c:
                contract_ref = c.title
                if getattr(c, "start_date", None):
                    price_key = period_key_from_date(c.start_date)
        price = float(body.current_price or 0)
        price_json = {price_key: price}
        src = IngredientVendorSource(
            ingredient_id=ingredient.id,
            vendor_id=body.vendor_id,
            vendor_name=vendor.name,
            contract_id=body.contract_id,
            contract_ref=contract_ref,
            price=price_json,
            unit=body.unit,
            is_primary=True,
            lead_time_days=0,
            moq=0,
            status="Active",
        )
        db.add(src)
        ingredient.primary_vendor = vendor.name
        await db.flush()
        if price > 0:
            await append_price_history(
                db,
                ingredient_id=ingredient.id,
                price=price,
                unit=body.unit,
                vendor_id=body.vendor_id,
                contract_id=body.contract_id,
                source="create_ingredient",
            )
    else:
        # No vendor yet: surface on Unmapped tab so users can assign a supplier from there.
        db.add(
            UnmappedIngredient(
                name=ingredient.name,
                code=ingredient.code,
                category=ingredient.category,
                unit=ingredient.unit,
                current_price=ingredient.current_price,
                ingredient_id=ingredient.id,
            )
        )
        await db.flush()
    await db.refresh(ingredient)
    return _ingredient_response(ingredient)


@router.patch("/{ingredient_id}", response_model=IngredientResponse)
async def update_ingredient(
    ingredient_id: UUID,
    body: IngredientUpdate,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Ingredient).where(Ingredient.id == ingredient_id))
    ingredient = result.scalar_one_or_none()
    if not ingredient:
        raise NotFoundException("Ingredient", str(ingredient_id))

    ud = body.model_dump(exclude_unset=True)
    vendor_id = ud.pop("vendor_id", None)
    contract_id = ud.pop("contract_id", None)
    update_data = ud

    if "current_price" in update_data and update_data["current_price"] is not None:
        ingredient.previous_price = ingredient.current_price
        if ingredient.previous_price and float(ingredient.previous_price) > 0:
            ingredient.price_change = clamp_ingredient_price_change_pct(
                (
                    (update_data["current_price"] - float(ingredient.previous_price))
                    / float(ingredient.previous_price)
                )
                * 100
            )
        await append_price_history(
            db,
            ingredient_id=ingredient_id,
            price=float(update_data["current_price"]),
            unit=update_data.get("unit", ingredient.unit),
            vendor_id=vendor_id,
            contract_id=contract_id,
            source="update_ingredient",
        )

    for field, value in update_data.items():
        setattr(ingredient, field, value)

    if vendor_id is not None:
        v_result = await db.execute(select(Vendor).where(Vendor.id == vendor_id))
        vendor = v_result.scalar_one_or_none()
        if not vendor:
            raise NotFoundException("Vendor", str(vendor_id))
        contract_ref = None
        price_key = period_key_from_date(datetime.now(timezone.utc).date())
        if contract_id:
            c_result = await db.execute(select(Contract).where(Contract.id == contract_id))
            c = c_result.scalar_one_or_none()
            if c:
                contract_ref = c.title
                if getattr(c, "start_date", None):
                    price_key = period_key_from_date(c.start_date)
        price = float(ingredient.current_price or 0)
        price_json = {price_key: price}
        ivs_q = await db.execute(
            select(IngredientVendorSource).where(
                IngredientVendorSource.ingredient_id == ingredient_id,
                IngredientVendorSource.vendor_id == vendor_id,
                IngredientVendorSource.contract_id == contract_id,
            )
        )
        src = ivs_q.scalar_one_or_none()
        if not src:
            prim = await db.execute(
                select(IngredientVendorSource).where(
                    IngredientVendorSource.ingredient_id == ingredient_id,
                    IngredientVendorSource.is_primary.is_(True),
                )
            )
            for p in prim.scalars().all():
                p.is_primary = False
            src = IngredientVendorSource(
                ingredient_id=ingredient_id,
                vendor_id=vendor_id,
                vendor_name=vendor.name,
                contract_id=contract_id,
                contract_ref=contract_ref,
                price=price_json,
                unit=ingredient.unit,
                is_primary=True,
                lead_time_days=0,
                moq=0,
                status="Active",
            )
            db.add(src)
        else:
            prim = await db.execute(
                select(IngredientVendorSource).where(
                    IngredientVendorSource.ingredient_id == ingredient_id,
                    IngredientVendorSource.is_primary.is_(True),
                    IngredientVendorSource.id != src.id,
                )
            )
            for p in prim.scalars().all():
                p.is_primary = False
            src.is_primary = True
            src.vendor_name = vendor.name
            src.price = price_json
            if contract_id:
                src.contract_id = contract_id
                src.contract_ref = contract_ref
        ingredient.primary_vendor = vendor.name
        await db.execute(delete(UnmappedIngredient).where(UnmappedIngredient.ingredient_id == ingredient_id))

    ingredient.last_updated = datetime.now(timezone.utc)
    await db.flush()
    await db.refresh(ingredient)
    return _ingredient_response(ingredient)


@router.delete("/{ingredient_id}", response_model=MessageResponse)
async def delete_ingredient(
    ingredient_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Ingredient).where(Ingredient.id == ingredient_id))
    ingredient = result.scalar_one_or_none()
    if not ingredient:
        raise NotFoundException("Ingredient", str(ingredient_id))

    await db.delete(ingredient)
    return MessageResponse(message=f"Ingredient '{ingredient.name}' deleted successfully")


# ─── Vendor Sources ───────────────────────────────────────────────


@router.get("/{ingredient_id}/vendor-sources", response_model=List[VendorSourceResponse])
async def list_vendor_sources(ingredient_id: UUID, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Ingredient).where(Ingredient.id == ingredient_id))
    if not result.scalar_one_or_none():
        raise NotFoundException("Ingredient", str(ingredient_id))
    return await _enriched_vendor_sources(db, ingredient_id)


@router.post("/{ingredient_id}/vendor-sources", response_model=VendorSourceResponse, status_code=201)
async def create_vendor_source(
    ingredient_id: UUID,
    body: VendorSourceCreate,
    db: AsyncSession = Depends(get_db),
):
    v_result = await db.execute(select(Vendor).where(Vendor.id == body.vendor_id))
    vendor = v_result.scalar_one_or_none()
    if not vendor:
        raise NotFoundException("Vendor", str(body.vendor_id))

    dup = await db.execute(
        select(IngredientVendorSource.id).where(
            IngredientVendorSource.ingredient_id == ingredient_id,
            IngredientVendorSource.vendor_id == body.vendor_id,
        )
    )
    if dup.scalar_one_or_none():
        raise ConflictException(
            "This vendor is already linked to this ingredient (active or inactive). "
            "Update that vendor source with Edit instead of adding another line."
        )

    contract_ref = None
    price_key = period_key_from_date(datetime.now(timezone.utc).date())
    if body.contract_id:
        c_result = await db.execute(select(Contract).where(Contract.id == body.contract_id))
        contract = c_result.scalar_one_or_none()
        if contract:
            contract_ref = contract.title
            if getattr(contract, "start_date", None):
                price_key = period_key_from_date(contract.start_date)

    if body.is_primary:
        existing_primaries = await db.execute(
            select(IngredientVendorSource).where(
                IngredientVendorSource.ingredient_id == ingredient_id,
                IngredientVendorSource.is_primary.is_(True),
            )
        )
        for ep in existing_primaries.scalars().all():
            ep.is_primary = False

    source = IngredientVendorSource(
        ingredient_id=ingredient_id,
        vendor_id=body.vendor_id,
        vendor_name=vendor.name,
        contract_id=body.contract_id,
        contract_ref=contract_ref,
        price={price_key: float(body.price)},
        unit=body.unit,
        is_primary=body.is_primary,
        lead_time_days=body.lead_time_days,
        moq=body.moq,
        moq_unit=body.moq_unit,
        status=body.status,
    )
    db.add(source)
    await db.flush()
    await db.execute(delete(UnmappedIngredient).where(UnmappedIngredient.ingredient_id == ingredient_id))
    await db.flush()
    await db.refresh(source)
    await _sync_ingredient_availability_from_vendor_sources(db, ingredient_id)
    await refresh_vendor_bom_spend(db, body.vendor_id)
    enriched = await _enriched_vendor_sources(db, ingredient_id)
    for e in enriched:
        if e.id == source.id:
            return e
    return VendorSourceResponse(
        id=source.id,
        ingredient_id=source.ingredient_id,
        vendor_id=source.vendor_id,
        vendor_name=source.vendor_name or "",
        contract_id=source.contract_id,
        contract_ref=source.contract_ref,
        price=price_json_to_latest_float(source.price) or 0.0,
        unit=source.unit,
        is_primary=source.is_primary,
        lead_time_days=source.lead_time_days,
        moq=float(source.moq),
        moq_unit=source.moq_unit,
        status=source.status,
        last_negotiated=source.last_negotiated,
        created_at=source.created_at,
        is_best_price=False,
        pct_vs_best=None,
        range_min=None,
        range_max=None,
    )


@router.patch("/{ingredient_id}/vendor-sources/{source_id}", response_model=VendorSourceResponse)
async def update_vendor_source(
    ingredient_id: UUID,
    source_id: UUID,
    body: VendorSourceUpdate,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(IngredientVendorSource).where(
            IngredientVendorSource.id == source_id,
            IngredientVendorSource.ingredient_id == ingredient_id,
        )
    )
    source = result.scalar_one_or_none()
    if not source:
        raise NotFoundException("Vendor Source", str(source_id))

    patch = body.model_dump(exclude_unset=True)
    price_touched = "price" in patch
    primary_touched = "is_primary" in patch
    price_touched_from_contract_link = False

    if body.is_primary:
        existing_primaries = await db.execute(
            select(IngredientVendorSource).where(
                IngredientVendorSource.ingredient_id == ingredient_id,
                IngredientVendorSource.is_primary.is_(True),
                IngredientVendorSource.id != source_id,
            )
        )
        for ep in existing_primaries.scalars().all():
            ep.is_primary = False

    if "contract_id" in patch:
        new_cid = patch.pop("contract_id")
        if new_cid is None:
            source.contract_id = None
            source.contract_ref = None
        else:
            ing_row = await db.get(Ingredient, ingredient_id)
            if not ing_row:
                raise NotFoundException("Ingredient", str(ingredient_id))
            iname = (ing_row.name or "").strip()
            if not iname:
                raise BadRequestException("Ingredient has no name; cannot validate contract link")
            scope = _contract_extracted_materials_lines_scope()
            link_ok = await db.execute(
                select(Contract.id)
                .join(ContractExtractedIngredient, ContractExtractedIngredient.contract_id == Contract.id)
                .where(
                    scope,
                    Contract.vendor_id == source.vendor_id,
                    ContractExtractedIngredient.extracted_name == iname,
                    Contract.id == new_cid,
                )
                .limit(1)
            )
            if link_ok.scalar_one_or_none() is None:
                raise BadRequestException(
                    "That contract cannot be linked: no matching materials extracted line for this ingredient name and vendor."
                )
            dup = await db.execute(
                select(IngredientVendorSource.id).where(
                    IngredientVendorSource.ingredient_id == ingredient_id,
                    IngredientVendorSource.vendor_id == source.vendor_id,
                    IngredientVendorSource.contract_id == new_cid,
                    IngredientVendorSource.id != source_id,
                ).limit(1)
            )
            if dup.scalar_one_or_none() is not None:
                raise ConflictException(
                    "Another vendor source already uses this contract for this vendor and ingredient."
                )
            c = await db.get(Contract, new_cid)
            if not c:
                raise NotFoundException("Contract", str(new_cid))
            if c.vendor_id != source.vendor_id:
                raise BadRequestException("Contract does not belong to this vendor source's vendor")
            source.contract_id = new_cid
            source.contract_ref = c.title
            source.lead_time_days = lead_time_days_from_contract(c)
            source.last_negotiated = c.uploaded_at
            price_key_from_contract = (
                period_key_from_date(c.start_date)
                if getattr(c, "start_date", None)
                else period_key_from_date(datetime.now(timezone.utc).date())
            )
            ext_r = await db.execute(
                select(ContractExtractedIngredient)
                .join(Contract, ContractExtractedIngredient.contract_id == Contract.id)
                .where(
                    scope,
                    ContractExtractedIngredient.contract_id == new_cid,
                    ContractExtractedIngredient.extracted_name == iname,
                )
                .order_by(ContractExtractedIngredient.extracted_at.desc())
                .limit(1)
            )
            ex = ext_r.scalar_one_or_none()
            if ex:
                if ex.extracted_price is not None:
                    source.price = {price_key_from_contract: float(ex.extracted_price)}
                    price_touched_from_contract_link = True
                u = (ex.extracted_unit or "").strip()
                if u:
                    source.unit = u[:20]
                moq, moq_u = moq_fields_from_extracted(ex)
                source.moq = float(moq)
                source.moq_unit = moq_u

    price_touched = price_touched or price_touched_from_contract_link

    if "price" in patch and patch["price"] is not None:
        price_key_for_patch = period_key_from_date(datetime.now(timezone.utc).date())
        if source.contract_id is not None:
            c2 = await db.get(Contract, source.contract_id)
            if c2 and getattr(c2, "start_date", None):
                price_key_for_patch = period_key_from_date(c2.start_date)
        patch["price"] = {price_key_for_patch: float(patch["price"])}

    for field, value in patch.items():
        setattr(source, field, value)

    v_row = await db.execute(select(Vendor.name).where(Vendor.id == source.vendor_id))
    vname = v_row.scalar_one_or_none()
    if vname:
        source.vendor_name = vname

    await db.flush()
    await _sync_master_price_from_primary_vendor_source(
        db,
        ingredient_id,
        source,
        price_touched=price_touched,
        primary_touched=primary_touched,
    )
    await _sync_ingredient_availability_from_vendor_sources(db, ingredient_id)
    await refresh_vendor_bom_spend(db, source.vendor_id)
    enriched = await _enriched_vendor_sources(db, ingredient_id)
    for e in enriched:
        if e.id == source_id:
            return e
    latest_price = price_json_to_latest_float(source.price) or 0.0
    return VendorSourceResponse(
        id=source.id,
        ingredient_id=source.ingredient_id,
        vendor_id=source.vendor_id,
        vendor_name=source.vendor_name or "",
        contract_id=source.contract_id,
        contract_ref=source.contract_ref,
        price=latest_price,
        unit=source.unit,
        is_primary=source.is_primary,
        lead_time_days=source.lead_time_days,
        moq=float(source.moq),
        moq_unit=source.moq_unit,
        status=source.status,
        last_negotiated=source.last_negotiated,
        created_at=source.created_at,
        is_best_price=False,
        pct_vs_best=None,
        range_min=None,
        range_max=None,
    )


@router.delete("/{ingredient_id}/vendor-sources/{source_id}", response_model=MessageResponse)
async def delete_vendor_source(
    ingredient_id: UUID,
    source_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(IngredientVendorSource).where(
            IngredientVendorSource.id == source_id,
            IngredientVendorSource.ingredient_id == ingredient_id,
        )
    )
    source = result.scalar_one_or_none()
    if not source:
        raise NotFoundException("Vendor Source", str(source_id))

    vendor_id = source.vendor_id
    await db.delete(source)
    await db.flush()
    await _sync_ingredient_availability_from_vendor_sources(db, ingredient_id)
    await refresh_vendor_bom_spend(db, vendor_id)
    return MessageResponse(message="Vendor source removed")


# ─── Price History ────────────────────────────────────────────────


@router.get("/{ingredient_id}/price-history", response_model=List[PriceHistoryResponse])
async def list_price_history(ingredient_id: UUID, db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(IngredientPriceHistory)
        .where(IngredientPriceHistory.ingredient_id == ingredient_id)
        .order_by(IngredientPriceHistory.effective_date.desc())
    )
    return [PriceHistoryResponse.model_validate(p) for p in result.scalars().all()]


# ─── Contract-extracted actions (mirror /contracts routes) ────────


@router.post("/contract-extracted/{extracted_id}/link", response_model=MessageResponse)
async def link_extracted_from_ingredients_router(
    extracted_id: UUID,
    body: LinkExtractedIngredientRequest,
    db: AsyncSession = Depends(get_db),
):
    return await link_extracted_to_master_ingredient(
        db,
        extracted_id=extracted_id,
        ingredient_id=body.ingredient_id,
    )


@router.post("/contract-extracted/{extracted_id}/create-new", response_model=MessageResponse)
async def create_new_from_extracted_ingredients_router(
    extracted_id: UUID,
    body: CreateIngredientFromExtractedRequest,
    db: AsyncSession = Depends(get_db),
):
    return await create_new_ingredient_from_extracted_row(
        db,
        extracted_id=extracted_id,
        category=body.category,
        code=body.code,
    )


@router.post("/contract-extracted/{extracted_id}/ignore", response_model=MessageResponse)
async def ignore_extracted_from_ingredients_router(
    extracted_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    return await ignore_contract_extracted_row(db, extracted_id=extracted_id)
