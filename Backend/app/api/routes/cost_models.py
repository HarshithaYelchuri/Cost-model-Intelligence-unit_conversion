from fastapi import APIRouter, Depends, Query, UploadFile, File, Form
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update, func
from sqlalchemy.orm import selectinload
from typing import Optional, List
from uuid import UUID
from datetime import datetime, timezone

from app.database import get_db
from app.models.user import User
from app.models.vendor import Vendor
from app.models.contract import Contract
from app.models.ingredient import Ingredient, IngredientVendorSource
from app.models.product import BOMItem, Product
from app.models.cost_model import (
    CostModel, IngredientLineItem, ManufacturingLineItem,
    FreightLineItem, DeliveredPricingItem, CostModelLineItem,
)
from app.domain.cost_model_status import (
    CM_APPROVED,
    CM_EXTRACTED,
    CM_UPLOADED,
    coalesce_write_status,
    expand_status_filter,
)
from app.schemas.cost_model import (
    CostModelCreate, CostModelUpdate, CostModelResponse, CostModelDetailResponse,
    CostModelUploadResponse,
    CostModelBlobUploadResponse,
    IngredientLineItemCreate, IngredientLineItemResponse,
    ManufacturingLineItemCreate, ManufacturingLineItemResponse,
    FreightLineItemCreate, FreightLineItemResponse,
    DeliveredPricingItemCreate, DeliveredPricingItemResponse,
    CostModelLineItemCreate, CostModelLineItemResponse,
)
from app.schemas.common import PaginatedResponse, MessageResponse
from app.core.exceptions import NotFoundException, BadRequestException
from app.core.ingredient_price_limits import clamp_ingredient_price_change_pct
from app.core.pagination import PaginationParams, paginate
from app.api.deps import get_optional_user
from app.services.business_rules import business_rules
from app.services.excel_cost_model_extractor import ExcelExtractionError
from app.services.azure_blob_storage import AzureBlobNotConfiguredError, azure_blob_service
from app.services.cost_model_extraction import extract_and_upsert_cost_model_lines
from app.core.logging_config import get_logger
from app.services.product_bom import (
    MAPPING_INDEPENDENT,
    MAPPING_VENDOR_MAPPED,
    _to_float,
    bom_line_stored_cost_and_period,
    calculate_product_cost,
    convert_unit_price_between_units,
    merge_bom_line_cost_json,
)
from app.services.cost_model_period import (
    add_one_month_to_period,
    canonical_period_mon_yyyy,
    period_label_from_date,
    period_sort_key,
    rekey_previous_prices_by_period,
    resolve_period_no_parent,
)
from app.services.workflow_notifications import (
    notify_cost_model_approved_published,
    notify_cost_model_uploaded,
)
from app.services.vendor_bom_spend import refresh_vendor_bom_spend
from app.services.ingredient_allowable_period import ingredient_line_items_to_responses

log = get_logger(__name__)

router = APIRouter(prefix="/cost-models", tags=["Cost Models"])


# ─── Cost Model CRUD ──────────────────────────────────────────────

@router.get("", response_model=PaginatedResponse[CostModelResponse])
async def list_cost_models(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=500),
    limit: Optional[int] = Query(
        None,
        ge=1,
        le=500,
        description="Alias for page_size (backward compatible with clients that passed limit=100).",
    ),
    status: Optional[str] = None,
    vendor_id: Optional[UUID] = None,
    product_id: Optional[UUID] = None,
    contract_id: Optional[UUID] = None,
    period: Optional[str] = None,
    search: Optional[str] = None,
    sort_by: Optional[str] = "uploaded_at",
    sort_order: Optional[str] = "desc",
    show_all_versions: bool = Query(
        False,
        description="If true, show all versions. If false (default), show only current versions unless contract_id is specified.",
    ),
    db: AsyncSession = Depends(get_db),
):
    """
    List cost models with filters and pagination.
    By default, returns only root models (parent_version_id is null) — one row per version chain.
    Set show_all_versions=true to list every monthly/version row (e.g. contract-wide counts).
    """
    if limit is not None:
        page_size = limit
    query = select(CostModel)
    
    # Filter to current versions only, unless contract_id is specified or show_all_versions is true
    if not contract_id and not show_all_versions:
        query = query.where(CostModel.is_current_version == True)
    
    if status:
        variants = expand_status_filter(status)
        query = query.where(CostModel.status.in_(variants))
    if vendor_id:
        query = query.where(CostModel.vendor_id == vendor_id)
    if product_id:
        query = query.where(CostModel.product_id == product_id)
    if contract_id:
        query = query.where(CostModel.contract_id == contract_id)
    if period:
        query = query.where(CostModel.period == period)
    if search:
        query = query.where(CostModel.name.ilike(f"%{search}%") | CostModel.vendor_name.ilike(f"%{search}%"))

    result = await paginate(db, query, PaginationParams(page=page, page_size=page_size, sort_by=sort_by, sort_order=sort_order), CostModel)
    result["items"] = [CostModelResponse.model_validate(cm) for cm in result["items"]]
    return result


