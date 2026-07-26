from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from typing import Optional, List
from uuid import UUID
from datetime import datetime, timezone

from app.database import get_db
from app.models.user import User
from app.models.vendor import Vendor, VendorRiskAssessment
from app.models.contract import Contract
from app.models.cost_model import CostModel
from app.schemas.vendor import (
    VendorCreate, VendorUpdate, VendorResponse, VendorSummary,
    VendorRiskAssessmentCreate, VendorRiskAssessmentResponse,
)
from app.schemas.contract import ContractResponse
from app.schemas.cost_model import CostModelResponse
from app.schemas.common import PaginatedResponse, MessageResponse
from app.core.exceptions import NotFoundException, ConflictException
from app.core.pagination import PaginationParams, paginate
from app.core.logging_config import get_logger

# TEMPORARY: auth bypass for vendor create/update/delete/risk-assessment
from app.api.deps import get_current_user  

log = get_logger(__name__)
router = APIRouter(prefix="/vendors", tags=["Vendors"])


@router.get("", response_model=PaginatedResponse[VendorResponse])
async def list_vendors(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    status: Optional[str] = None,
    category: Optional[str] = None,
    search: Optional[str] = None,
    sort_by: Optional[str] = "name",
    sort_order: Optional[str] = "asc",
    db: AsyncSession = Depends(get_db),
):
    """List vendors with filtering, searching, and pagination."""
    query = select(Vendor).where(Vendor.deleted_at == None)
    if status:
        query = query.where(Vendor.status == status)
    if category:
        query = query.where(Vendor.category == category)
    if search:
        query = query.where(Vendor.name.ilike(f"%{search}%") | Vendor.code.ilike(f"%{search}%"))

    result = await paginate(db, query, PaginationParams(page=page, page_size=page_size, sort_by=sort_by, sort_order=sort_order), Vendor)
    result["items"] = [VendorResponse.model_validate(v) for v in result["items"]]
    return result


@router.get("/summary", response_model=List[VendorSummary])
async def list_vendor_summaries(db: AsyncSession = Depends(get_db)):
    """Get simplified vendor list for dropdowns."""
    result = await db.execute(
        select(Vendor).where(Vendor.deleted_at == None).order_by(Vendor.name)
    )
    return [VendorSummary.model_validate(v) for v in result.scalars().all()]


# Sub-routes MUST be registered before GET /{vendor_id} so paths like .../contracts match correctly.


@router.get("/{vendor_id}/contracts", response_model=List[ContractResponse])
async def get_vendor_contracts(
    vendor_id: UUID,
    status: Optional[str] = None,
    include_archived: bool = Query(False, description="Include archived contracts (is_archived=true)"),
    db: AsyncSession = Depends(get_db),
):
    """Non-deleted contracts for this vendor. Archived rows omitted unless include_archived=true."""
    vendor_result = await db.execute(
        select(Vendor).where(Vendor.id == vendor_id, Vendor.deleted_at.is_(None))
    )
    vendor = vendor_result.scalar_one_or_none()
    if not vendor:
        raise NotFoundException("Vendor", str(vendor_id))

    query = select(Contract).where(
        Contract.vendor_id == vendor_id,
        Contract.deleted_at.is_(None),
    )
    if not include_archived:
        query = query.where(Contract.is_archived.is_(False))
    if status:
        query = query.where(Contract.status == status)

    query = query.order_by(Contract.last_modified.desc())
    result = await db.execute(query)
    contracts = result.scalars().all()
    log.debug("Vendor %s contracts: %s rows", vendor_id, len(contracts))
    return [ContractResponse.model_validate(c) for c in contracts]


@router.get("/{vendor_id}/cost-models", response_model=List[CostModelResponse])
async def get_vendor_cost_models(
    vendor_id: UUID,
    status: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
):
    """All non-deleted cost models linked to this vendor."""
    vendor_result = await db.execute(
        select(Vendor).where(Vendor.id == vendor_id, Vendor.deleted_at.is_(None))
    )
    vendor = vendor_result.scalar_one_or_none()
    if not vendor:
        raise NotFoundException("Vendor", str(vendor_id))

    query = select(CostModel).where(
        CostModel.vendor_id == vendor_id,
        CostModel.deleted_at.is_(None),
    )
    if status:
        query = query.where(CostModel.status == status)

    query = query.order_by(CostModel.uploaded_at.desc())
    result = await db.execute(query)
    cost_models = result.scalars().all()
    log.debug("Vendor %s cost_models: %s rows", vendor_id, len(cost_models))
    return [CostModelResponse.model_validate(cm) for cm in cost_models]


@router.get("/{vendor_id}/risk-assessments", response_model=List[VendorRiskAssessmentResponse])
async def get_vendor_risk_assessments(vendor_id: UUID, db: AsyncSession = Depends(get_db)):
    """Get risk assessments for a vendor."""
    result = await db.execute(
        select(VendorRiskAssessment)
        .where(VendorRiskAssessment.vendor_id == vendor_id)
        .order_by(VendorRiskAssessment.assessed_at.desc())
    )
    return [VendorRiskAssessmentResponse.model_validate(r) for r in result.scalars().all()]


