from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import delete, select
from typing import Optional, List, Any
from uuid import UUID
from datetime import datetime, timezone

from app.database import get_db
from app.models.vendor import Vendor
from app.models.product import Product, ProductVendor, BOMItem
from app.models.ingredient import Ingredient, IngredientVendorSource
from app.models.cost_model import CostModel
from app.schemas.product import (
    ProductCreate,
    ProductUpdate,
    ProductResponse,
    ProductVendorCreate,
    ProductVendorResponse,
    ProductVendorAggregatedResponse,
    ProductFullResponse,
    ProductFullProductBlock,
    ProductFullVendorBlock,
    ProductFullIngredientLine,
    BomCostModelRef,
    BOMItemCreate,
    BOMItemUpdate,
    BOMItemResponse,
)
from app.schemas.common import PaginatedResponse, MessageResponse
from app.core.exceptions import NotFoundException, BadRequestException
from app.core.pagination import PaginationParams, paginate
from app.services import product_bom as bom_svc
from app.services.vendor_bom_spend import (
    effective_vendor_ids_for_product,
    refresh_vendor_bom_spend_many,
    refresh_vendors_touched_by_product_bom,
)

router = APIRouter(prefix="/products", tags=["Products"])


def _unit_cost_to_latest_float(unit_cost: Any) -> Optional[float]:
    if unit_cost is None:
        return None
    if isinstance(unit_cost, dict):
        # IMPORTANT: choose the latest month/year entry (not max numeric value).
        # This matches the API validator behavior in ProductResponse.
        v = ProductResponse._unit_cost_from_json(unit_cost)
        try:
            return float(v) if v is not None else None
        except (TypeError, ValueError):
            return None
    try:
        return float(unit_cost)
    except (TypeError, ValueError):
        return None


def _wrap_unit_cost(unit_cost: float | None) -> dict[str, float] | None:
    if unit_cost is None:
        return None
    key = datetime.now(timezone.utc).date().strftime("%b-%Y")
    return {key: float(unit_cost)}


def _merge_unit_cost_current_period(existing: Any, unit_cost: float) -> dict[str, float]:
    """Set ``Mon-YYYY`` (UTC) to *unit_cost* while preserving other period keys on the product."""
    key = datetime.now(timezone.utc).date().strftime("%b-%Y")
    base: dict[str, float] = {}
    if isinstance(existing, dict):
        for k, v in existing.items():
            try:
                base[str(k)] = float(v)
            except (TypeError, ValueError):
                continue
    base[key] = round(float(unit_cost), 2)
    return base


def _unit_cost_period_dict(uc: Any) -> Optional[dict[str, float]]:
    """Expose month-year -> unit cost for product detail UI."""
    if uc is None or not isinstance(uc, dict):
        return None
    out: dict[str, float] = {}
    for k, v in uc.items():
        try:
            out[str(k)] = float(v)
        except (TypeError, ValueError):
            continue
    return out if out else None


# ─── Product CRUD ─────────────────────────────────────────────────

@router.get("", response_model=PaginatedResponse[ProductResponse])
async def list_products(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    status: Optional[str] = None,
    category: Optional[str] = None,
    vendor_id: Optional[UUID] = None,
    search: Optional[str] = None,
    sort_by: Optional[str] = "name",
    sort_order: Optional[str] = "asc",
    db: AsyncSession = Depends(get_db),
):
    """List products with filters and pagination."""
    query = select(Product)
    if status:
        query = query.where(Product.status == status)
    if category:
        query = query.where(Product.category == category)
    if vendor_id:
        query = query.where(Product.primary_vendor_id == vendor_id)
    if search:
        query = query.where(Product.name.ilike(f"%{search}%") | Product.sku.ilike(f"%{search}%"))

    result = await paginate(
        db, query, PaginationParams(page=page, page_size=page_size, sort_by=sort_by, sort_order=sort_order), Product
    )
    result["items"] = [ProductResponse.model_validate(p) for p in result["items"]]
    return result