@router.post("/upload", response_model=CostModelBlobUploadResponse, status_code=201)
async def upload_cost_model_blob(
    file: UploadFile = File(...),
    vendor_id: UUID = Form(...),
    contract_id: UUID = Form(...),
    name: str = Form(...),
    product_id: Optional[UUID] = Form(None),
    period: Optional[str] = Form(None),
    region: Optional[str] = Form(None),
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
):
    """
    Upload cost model file to Azure Blob only (status UPLOADED). Call POST /{id}/extract next.
    """
    if not file.filename:
        raise BadRequestException("Filename required")
    fn = file.filename.lower()
    if not fn.endswith((".xlsx", ".xls", ".csv")):
        raise BadRequestException("File must be .xlsx, .xls, or .csv")

    v_result = await db.execute(select(Vendor).where(Vendor.id == vendor_id))
    vendor = v_result.scalar_one_or_none()
    if not vendor:
        raise NotFoundException("Vendor", str(vendor_id))

    c_result = await db.execute(select(Contract).where(Contract.id == contract_id))
    contract = c_result.scalar_one_or_none()
    if not contract:
        raise NotFoundException("Contract", str(contract_id))

    product_name = None
    if product_id:
        p_result = await db.execute(select(Product).where(Product.id == product_id))
        product = p_result.scalar_one_or_none()
        if not product:
            raise NotFoundException("Product", str(product_id))
        product_name = product.name

    try:
        raw = await file.read()
    except Exception as e:
        raise BadRequestException(f"Failed to read upload: {e!s}") from e
    if len(raw) > 10 * 1024 * 1024:
        raise BadRequestException("File size exceeds 10MB limit")

    resolved_period = resolve_period_no_parent(
        contract_start_date=contract.start_date,
        explicit_period=period,
    )

    cm = CostModel(
        name=name,
        vendor_id=vendor_id,
        vendor_name=vendor.name,
        product_id=product_id,
        product_name=product_name,
        contract_id=contract_id,
        contract_ref=contract.title,
        version="v1.0",
        status=CM_UPLOADED,
        period=resolved_period,
        region=region,
        uploaded_by=current_user.id if current_user else None,
        uploaded_by_name=current_user.name if current_user else None,
    )
    db.add(cm)
    await db.flush()

    try:
        blob_name, blob_url = azure_blob_service.upload_cost_model(cm.id, raw, file.filename)
    except AzureBlobNotConfiguredError as e:
        await db.rollback()
        raise BadRequestException(str(e)) from e
    except Exception as e:
        await db.rollback()
        log.exception("Blob upload failed: %s", e)
        raise BadRequestException(f"Failed to upload file to blob storage: {e!s}") from e

    cm.blob_name = blob_name
    cm.blob_url = blob_url
    await business_rules.auto_update_contract_product_count(db, contract_id)
    await notify_cost_model_uploaded(db, current_user, cm.id, cm.name)
    await db.commit()
    await db.refresh(cm)

    return CostModelBlobUploadResponse(
        cost_model_id=cm.id,
        blob_name=blob_name,
        blob_url=blob_url,
        status=cm.status,
        message="File stored. Run POST /cost-models/{id}/extract to parse line items.",
    )