@router.post("/{vendor_id}/risk-assessments", response_model=VendorRiskAssessmentResponse, status_code=201)
async def create_risk_assessment(
    vendor_id: UUID,
    body: VendorRiskAssessmentCreate,
    db: AsyncSession = Depends(get_db),
):
    """Create a risk assessment for a vendor."""
    vendor_result = await db.execute(select(Vendor).where(Vendor.id == vendor_id))
    vendor = vendor_result.scalar_one_or_none()
    if not vendor:
        raise NotFoundException("Vendor", str(vendor_id))

    assessment = VendorRiskAssessment(
        **body.model_dump(),
        vendor_name=vendor.name,
        assessed_by=None,
    )
    db.add(assessment)

    vendor.risk_score = body.risk_score
    await db.flush()
    await db.refresh(assessment)
    return VendorRiskAssessmentResponse.model_validate(assessment)


@router.get("/{vendor_id}", response_model=VendorResponse)
async def get_vendor(vendor_id: UUID, db: AsyncSession = Depends(get_db)):
    """Get vendor by ID with live contract statistics."""
    result = await db.execute(
        select(Vendor).where(Vendor.id == vendor_id, Vendor.deleted_at == None)
    )
    vendor = result.scalar_one_or_none()
    if not vendor:
        raise NotFoundException("Vendor", str(vendor_id))
    if vendor.deleted_at is not None:
        raise NotFoundException("Vendor", str(vendor_id))

    contracts_result = await db.execute(
        select(Contract).where(
            Contract.vendor_id == vendor_id,
            Contract.deleted_at.is_(None),
            Contract.is_archived.is_(False),
        )
    )
    contracts = contracts_result.scalars().all()

    vendor.contract_count = len(contracts)
    if contracts:
        latest_contract = max(contracts, key=lambda c: c.last_modified or c.uploaded_at)
        vendor.last_activity = latest_contract.last_modified or latest_contract.uploaded_at

    return VendorResponse.model_validate(vendor)


@router.post("", response_model=VendorResponse, status_code=201)
async def create_vendor(
    body: VendorCreate,
    db: AsyncSession = Depends(get_db),
):
    """Create a new vendor."""
    existing = await db.execute(select(Vendor).where(Vendor.code == body.code))
    if existing.scalar_one_or_none():
        raise ConflictException(f"Vendor with code '{body.code}' already exists")

    vendor = Vendor(
        **body.model_dump(),
        created_by=None,
        last_activity=datetime.now(timezone.utc),
    )
    db.add(vendor)
    await db.flush()
    await db.refresh(vendor)
    log.info("Vendor created id=%s code=%s", vendor.id, vendor.code)
    return VendorResponse.model_validate(vendor)


@router.patch("/{vendor_id}", response_model=VendorResponse)
async def update_vendor(
    vendor_id: UUID,
    body: VendorUpdate,
    db: AsyncSession = Depends(get_db),
):
    """Update a vendor."""
    result = await db.execute(select(Vendor).where(Vendor.id == vendor_id))
    vendor = result.scalar_one_or_none()
    if not vendor:
        raise NotFoundException("Vendor", str(vendor_id))

    updates = body.model_dump(exclude_unset=True)
    if "code" in updates and updates["code"] != vendor.code:
        existing = await db.execute(select(Vendor).where(Vendor.code == updates["code"]))
        if existing.scalar_one_or_none():
            raise ConflictException(f"Vendor with code '{updates['code']}' already exists")

    for field, value in updates.items():
        setattr(vendor, field, value)
    vendor.last_activity = datetime.now(timezone.utc)

    await db.flush()
    await db.refresh(vendor)
    log.info("Vendor updated id=%s fields=%s", vendor_id, list(updates.keys()))
    return VendorResponse.model_validate(vendor)

#use below when login page is connected
#@router.delete("/{vendor_id}", response_model=MessageResponse)
#async def delete_vendor(
#    vendor_id: UUID,
#    db: AsyncSession = Depends(get_db),
#    current_user: User = Depends(get_current_user), --> add this line in below router.delete and it will work fine.
#):


@router.delete("/{vendor_id}", response_model=MessageResponse)
async def delete_vendor(
    vendor_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete a vendor."""
    result = await db.execute(select(Vendor).where(Vendor.id == vendor_id))
    vendor = result.scalar_one_or_none()
    if not vendor:
        raise NotFoundException("Vendor", str(vendor_id))

    vendor.deleted_at = datetime.now(timezone.utc)
    vendor.deleted_by = current_user.id  # --> use this line instead of below line when login page is connected
 
    await db.flush()
    await db.refresh(vendor)
    log.info("Vendor deleted id=%s name=%s", vendor_id, vendor.name)
    return MessageResponse(message=f"Vendor '{vendor.name}' deleted successfully")