@router.get("/{product_id}/full", response_model=ProductFullResponse)
async def get_product_full(product_id: UUID, db: AsyncSession = Depends(get_db)):
    """UI-ready product with BOM grouped by vendor and risk levels."""
    result = await db.execute(select(Product).where(Product.id == product_id))
    product = result.scalar_one_or_none()
    if not product:
        raise NotFoundException("Product", str(product_id))

    groups = await bom_svc.group_bom_by_vendor(db, product_id)
    vendor_ids = [g.vendor_id for g in groups if g.vendor_id is not None]
    risk_map = await bom_svc.fetch_latest_risk_levels(db, vendor_ids)

    vendors_out: List[ProductFullVendorBlock] = []
    for g in groups:
        risk = risk_map.get(g.vendor_id) if g.vendor_id else None
        vendors_out.append(
            ProductFullVendorBlock(
                vendor_id=g.vendor_id,
                vendor_name=g.vendor_name,
                risk_level=risk,
                total_cost=g.total_cost,
                total_cost_by_period=g.total_cost_by_period,
                ingredients=[ProductFullIngredientLine(**row) for row in g.ingredients],
            )
        )

    return ProductFullResponse(
        product=ProductFullProductBlock(
            id=product.id,
            sku=product.sku,
            name=product.name,
            category=product.category,
            status=product.status,
            unit_cost=_unit_cost_to_latest_float(product.unit_cost),
            unit_cost_by_period=_unit_cost_period_dict(product.unit_cost),
            target_cost=float(product.target_cost) if product.target_cost is not None else None,
            margin=float(product.margin) if product.margin is not None else None,
            mapping_type=product.mapping_type,
            ingredient_count=product.ingredient_count,
            last_updated=product.last_updated,
            primary_vendor_name=product.primary_vendor_name,
        ),
        vendors=vendors_out,
    )


@router.get("/{product_id}/bom-cost-models", response_model=List[BomCostModelRef])
async def get_bom_cost_models_for_period(
    product_id: UUID,
    period: str = Query(..., min_length=1, description='Month-year label, e.g. "Apr-2026"'),
    vendor_id: Optional[UUID] = Query(
        None,
        description="BOM vendor group; omit for Independent (vendor_id null on BOM lines).",
    ),
    db: AsyncSession = Depends(get_db),
):
    """Cost models whose contract appears on IVS for BOM ingredients in this vendor group, for the given period."""
    period_key = period.strip()
    if not period_key:
        raise BadRequestException("period is required")

    p_res = await db.execute(select(Product.id).where(Product.id == product_id))
    if p_res.scalar_one_or_none() is None:
        raise NotFoundException("Product", str(product_id))

    bom_q = select(BOMItem.ingredient_id).where(BOMItem.product_id == product_id)
    if vendor_id is not None:
        bom_q = bom_q.where(BOMItem.vendor_id == vendor_id)
    else:
        bom_q = bom_q.where(BOMItem.vendor_id.is_(None))

    bom_r = await db.execute(bom_q)
    ingredient_ids = list({row[0] for row in bom_r.all()})
    if not ingredient_ids:
        return []

    ivs_q = select(IngredientVendorSource.contract_id).where(
        IngredientVendorSource.ingredient_id.in_(ingredient_ids),
        IngredientVendorSource.contract_id.isnot(None),
        IngredientVendorSource.status == "Active",
    )
    if vendor_id is not None:
        ivs_q = ivs_q.where(IngredientVendorSource.vendor_id == vendor_id)

    ivs_r = await db.execute(ivs_q)
    contract_ids = {row[0] for row in ivs_r.all() if row[0]}
    if not contract_ids:
        return []

    cm_r = await db.execute(
        select(CostModel.id, CostModel.name)
        .where(
            CostModel.contract_id.in_(contract_ids),
            CostModel.period == period_key,
            CostModel.deleted_at.is_(None),
        )
        .order_by(CostModel.name)
    )
    rows = cm_r.all()
    return [BomCostModelRef(id=r[0], name=r[1]) for r in rows]


@router.get("/{product_id}", response_model=ProductResponse)
async def get_product(product_id: UUID, db: AsyncSession = Depends(get_db)):
    """Get product by ID."""
    result = await db.execute(select(Product).where(Product.id == product_id))
    product = result.scalar_one_or_none()
    if not product:
        raise NotFoundException("Product", str(product_id))
    return ProductResponse.model_validate(product)