@router.post("/{model_id}/extract", response_model=CostModelUploadResponse)
async def extract_cost_model(
    model_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
):
    """Download blob and idempotently upsert lines; sets status EXTRACTED."""
    result = await db.execute(select(CostModel).where(CostModel.id == model_id))
    cm = result.scalar_one_or_none()
    if not cm:
        raise NotFoundException("Cost Model", str(model_id))
    if not cm.blob_name and not cm.blob_url:
        raise BadRequestException("No blob stored for this cost model; upload a file first")
    if not cm.contract_id:
        raise BadRequestException("Cost model must have contract_id for extraction")

    try:
        if cm.blob_name:
            content = azure_blob_service.download_blob_by_name(cm.blob_name)
        else:
            content = azure_blob_service.download_blob_from_stored_url(cm.blob_url or "")
    except AzureBlobNotConfiguredError as e:
        raise BadRequestException(str(e)) from e
    except Exception as e:
        log.exception("Blob download failed: %s", e)
        raise BadRequestException(f"Failed to download file: {e!s}") from e

    fname = cm.blob_name.split("/")[-1] if cm.blob_name else "upload.xlsx"
    try:
        await extract_and_upsert_cost_model_lines(db, cm.id, content, fname)
    except ExcelExtractionError as e:
        raise BadRequestException(str(e)) from e

    cm.status = CM_EXTRACTED
    await db.commit()
    await db.refresh(cm)

    n_ing = (
        await db.execute(
            select(func.count()).select_from(IngredientLineItem).where(IngredientLineItem.cost_model_id == cm.id)
        )
    ).scalar_one()

    return CostModelUploadResponse(
        cost_model_id=cm.id,
        status="success",
        extraction_summary={
            "ingredients": n_ing,
            "cost_model_status": cm.status,
        },
        message="Extraction complete.",
    )


