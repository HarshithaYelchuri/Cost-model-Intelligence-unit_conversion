from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from sqlalchemy.orm import selectinload
from typing import Optional, List
from uuid import UUID
from datetime import datetime, timezone

from app.database import get_db
from app.models.user import User
from app.models.cost_model import CostModel
from app.schemas.cost_model import ManufacturingLineItemResponse
from app.models.validation import ValidationReport, ValidationCheck
from app.schemas.validation import (
    ValidationReportCreate,
    ValidationReportUpdate,
    ValidationReportResponse,
    ValidationReportListItemResponse,
    ValidationReportDetailResponse,
    ValidationCheckCreate,
    ValidationCheckResponse,
)
from app.services.ingredient_allowable_period import ingredient_line_items_to_responses
from app.schemas.common import PaginatedResponse, MessageResponse
from app.core.exceptions import NotFoundException
from app.core.pagination import PaginationParams, paginate
from app.api.deps import get_current_user

router = APIRouter(prefix="/validations", tags=["Validations"])


@router.get("", response_model=PaginatedResponse[ValidationReportListItemResponse])
async def list_validation_reports(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    status: Optional[str] = None,
    search: Optional[str] = None,
    sort_by: Optional[str] = "created_at",
    sort_order: Optional[str] = "desc",
    db: AsyncSession = Depends(get_db),
):
    """List validation reports with filters and pagination."""
    query = select(ValidationReport)
    if status:
        query = query.where(ValidationReport.status == status)
    if search:
        query = query.where(
            ValidationReport.cost_model_name.ilike(f"%{search}%") | ValidationReport.vendor_name.ilike(f"%{search}%")
        )

    result = await paginate(
        db,
        query,
        PaginationParams(page=page, page_size=page_size, sort_by=sort_by, sort_order=sort_order),
        ValidationReport,
    )
    reports: list[ValidationReport] = result["items"]
    cm_ids = [r.cost_model_id for r in reports]
    cm_by_id: dict = {}
    if cm_ids:
        cm_rows = await db.execute(select(CostModel).where(CostModel.id.in_(cm_ids)))
        for cm in cm_rows.scalars().all():
            cm_by_id[cm.id] = cm

    items: list[ValidationReportListItemResponse] = []
    for vr in reports:
        base = ValidationReportResponse.model_validate(vr).model_dump()
        cm = cm_by_id.get(vr.cost_model_id)
        items.append(
            ValidationReportListItemResponse(
                **base,
                period=cm.period if cm else None,
                product_name=cm.product_name if cm else None,
                cost_model_status=cm.status if cm else None,
            )
        )
    result["items"] = items
    return result


@router.get("/{report_id}", response_model=ValidationReportDetailResponse)
async def get_validation_report(report_id: UUID, db: AsyncSession = Depends(get_db)):
    """Validation report plus stored `summary_json` and raw-material lines from the cost model (DB values)."""
    result = await db.execute(select(ValidationReport).where(ValidationReport.id == report_id))
    report = result.scalar_one_or_none()
    if not report:
        raise NotFoundException("Validation Report", str(report_id))

    cm_result = await db.execute(
        select(CostModel)
        .where(CostModel.id == report.cost_model_id)
        .options(
            selectinload(CostModel.ingredient_line_items),
            selectinload(CostModel.manufacturing_line_items),
        )
    )
    cm = cm_result.scalar_one_or_none()
    ingredient_lines: list = []
    if cm and cm.ingredient_line_items:
        ingredient_lines = await ingredient_line_items_to_responses(db, list(cm.ingredient_line_items))

    manufacturing_line_items: list = []
    if cm and cm.manufacturing_line_items:
        manufacturing_line_items = [
            ManufacturingLineItemResponse.model_validate(x) for x in cm.manufacturing_line_items
        ]

    base = ValidationReportResponse.model_validate(report).model_dump()
    sj = report.summary_json if isinstance(report.summary_json, dict) else None
    return ValidationReportDetailResponse(
        **base,
        summary_json=sj,
        ingredient_lines=ingredient_lines,
        manufacturing_line_items=manufacturing_line_items,
    )


@router.post("", response_model=ValidationReportResponse, status_code=201)
async def create_validation_report(
    body: ValidationReportCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Create a new validation report for a cost model."""
    cm_result = await db.execute(select(CostModel).where(CostModel.id == body.cost_model_id))
    cm = cm_result.scalar_one_or_none()
    if not cm:
        raise NotFoundException("Cost Model", str(body.cost_model_id))

    report = ValidationReport(
        cost_model_id=body.cost_model_id,
        cost_model_name=cm.name,
        vendor_name=cm.vendor_name,
        status=body.status,
    )
    db.add(report)
    await db.flush()
    await db.refresh(report)
    return ValidationReportResponse.model_validate(report)


@router.patch("/{report_id}", response_model=ValidationReportResponse)
async def update_validation_report(
    report_id: UUID,
    body: ValidationReportUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Update validation report status/score."""
    result = await db.execute(select(ValidationReport).where(ValidationReport.id == report_id))
    report = result.scalar_one_or_none()
    if not report:
        raise NotFoundException("Validation Report", str(report_id))

    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(report, field, value)

    if body.status in ("Passed", "Failed"):
        report.completed_at = datetime.now(timezone.utc)

    await db.flush()
    await db.refresh(report)
    return ValidationReportResponse.model_validate(report)


# ─── Validation Checks ───────────────────────────────────────────

@router.get("/{report_id}/checks", response_model=List[ValidationCheckResponse])
async def list_validation_checks(
    report_id: UUID,
    category: Optional[str] = None,
    result_filter: Optional[str] = Query(None, alias="result"),
    db: AsyncSession = Depends(get_db),
):
    """List validation checks for a report."""
    query = select(ValidationCheck).where(ValidationCheck.report_id == report_id)
    if category:
        query = query.where(ValidationCheck.category == category)
    if result_filter:
        query = query.where(ValidationCheck.result == result_filter)

    checks = await db.execute(query.order_by(ValidationCheck.category, ValidationCheck.check_name))
    return [ValidationCheckResponse.model_validate(c) for c in checks.scalars().all()]


@router.post("/{report_id}/checks", response_model=ValidationCheckResponse, status_code=201)
async def create_validation_check(
    report_id: UUID,
    body: ValidationCheckCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Add a validation check to a report."""
    report_result = await db.execute(select(ValidationReport).where(ValidationReport.id == report_id))
    report = report_result.scalar_one_or_none()
    if not report:
        raise NotFoundException("Validation Report", str(report_id))

    check = ValidationCheck(report_id=report_id, **body.model_dump())
    db.add(check)

    report.total_checks = (report.total_checks or 0) + 1
    if body.result == "Pass":
        report.passed_checks = (report.passed_checks or 0) + 1
    elif body.result == "Fail":
        report.discrepancies = (report.discrepancies or 0) + 1

    if report.total_checks > 0:
        report.overall_score = int((report.passed_checks / report.total_checks) * 100)

    await db.flush()
    await db.refresh(check)
    return ValidationCheckResponse.model_validate(check)