@router.post("", response_model=ProductResponse, status_code=201)
async def create_product(
    body: ProductCreate,
    db: AsyncSession = Depends(get_db),
):
    """Create a new product; optional ingredients create BOM, vendors, and rolled-up cost."""
    vendor_name = None
    if body.primary_vendor_id:
        v_result = await db.execute(select(Vendor).where(Vendor.id == body.primary_vendor_id))
        vendor = v_result.scalar_one_or_none()
        if vendor:
            vendor_name = vendor.name

    payload = body.model_dump(exclude={"ingredients"})
    if payload.get("unit_cost") is not None:
        payload["unit_cost"] = _wrap_unit_cost(payload["unit_cost"])
    product = Product(
        **payload,
        primary_vendor_name=vendor_name,
        created_by=None,
    )
    db.add(product)
    await db.flush()
    await db.refresh(product)

    if body.ingredients:
        await bom_svc.create_bom_items(
            db,
            product_id=product.id,
            product_name=product.name,
            mapping_type=product.mapping_type,
            lines=body.ingredients,
        )
        await db.flush()
        await bom_svc.sync_product_vendors(db, product.id)
        await bom_svc.calculate_product_cost(db, product.id)
        await db.flush()
        await db.refresh(product)
    else:
        bom_svc.apply_product_margin(product)
        await db.flush()
        await db.refresh(product)

    await db.commit()
    if body.ingredients:
        await refresh_vendors_touched_by_product_bom(db, product.id)
        await db.commit()
    return ProductResponse.model_validate(product)


@router.patch("/{product_id}", response_model=ProductResponse)
async def update_product(
    product_id: UUID,
    body: ProductUpdate,
    db: AsyncSession = Depends(get_db),
):
    """Update a product."""
    result = await db.execute(select(Product).where(Product.id == product_id))
    product = result.scalar_one_or_none()
    if not product:
        raise NotFoundException("Product", str(product_id))

    old_primary = product.primary_vendor_id

    updates = body.model_dump(exclude_unset=True)
    for field, value in updates.items():
        if field == "unit_cost":
            if value is None:
                setattr(product, field, None)
            elif isinstance(value, dict):
                setattr(product, field, value)
            else:
                setattr(
                    product,
                    field,
                    _merge_unit_cost_current_period(product.unit_cost, float(value)),
                )
            continue
        setattr(product, field, value)

    if "unit_cost" in updates or "target_cost" in updates:
        bom_svc.apply_product_margin(product)

    if body.primary_vendor_id:
        v_result = await db.execute(select(Vendor).where(Vendor.id == body.primary_vendor_id))
        vendor = v_result.scalar_one_or_none()
        if vendor:
            product.primary_vendor_name = vendor.name

    product.last_updated = datetime.now(timezone.utc)
    await db.flush()
    await db.refresh(product)
    await db.commit()
    vids = await effective_vendor_ids_for_product(db, product_id)
    if old_primary:
        vids.add(old_primary)
    await refresh_vendor_bom_spend_many(db, vids)
    await db.commit()
    return ProductResponse.model_validate(product)