@router.post("/{model_id}/approve", response_model=CostModelResponse)
async def approve_cost_model(
    model_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
):
    result = await db.execute(
        select(CostModel)
        .where(CostModel.id == model_id)
        .options(selectinload(CostModel.ingredient_line_items))
    )
    cm = result.scalar_one_or_none()
    if not cm:
        raise NotFoundException("Cost Model", str(model_id))

    lines = cm.ingredient_line_items or []
    if not lines:
        raise BadRequestException("No ingredient lines")

    # Validate all approved
    for li in lines:
        if (li.review_status or "PENDING") != "APPROVED":
            raise BadRequestException(f"{li.ingredient_name} not approved")

    cm.status = CM_APPROVED
    cm.approved_at = datetime.now(timezone.utc)
    cm.approved_by = current_user.id if current_user else None
    cm.is_current_version = True

    period_raw = (cm.period or "").strip()
    period_key = canonical_period_mon_yyyy(period_raw) or period_raw
    if period_key and period_key != period_raw:
        cm.period = period_key
    if not period_key:
        await db.commit()
        await notify_cost_model_approved_published(db, current_user, cm.id, cm.name)
        return CostModelResponse.model_validate(cm)

    # -------------------------------
    # Resolve cost-model lines → master ingredients (prefer ingredient_id; else name match)
    # -------------------------------
    all_ings = list((await db.execute(select(Ingredient))).scalars().all())
    ing_by_id: dict[UUID, Ingredient] = {i.id: i for i in all_ings}

    def _resolve_ingredient_id(li: IngredientLineItem) -> UUID | None:
        if li.ingredient_id and li.ingredient_id in ing_by_id:
            return li.ingredient_id
        nm = (li.ingredient_name or "").strip().lower()
        if not nm:
            return None
        for ing in all_ings:
            if nm == ing.name.lower() or nm in ing.name.lower():
                return ing.id
        return None

    matched: list[tuple[Ingredient, IngredientLineItem]] = []
    for li in lines:
        if li.unit_cost is None:
            continue
        iid = _resolve_ingredient_id(li)
        if not iid:
            continue
        matched.append((ing_by_id[iid], li))

    deduped: dict[UUID, tuple[Ingredient, IngredientLineItem]] = {}
    for ing, li in matched:
        deduped[ing.id] = (ing, li)
    matched = list(deduped.values())

    touched_products: set[UUID] = set()

    # -------------------------------
    # Publish: master price (catalog unit), period history, IVS JSON, BOM lines (unit conversion)
    # -------------------------------
    for ing, li in matched:
        try:
            line_uc = float(li.unit_cost)
        except (TypeError, ValueError):
            continue

        old_cur = _to_float(ing.current_price) if ing.current_price is not None else None
        catalog_u = (ing.unit or "").strip()
        published_per_catalog = convert_unit_price_between_units(
            line_uc, str(li.unit or "").strip(), catalog_u
        )

        hist = rekey_previous_prices_by_period(ing.previous_prices_by_period)
        if old_cur is not None:
            hist[period_key] = round(float(old_cur), 4)
        ing.previous_prices_by_period = hist

        ing.previous_price = ing.current_price
        if old_cur is not None and old_cur > 0:
            ing.price_change = clamp_ingredient_price_change_pct(
                ((published_per_catalog - old_cur) / old_cur) * 100
            )
        else:
            ing.price_change = None
        ing.current_price = round(published_per_catalog, 2)
        ing.last_updated = datetime.now(timezone.utc)

        ivs_r = await db.execute(
            select(IngredientVendorSource).where(
                IngredientVendorSource.ingredient_id == ing.id,
                IngredientVendorSource.vendor_id == cm.vendor_id,
            )
        )
        for ivs in ivs_r.scalars().all():
            price_json = dict(ivs.price or {})
            per_ivs = convert_unit_price_between_units(
                published_per_catalog, catalog_u, str(ivs.unit or catalog_u).strip()
            )
            price_json[period_key] = round(per_ivs, 4)
            ivs.price = price_json

        bom_r = await db.execute(
            select(BOMItem).where(
                BOMItem.ingredient_id == ing.id,
                BOMItem.vendor_id == cm.vendor_id,
            )
        )
        boms = list(bom_r.scalars().all())
        if not boms:
            continue
        pids = {b.product_id for b in boms}
        pr = await db.execute(select(Product).where(Product.id.in_(pids)))
        prod_by_id = {p.id: p for p in pr.scalars().all()}
        for bom in boms:
            prod = prod_by_id.get(bom.product_id)
            mt = (prod.mapping_type if prod else MAPPING_INDEPENDENT) or MAPPING_INDEPENDENT
            if mt not in (MAPPING_INDEPENDENT, MAPPING_VENDOR_MAPPED):
                mt = MAPPING_INDEPENDENT
            line_total, _pk = await bom_line_stored_cost_and_period(
                db,
                ingredient=ing,
                vendor_id=bom.vendor_id,
                bom_quantity=float(bom.quantity or 0),
                bom_unit=str(bom.unit or ""),
                mapping_type=mt,
                override_line_total=None,
            )
            bom.cost = merge_bom_line_cost_json(bom.cost, period_key, line_total)
            bom.updated_at = datetime.now(timezone.utc)
            touched_products.add(bom.product_id)

    # IMPORTANT 🔥
    await db.flush()

    # -------------------------------
    # STEP 5: PRODUCT UNIT COST — sum all BOM line period costs into product.unit_cost
    # -------------------------------
    for product_id in touched_products:
        await calculate_product_cost(db, product_id)

    await db.commit()
    await db.refresh(cm)

    await refresh_vendor_bom_spend(db, cm.vendor_id)
    await notify_cost_model_approved_published(db, current_user, cm.id, cm.name)
    await db.commit()

    return CostModelResponse.model_validate(cm)


@router.get("/{model_id}/versions", response_model=List[CostModelResponse])
async def list_cost_model_versions(model_id: UUID, db: AsyncSession = Depends(get_db)):
    """All models in the-version chain: root and children (same parent_version_id root). Sorted by period ascending."""
    result = await db.execute(select(CostModel).where(CostModel.id == model_id))
    cm = result.scalar_one_or_none()
    if not cm:
        raise NotFoundException("Cost Model", str(model_id))
    root_id = cm.parent_version_id or cm.id
    sib_result = await db.execute(
        select(CostModel).where(
            (CostModel.id == root_id) | (CostModel.parent_version_id == root_id)
        )
    )
    siblings = list(sib_result.scalars().all())
    siblings.sort(key=lambda x: period_sort_key(x.period))
    return [CostModelResponse.model_validate(x) for x in siblings]


@router.get("/{model_id}", response_model=CostModelDetailResponse)
async def get_cost_model(model_id: UUID, db: AsyncSession = Depends(get_db)):
    """Get cost model with all line items scoped strictly to this cost_model_id."""
    result = await db.execute(select(CostModel).where(CostModel.id == model_id))
    cm = result.scalar_one_or_none()
    if not cm:
        raise NotFoundException("Cost Model", str(model_id))

    base_data = CostModelResponse.model_validate(cm).model_dump()

    ing_r = await db.execute(
        select(IngredientLineItem)
        .where(IngredientLineItem.cost_model_id == model_id)
        .order_by(IngredientLineItem.ingredient_name)
    )
    mfg_r = await db.execute(
        select(ManufacturingLineItem).where(ManufacturingLineItem.cost_model_id == model_id)
    )
    fr_r = await db.execute(select(FreightLineItem).where(FreightLineItem.cost_model_id == model_id))
    del_r = await db.execute(
        select(DeliveredPricingItem).where(DeliveredPricingItem.cost_model_id == model_id)
    )
    cmli_r = await db.execute(
        select(CostModelLineItem).where(CostModelLineItem.cost_model_id == model_id)
    )

    ing_lines = list(ing_r.scalars().all())
    return CostModelDetailResponse(
        **base_data,
        ingredient_line_items=await ingredient_line_items_to_responses(db, ing_lines),
        manufacturing_line_items=[
            ManufacturingLineItemResponse.model_validate(x) for x in mfg_r.scalars().all()
        ],
        freight_line_items=[FreightLineItemResponse.model_validate(x) for x in fr_r.scalars().all()],
        delivered_pricing_items=[
            DeliveredPricingItemResponse.model_validate(x) for x in del_r.scalars().all()
        ],
        cost_model_line_items=[CostModelLineItemResponse.model_validate(x) for x in cmli_r.scalars().all()],
    )


@router.post("", response_model=CostModelResponse, status_code=201)
async def create_cost_model(
    body: CostModelCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
):
    """Create a new cost model."""
    v_result = await db.execute(select(Vendor).where(Vendor.id == body.vendor_id))
    vendor = v_result.scalar_one_or_none()
    if not vendor:
        raise NotFoundException("Vendor", str(body.vendor_id))

    product = None
    if body.product_id:
        p_result = await db.execute(select(Product).where(Product.id == body.product_id))
        product = p_result.scalar_one_or_none()
        if not product:
            raise NotFoundException("Product", str(body.product_id))

    contract_ref = None
    contract_row = None
    if body.contract_id:
        c_result = await db.execute(select(Contract).where(Contract.id == body.contract_id))
        contract_row = c_result.scalar_one_or_none()
        if contract_row:
            contract_ref = contract_row.title

    data = body.model_dump(exclude_none=False)
    parent_version_id = data.pop("parent_version_id", None)

    period_val = data.get("period")
    if parent_version_id:
        pr = await db.execute(select(CostModel).where(CostModel.id == parent_version_id))
        parent_cm = pr.scalar_one_or_none()
        if not parent_cm:
            raise NotFoundException("Cost Model", str(parent_version_id))
        if not period_val:
            period_val = add_one_month_to_period(parent_cm.period)
            if not period_val and parent_cm.contract_id:
                pc_r = await db.execute(select(Contract).where(Contract.id == parent_cm.contract_id))
                pc = pc_r.scalar_one_or_none()
                if pc:
                    period_val = add_one_month_to_period(period_label_from_date(pc.start_date))
            if not period_val:
                period_val = parent_cm.period
    elif not period_val and contract_row:
        period_val = period_label_from_date(contract_row.start_date)
    data["period"] = period_val
    data["parent_version_id"] = parent_version_id

    cm = CostModel(
        **data,
        vendor_name=vendor.name,
        product_name=product.name if product else None,
        contract_ref=contract_ref,
        uploaded_by=current_user.id if current_user else None,
        uploaded_by_name=current_user.name if current_user else None,
    )
    db.add(cm)
    await db.flush()
    await db.refresh(cm)
    
    # Auto-update contract product_count if linked
    if body.contract_id:
        await business_rules.auto_update_contract_product_count(db, body.contract_id)
    
    return CostModelResponse.model_validate(cm)