@router.delete("/{product_id}", response_model=MessageResponse)
async def delete_product(
    product_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """Delete a product and its BOM / product_vendor rows only (manual deletes).

    Does not delete cost_models, ingredients, or vendors.
    """
    # Step 1: Fetch product
    result = await db.execute(select(Product).where(Product.id == product_id))
    product = result.scalar_one_or_none()
    if not product:
        raise NotFoundException("Product", str(product_id))
    product_name = product.name

    vids_to_refresh = await effective_vendor_ids_for_product(db, product_id)

    # Step 2: Delete BOM items for this product
    await db.execute(delete(BOMItem).where(BOMItem.product_id == product_id))

    # Step 3: Delete ProductVendor rows for this product
    await db.execute(delete(ProductVendor).where(ProductVendor.product_id == product_id))

    # Step 4: Delete product row (cost_models / ingredients / vendors untouched by this code path)
    await db.execute(delete(Product).where(Product.id == product_id))

    # Step 5: Commit
    await db.commit()

    await refresh_vendor_bom_spend_many(db, vids_to_refresh)
    await db.commit()

    return MessageResponse(message=f"Product '{product_name}' deleted successfully")


# ─── Product Vendors ──────────────────────────────────────────────

@router.get("/{product_id}/vendors", response_model=List[ProductVendorAggregatedResponse])
async def list_product_vendors(product_id: UUID, db: AsyncSession = Depends(get_db)):
    """Vendors linked to the product with BOM aggregates and latest risk level."""
    p_result = await db.execute(select(Product).where(Product.id == product_id))
    if not p_result.scalar_one_or_none():
        raise NotFoundException("Product", str(product_id))

    pv_result = await db.execute(
        select(ProductVendor)
        .where(ProductVendor.product_id == product_id)
        .order_by(ProductVendor.is_primary.desc(), ProductVendor.vendor_name)
    )
    pvs = pv_result.scalars().all()
    bom_agg = await bom_svc.bom_aggregates_by_vendor(db, product_id)
    vids = [pv.vendor_id for pv in pvs]
    risk_map = await bom_svc.fetch_latest_risk_levels(db, vids)

    out: List[ProductVendorAggregatedResponse] = []
    for pv in pvs:
        agg = bom_agg.get(pv.vendor_id, {"ingredient_count": 0, "total_cost": 0.0})
        out.append(
            ProductVendorAggregatedResponse(
                vendor_id=pv.vendor_id,
                vendor_name=pv.vendor_name,
                is_primary=pv.is_primary,
                risk_level=risk_map.get(pv.vendor_id),
                ingredient_count=int(agg["ingredient_count"]),
                total_cost=round(float(agg["total_cost"]), 2),
            )
        )
    return out


@router.post("/{product_id}/vendors", response_model=ProductVendorResponse, status_code=201)
async def add_product_vendor(
    product_id: UUID,
    body: ProductVendorCreate,
    db: AsyncSession = Depends(get_db),
):
    """Add a vendor to a product."""
    v_result = await db.execute(select(Vendor).where(Vendor.id == body.vendor_id))
    vendor = v_result.scalar_one_or_none()
    if not vendor:
        raise NotFoundException("Vendor", str(body.vendor_id))

    pv = ProductVendor(
        product_id=product_id,
        vendor_id=body.vendor_id,
        vendor_name=vendor.name,
        is_primary=body.is_primary,
    )
    db.add(pv)
    await db.flush()
    await db.refresh(pv)
    await db.commit()
    return ProductVendorResponse.model_validate(pv)


@router.delete("/{product_id}/vendors/{pv_id}", response_model=MessageResponse)
async def remove_product_vendor(
    product_id: UUID,
    pv_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """Remove a vendor from a product."""
    result = await db.execute(select(ProductVendor).where(ProductVendor.id == pv_id))
    pv = result.scalar_one_or_none()
    if not pv:
        raise NotFoundException("Product Vendor", str(pv_id))

    await db.delete(pv)
    await db.commit()
    return MessageResponse(message="Vendor removed from product")


# ─── BOM Items ────────────────────────────────────────────────────

@router.get("/{product_id}/bom", response_model=List[BOMItemResponse])
async def list_bom_items(product_id: UUID, db: AsyncSession = Depends(get_db)):
    """List bill of materials for a product."""
    result = await db.execute(
        select(BOMItem).where(BOMItem.product_id == product_id).order_by(BOMItem.created_at)
    )
    return [BOMItemResponse.model_validate(b) for b in result.scalars().all()]


@router.post("/{product_id}/bom", response_model=BOMItemResponse, status_code=201)
async def add_bom_item(
    product_id: UUID,
    body: BOMItemCreate,
    db: AsyncSession = Depends(get_db),
):
    """Add an ingredient to a product's BOM."""
    p_result = await db.execute(select(Product).where(Product.id == product_id))
    product = p_result.scalar_one_or_none()
    if not product:
        raise NotFoundException("Product", str(product_id))

    eff_vendor_id = (
        body.vendor_id if product.mapping_type == bom_svc.MAPPING_VENDOR_MAPPED else None
    )
    if product.mapping_type == bom_svc.MAPPING_VENDOR_MAPPED and eff_vendor_id is None:
        raise BadRequestException("vendor_id is required for VENDOR_MAPPED products")

    i_result = await db.execute(select(Ingredient).where(Ingredient.id == body.ingredient_id))
    ingredient = i_result.scalar_one_or_none()
    if not ingredient:
        raise NotFoundException("Ingredient", str(body.ingredient_id))

    vendor_name = None
    if eff_vendor_id:
        v_result = await db.execute(select(Vendor).where(Vendor.id == eff_vendor_id))
        vendor = v_result.scalar_one_or_none()
        if not vendor:
            raise NotFoundException("Vendor", str(eff_vendor_id))
        vendor_name = vendor.name

    line_cost, period_key = await bom_svc.bom_line_stored_cost_and_period(
        db,
        ingredient=ingredient,
        vendor_id=eff_vendor_id,
        bom_quantity=float(body.quantity),
        bom_unit=str(body.unit or ""),
        mapping_type=product.mapping_type,
        override_line_total=float(body.cost) if body.cost is not None else None,
    )
    cost_json = bom_svc.line_cost_json_for_period(line_cost, period_key)

    now = datetime.now(timezone.utc)
    bom = BOMItem(
        product_id=product_id,
        product_name=product.name,
        ingredient_id=body.ingredient_id,
        ingredient_name=ingredient.name,
        vendor_id=eff_vendor_id,
        vendor_name=vendor_name,
        quantity=body.quantity,
        unit=body.unit,
        percentage=body.percentage,
        cost=cost_json,
        contract_ref=body.contract_ref,
        created_at=now,
        updated_at=now,
    )
    db.add(bom)

    await db.flush()
    await bom_svc.sync_product_vendors(db, product_id)
    await bom_svc.calculate_product_cost(db, product_id)
    await db.refresh(bom)
    await db.commit()
    await refresh_vendors_touched_by_product_bom(db, product_id)
    await db.commit()
    return BOMItemResponse.model_validate(bom)


@router.patch("/{product_id}/bom/{bom_id}", response_model=BOMItemResponse)
async def update_bom_item(
    product_id: UUID,
    bom_id: UUID,
    body: BOMItemUpdate,
    db: AsyncSession = Depends(get_db),
):
    """Update a BOM item."""
    result = await db.execute(select(BOMItem).where(BOMItem.id == bom_id, BOMItem.product_id == product_id))
    bom = result.scalar_one_or_none()
    if not bom:
        raise NotFoundException("BOM Item", str(bom_id))

    p_result = await db.execute(select(Product).where(Product.id == product_id))
    product = p_result.scalar_one_or_none()
    if not product:
        raise NotFoundException("Product", str(product_id))

    prior_vendors = await effective_vendor_ids_for_product(db, product_id)

    updates = body.model_dump(exclude_unset=True)
    if "vendor_id" in updates and product.mapping_type == bom_svc.MAPPING_INDEPENDENT:
        updates["vendor_id"] = None

    new_vendor_id = updates.get("vendor_id", bom.vendor_id)
    if product.mapping_type == bom_svc.MAPPING_VENDOR_MAPPED and new_vendor_id is None:
        raise BadRequestException("vendor_id is required for VENDOR_MAPPED products")

    had_cost_key = "cost" in updates
    cost_raw = updates.pop("cost", None)
    for field, value in updates.items():
        setattr(bom, field, value)
    bom.updated_at = datetime.now(timezone.utc)

    if bom.vendor_id:
        v_result = await db.execute(select(Vendor).where(Vendor.id == bom.vendor_id))
        v = v_result.scalar_one_or_none()
        bom.vendor_name = v.name if v else None
    else:
        bom.vendor_name = None

    ing_for_cost = await db.execute(select(Ingredient).where(Ingredient.id == bom.ingredient_id))
    ingredient_row = ing_for_cost.scalar_one_or_none()
    if not ingredient_row:
        raise NotFoundException("Ingredient", str(bom.ingredient_id))
    override_line = (
        round(float(cost_raw), 2) if had_cost_key and cost_raw is not None else None
    )
    line_total, period_key = await bom_svc.bom_line_stored_cost_and_period(
        db,
        ingredient=ingredient_row,
        vendor_id=bom.vendor_id,
        bom_quantity=float(bom.quantity),
        bom_unit=str(bom.unit or ""),
        mapping_type=product.mapping_type,
        override_line_total=override_line,
    )
    bom.cost = bom_svc.merge_bom_line_cost_json(bom.cost, period_key, line_total)

    await db.flush()
    await bom_svc.sync_product_vendors(db, product_id)
    await bom_svc.calculate_product_cost(db, product_id)
    await db.refresh(bom)
    await db.commit()
    await refresh_vendors_touched_by_product_bom(db, product_id, prior_vendor_ids=prior_vendors)
    await db.commit()
    return BOMItemResponse.model_validate(bom)


@router.delete("/{product_id}/bom/{bom_id}", response_model=MessageResponse)
async def delete_bom_item(
    product_id: UUID,
    bom_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """Remove an ingredient from BOM."""
    result = await db.execute(select(BOMItem).where(BOMItem.id == bom_id, BOMItem.product_id == product_id))
    bom = result.scalar_one_or_none()
    if not bom:
        raise NotFoundException("BOM Item", str(bom_id))

    p_result = await db.execute(select(Product).where(Product.id == product_id))
    product = p_result.scalar_one_or_none()
    if not product:
        raise NotFoundException("Product", str(product_id))

    prior_vendors = await effective_vendor_ids_for_product(db, product_id)

    await db.delete(bom)
    await db.flush()
    await bom_svc.sync_product_vendors(db, product_id)
    await bom_svc.calculate_product_cost(db, product_id)

    p_result = await db.execute(select(Product).where(Product.id == product_id))
    product = p_result.scalar_one_or_none()
    if product:
        product.last_updated = datetime.now(timezone.utc)

    await db.commit()
    await refresh_vendors_touched_by_product_bom(db, product_id, prior_vendor_ids=prior_vendors)
    await db.commit()
    return MessageResponse(message="BOM item deleted successfully")