@router.post("/upload-excel", response_model=CostModelUploadResponse, status_code=201)
async def upload_cost_model_excel(
    file: UploadFile = File(...),
    vendor_id: UUID = Form(...),
    product_id: Optional[UUID] = Form(None),
    contract_id: UUID = Form(...),
    name: str = Form(...),
    period: Optional[str] = Form(None),
    region: Optional[str] = Form(None),
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
):
    """
    Legacy-friendly: upload workbook to Azure Blob, parse, and persist lines (status EXTRACTED).
    Prefer POST /upload + POST /{id}/extract for the staged pipeline.
    """
    log.info(
        "Cost model Excel upload: %s by %s",
        file.filename,
        current_user.name if current_user else "anonymous",
    )

    if not file.filename or not file.filename.lower().endswith((".xlsx", ".xls", ".csv")):
        raise BadRequestException("File must be .xlsx, .xls, or .csv")

    v_result = await db.execute(select(Vendor).where(Vendor.id == vendor_id))
    vendor = v_result.scalar_one_or_none()
    if not vendor:
        raise NotFoundException("Vendor", str(vendor_id))

    product_name = None
    if product_id:
        p_result = await db.execute(select(Product).where(Product.id == product_id))
        product = p_result.scalar_one_or_none()
        if not product:
            raise NotFoundException("Product", str(product_id))
        product_name = product.name

    c_result = await db.execute(select(Contract).where(Contract.id == contract_id))
    contract = c_result.scalar_one_or_none()
    if not contract:
        raise NotFoundException("Contract", str(contract_id))

    file_content = await file.read()
    if len(file_content) > 10 * 1024 * 1024:
        raise BadRequestException("File size exceeds 10MB limit")

    resolved_period = resolve_period_no_parent(
        contract_start_date=contract.start_date,
        explicit_period=period,
    )

    cm = CostModel(
        name=name,
        vendor_id=vendor_id,
        vendor_name=vendor.name,
        product_id=product_id,
        product_name=product_name,
        contract_id=contract_id,
        contract_ref=contract.title,
        version="v1.0",
        status=CM_UPLOADED,
        period=resolved_period,
        region=region,
        uploaded_by=current_user.id if current_user else None,
        uploaded_by_name=current_user.name if current_user else None,
    )
    db.add(cm)
    await db.flush()

    try:
        blob_name, blob_url = azure_blob_service.upload_cost_model(cm.id, file_content, file.filename)
    except AzureBlobNotConfiguredError as e:
        await db.rollback()
        raise BadRequestException(str(e)) from e
    except Exception as e:
        await db.rollback()
        log.exception("Blob upload failed: %s", e)
        raise BadRequestException(f"Failed to upload file to blob storage: {e!s}") from e

    cm.blob_name = blob_name
    cm.blob_url = blob_url

    try:
        parsed = await extract_and_upsert_cost_model_lines(db, cm.id, file_content, file.filename)
    except ExcelExtractionError as e:
        await db.rollback()
        raise BadRequestException(f"Failed to extract cost model: {e!s}") from e

    cm.status = CM_EXTRACTED
    if not cm.period and parsed.get("pricing_effective"):
        cm.period = str(parsed["pricing_effective"])

    await business_rules.auto_update_contract_product_count(db, contract_id)
    await db.commit()
    await db.refresh(cm)

    ingredient_count = (
        await db.execute(
            select(func.count()).select_from(IngredientLineItem).where(IngredientLineItem.cost_model_id == cm.id)
        )
    ).scalar_one()
    manufacturing_count = (
        await db.execute(
            select(func.count()).select_from(ManufacturingLineItem).where(ManufacturingLineItem.cost_model_id == cm.id)
        )
    ).scalar_one()
    freight_count = (
        await db.execute(
            select(func.count()).select_from(FreightLineItem).where(FreightLineItem.cost_model_id == cm.id)
        )
    ).scalar_one()
    delivered_count = (
        await db.execute(
            select(func.count()).select_from(DeliveredPricingItem).where(DeliveredPricingItem.cost_model_id == cm.id)
        )
    ).scalar_one()

    log.info("Cost model %s created via upload-excel (EXTRACTED)", cm.id)

    return CostModelUploadResponse(
        cost_model_id=cm.id,
        status="success",
        extraction_summary={
            "ingredients": ingredient_count,
            "manufacturing": manufacturing_count,
            "freight": freight_count,
            "delivered_pricing": delivered_count,
            "total_fob_price": parsed.get("total_fob_price"),
            "pricing_effective": parsed.get("pricing_effective"),
            "cost_model_status": cm.status,
        },
        message=f"Cost model '{name}' stored in blob and extracted ({cm.line_items} line items)",
    )


@router.patch("/{model_id}", response_model=CostModelResponse)
async def update_cost_model(
    model_id: UUID,
    body: CostModelUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
):
    """Update cost model metadata or status."""
    result = await db.execute(select(CostModel).where(CostModel.id == model_id))
    cm = result.scalar_one_or_none()
    if not cm:
        raise NotFoundException("Cost Model", str(model_id))

    old_contract_id = cm.contract_id
    
    data = body.model_dump(exclude_unset=True)
    if "status" in data and data["status"] is not None:
        coalesced = coalesce_write_status(data["status"])
        if coalesced:
            data["status"] = coalesced
    for field, value in data.items():
        setattr(cm, field, value)

    if body.status in ("Validated", "VALIDATED", "Approved", "APPROVED", "Rejected"):
        cm.validated_at = datetime.now(timezone.utc)
        cm.validated_by = current_user.id if current_user else None

    await db.flush()
    await db.refresh(cm)
    
    # Auto-update contract product_count if contract changed
    if old_contract_id != cm.contract_id:
        if old_contract_id:
            await business_rules.auto_update_contract_product_count(db, old_contract_id)
        if cm.contract_id:
            await business_rules.auto_update_contract_product_count(db, cm.contract_id)
    return CostModelResponse.model_validate(cm)


@router.delete("/{model_id}", response_model=MessageResponse)
async def delete_cost_model(
    model_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
):
    """Delete a single cost model version/month and all its line items."""
    result = await db.execute(select(CostModel).where(CostModel.id == model_id))
    cm = result.scalar_one_or_none()
    if not cm:
        raise NotFoundException("Cost Model", str(model_id))

    root_id = cm.parent_version_id or cm.id

    siblings_result = await db.execute(
        select(CostModel).where(
            (CostModel.id == root_id) | (CostModel.parent_version_id == root_id)
        )
    )
    siblings = siblings_result.scalars().all()

    was_current = bool(cm.is_current_version)
    deleted_period = cm.period or "Unknown Period"

    await db.delete(cm)

    if was_current:
        remaining = [s for s in siblings if s.id != cm.id]
        if remaining:
            replacement = sorted(
                remaining,
                key=lambda x: (x.uploaded_at or datetime.min.replace(tzinfo=timezone.utc)),
                reverse=True,
            )[0]
            replacement.is_current_version = True

    return MessageResponse(message=f"Cost model for {deleted_period} deleted successfully")


# ─── Ingredient Line Items ────────────────────────────────────────

@router.get("/{model_id}/ingredient-lines", response_model=List[IngredientLineItemResponse])
async def list_ingredient_lines(model_id: UUID, db: AsyncSession = Depends(get_db)):
    """List ingredient line items for a cost model."""
    result = await db.execute(
        select(IngredientLineItem).where(IngredientLineItem.cost_model_id == model_id).order_by(IngredientLineItem.ingredient_name)
    )
    return await ingredient_line_items_to_responses(db, list(result.scalars().all()))


@router.post("/{model_id}/ingredient-lines", response_model=IngredientLineItemResponse, status_code=201)
async def create_ingredient_line(
    model_id: UUID,
    body: IngredientLineItemCreate,
    db: AsyncSession = Depends(get_db),
):
    """Add an ingredient line item to a cost model."""
    item = IngredientLineItem(cost_model_id=model_id, **body.model_dump())
    db.add(item)
    await db.flush()
    await db.refresh(item)
    return (await ingredient_line_items_to_responses(db, [item]))[0]


# ─── Manufacturing Line Items ─────────────────────────────────────

@router.get("/{model_id}/manufacturing-lines", response_model=List[ManufacturingLineItemResponse])
async def list_manufacturing_lines(model_id: UUID, db: AsyncSession = Depends(get_db)):
    """List manufacturing line items for a cost model."""
    result = await db.execute(
        select(ManufacturingLineItem).where(ManufacturingLineItem.cost_model_id == model_id)
    )
    return [ManufacturingLineItemResponse.model_validate(m) for m in result.scalars().all()]


@router.post("/{model_id}/manufacturing-lines", response_model=ManufacturingLineItemResponse, status_code=201)
async def create_manufacturing_line(
    model_id: UUID,
    body: ManufacturingLineItemCreate,
    db: AsyncSession = Depends(get_db),
):
    """Add a manufacturing line item to a cost model."""
    item = ManufacturingLineItem(cost_model_id=model_id, **body.model_dump(exclude_none=True))
    db.add(item)
    await db.flush()
    await db.refresh(item)
    return ManufacturingLineItemResponse.model_validate(item)


# ─── Freight Line Items ───────────────────────────────────────────

@router.get("/{model_id}/freight-lines", response_model=List[FreightLineItemResponse])
async def list_freight_lines(model_id: UUID, db: AsyncSession = Depends(get_db)):
    """List freight line items for a cost model."""
    result = await db.execute(
        select(FreightLineItem).where(FreightLineItem.cost_model_id == model_id)
    )
    return [FreightLineItemResponse.model_validate(f) for f in result.scalars().all()]


@router.post("/{model_id}/freight-lines", response_model=FreightLineItemResponse, status_code=201)
async def create_freight_line(
    model_id: UUID,
    body: FreightLineItemCreate,
    db: AsyncSession = Depends(get_db),
):
    """Add a freight line item to a cost model."""
    item = FreightLineItem(cost_model_id=model_id, **body.model_dump())
    db.add(item)
    await db.flush()
    await db.refresh(item)
    return FreightLineItemResponse.model_validate(item)


# ─── Delivered Pricing Items ──────────────────────────────────────

@router.get("/{model_id}/delivered-pricing", response_model=List[DeliveredPricingItemResponse])
async def list_delivered_pricing(model_id: UUID, db: AsyncSession = Depends(get_db)):
    """List delivered pricing items for a cost model."""
    result = await db.execute(
        select(DeliveredPricingItem).where(DeliveredPricingItem.cost_model_id == model_id)
    )
    return [DeliveredPricingItemResponse.model_validate(d) for d in result.scalars().all()]


@router.post("/{model_id}/delivered-pricing", response_model=DeliveredPricingItemResponse, status_code=201)
async def create_delivered_pricing(
    model_id: UUID,
    body: DeliveredPricingItemCreate,
    db: AsyncSession = Depends(get_db),
):
    """Add a delivered pricing item to a cost model."""
    item = DeliveredPricingItem(cost_model_id=model_id, **body.model_dump())
    db.add(item)
    await db.flush()
    await db.refresh(item)
    return DeliveredPricingItemResponse.model_validate(item)


# ─── Cost Model Line Items (Generic) ─────────────────────────────

@router.get("/{model_id}/line-items", response_model=List[CostModelLineItemResponse])
async def list_cost_model_line_items(model_id: UUID, db: AsyncSession = Depends(get_db)):
    """List generic cost model line items (variance analysis)."""
    result = await db.execute(
        select(CostModelLineItem).where(CostModelLineItem.cost_model_id == model_id)
    )
    return [CostModelLineItemResponse.model_validate(li) for li in result.scalars().all()]


@router.post("/{model_id}/line-items", response_model=CostModelLineItemResponse, status_code=201)
async def create_cost_model_line_item(
    model_id: UUID,
    body: CostModelLineItemCreate,
    db: AsyncSession = Depends(get_db),
):
    """Add a generic line item to a cost model."""
    item = CostModelLineItem(cost_model_id=model_id, **body.model_dump())
    db.add(item)
    await db.flush()
    await db.refresh(item)
    return CostModelLineItemResponse.model_validate(item)
