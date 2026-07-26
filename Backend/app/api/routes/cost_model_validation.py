"""
Cost Model Validation API Routes
Handles next month cost model upload and LLM-based validation
"""
from fastapi import APIRouter, Depends, UploadFile, File, Form, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from typing import Optional
from uuid import UUID
from datetime import datetime, timezone
import re

from app.database import get_db
from app.api.deps import get_optional_user
from app.models.user import User
from app.models.cost_model import (
    CostModel,
    IngredientLineItem,
    ManufacturingLineItem,
    FreightLineItem,
    DeliveredPricingItem,
)
from app.models.contract import Contract
from app.models.validation import ValidationReport, ValidationCheck
from app.schemas.cost_model import (
    ValidationResultResponse,
    NextMonthUploadResponse,
    ValidationRunRequest,
    ManualNextMonthIngredientsRequest,
)
from app.services.excel_cost_model_extractor import ExcelExtractionError
from app.services.cost_model_validation_llm import cost_model_validation_llm_service
from app.services.cost_model_validation import (
    assert_previous_cost_model_approved_for_validation,
    run_contract_validation,
)
from app.services.cost_model_extraction import extract_and_upsert_cost_model_lines, apply_parsed_cost_model_lines
from app.services.business_rules import business_rules
from app.services.azure_blob_storage import AzureBlobNotConfiguredError, azure_blob_service
from app.domain.cost_model_status import CM_EXTRACTED
from app.core.exceptions import NotFoundException, BadRequestException
from app.core.logging_config import get_logger
from app.services.cost_model_period import add_one_month_to_period, period_label_from_date
from app.services.workflow_notifications import (
    notify_cost_model_validation_completed,
    notify_cost_model_validation_started,
)

log = get_logger(__name__)


def _format_deviation_percentage(raw) -> str:
    """LLM JSON may return deviation_percentage as float or string (e.g. '12.5', 'N/A')."""
    if raw is None or raw == "":
        return "0.00%"
    if isinstance(raw, (int, float)):
        return f"{float(raw):.2f}%"
    if isinstance(raw, str):
        s = raw.strip().rstrip("%")
        if not s:
            return "0.00%"
        try:
            return f"{float(s):.2f}%"
        except ValueError:
            return raw
    return str(raw)


def _variance_string_to_float(variance: str | None) -> float:
    if not variance:
        return 0.0
    s = variance.strip().rstrip("%")
    try:
        return float(s)
    except ValueError:
        return 0.0


router = APIRouter(prefix="/cost-models", tags=["Cost Model Validation"])


def _increment_version(version: Optional[str]) -> str:
    if not version:
        return "v1.1"
    m = re.match(r"^v(\d+)\.(\d+)$", version.strip(), flags=re.IGNORECASE)
    if not m:
        return "v1.1"
    major = int(m.group(1))
    minor = int(m.group(2)) + 1
    return f"v{major}.{minor}"


async def _ensure_next_month_model(
    db: AsyncSession,
    cost_model: CostModel,
    period: Optional[str],
) -> tuple[CostModel, str]:
    """Create or reuse the next-period cost model row (same family rules as upload-next-month)."""
    base_period = cost_model.period
    if not base_period and cost_model.contract_id:
        c_res = await db.execute(select(Contract).where(Contract.id == cost_model.contract_id))
        c_obj = c_res.scalar_one_or_none()
        if c_obj:
            base_period = period_label_from_date(c_obj.start_date)
    explicit = period.strip() if period and period.strip() else None
    inferred = add_one_month_to_period(base_period)
    next_period = explicit or inferred or base_period
    if not next_period:
        raise BadRequestException(
            "Cannot determine the next period from the source cost model. "
            "Link a contract (for start date), set period on the source model, or pass period in the upload form."
        )

    root_id = cost_model.parent_version_id or cost_model.id
    versions_result = await db.execute(
        select(CostModel).where(
            (CostModel.id == root_id) | (CostModel.parent_version_id == root_id)
        )
    )
    family_versions = versions_result.scalars().all()

    existing_next_model = None
    for v in family_versions:
        if v.period == next_period and v.id != cost_model.id:
            existing_next_model = v
            log.info(f"Found existing next-month model {v.id} for period {next_period}, will reuse it")
            break

    if existing_next_model:
        next_model = existing_next_model
        next_model.status = CM_EXTRACTED
        next_model.is_current_version = True
        for v in family_versions:
            if v.id != next_model.id and v.is_current_version:
                v.is_current_version = False
    else:
        for v in family_versions:
            if v.is_current_version:
                v.is_current_version = False

        next_model = CostModel(
            name=f"{cost_model.name} - {next_period}" if next_period else cost_model.name,
            vendor_id=cost_model.vendor_id,
            vendor_name=cost_model.vendor_name,
            product_id=cost_model.product_id,
            product_name=cost_model.product_name,
            contract_id=cost_model.contract_id,
            contract_ref=cost_model.contract_ref,
            version=_increment_version(cost_model.version),
            status=CM_EXTRACTED,
            region=cost_model.region,
            target_period=next_period,
            period=next_period,
            parent_version_id=cost_model.parent_version_id or cost_model.id,
            previous_cost_model_id=cost_model.id,
            is_current_version=True,
            uploaded_by=cost_model.uploaded_by,
            uploaded_by_name=cost_model.uploaded_by_name,
        )
        db.add(next_model)

    await db.flush()
    return next_model, next_period


async def _non_ingredient_dicts_from_source(db: AsyncSession, source_id: UUID) -> dict:
    """Serialized manufacturing / freight / delivered rows from a cost model (carry forward into next period)."""
    manufacturing: list[dict] = []
    m_r = await db.execute(
        select(ManufacturingLineItem).where(ManufacturingLineItem.cost_model_id == source_id)
    )
    for m in m_r.scalars().all():
        manufacturing.append(
            {
                "item": m.item,
                "cost": float(m.cost) if m.cost is not None else None,
                "prior_cost": float(m.prior_cost) if m.prior_cost is not None else None,
                "rate_of_change": float(m.rate_of_change) if m.rate_of_change is not None else None,
            }
        )
    freight: list[dict] = []
    f_r = await db.execute(select(FreightLineItem).where(FreightLineItem.cost_model_id == source_id))
    for f in f_r.scalars().all():
        freight.append(
            {
                "freight_location": f.freight_location,
                "less_than_10000": float(f.less_than_10000) if f.less_than_10000 is not None else None,
                "twenty_thousand": float(f.twenty_thousand) if f.twenty_thousand is not None else None,
                "ftl": float(f.ftl) if f.ftl is not None else None,
                "target_order_bracket": f.target_order_bracket,
                "freight_per_cs": float(f.freight_per_cs) if f.freight_per_cs is not None else None,
            }
        )
    delivered_pricing: list[dict] = []
    d_r = await db.execute(
        select(DeliveredPricingItem).where(DeliveredPricingItem.cost_model_id == source_id)
    )
    for d in d_r.scalars().all():
        delivered_pricing.append(
            {
                "location": d.location,
                "delivered_price_per_cs": float(d.delivered_price_per_cs),
            }
        )
    return {
        "manufacturing": manufacturing,
        "freight": freight,
        "delivered_pricing": delivered_pricing,
    }


@router.post("/{cost_model_id}/upload-next-month", response_model=NextMonthUploadResponse)
async def upload_next_month_cost_model(
    cost_model_id: UUID,
    file: UploadFile = File(...),
    period: Optional[str] = Form(None),
    db: AsyncSession = Depends(get_db),
):
    """
    Upload next-period vendor file: creates a new cost_model row chained from the source
    (previous_cost_model_id) with parent_version_id pointing at the family root.
    """
    log.info(f"Uploading next month cost model for {cost_model_id}")

    result = await db.execute(select(CostModel).where(CostModel.id == cost_model_id))
    cost_model = result.scalar_one_or_none()
    if not cost_model:
        raise NotFoundException("Cost Model", str(cost_model_id))

    if not file.filename.lower().endswith((".xlsx", ".xls", ".csv")):
        raise BadRequestException("Only .xlsx, .xls, or .csv files are supported")

    file_content = await file.read()
    if len(file_content) > 10 * 1024 * 1024:
        raise BadRequestException("File size exceeds 10MB limit")

    next_model, next_period = await _ensure_next_month_model(db, cost_model, period)

    try:
        blob_name, blob_url = azure_blob_service.upload_cost_model(next_model.id, file_content, file.filename)
        next_model.blob_name = blob_name
        next_model.blob_url = blob_url
    except AzureBlobNotConfiguredError as e:
        await db.rollback()
        raise BadRequestException(str(e)) from e

    if not next_model.contract_id:
        await db.rollback()
        raise BadRequestException("Next-month upload requires the parent cost model to have a contract_id")

    try:
        parsed_data = await extract_and_upsert_cost_model_lines(db, next_model.id, file_content, file.filename)
    except ExcelExtractionError as e:
        await db.rollback()
        raise BadRequestException(f"Failed to parse file: {e!s}") from e

    await db.commit()
    await db.refresh(next_model)
    
    return NextMonthUploadResponse(
        cost_model_id=str(next_model.id),
        filename=file.filename,
        status="parsed",
        ingredients_count=len(parsed_data.get("ingredients") or []),
        manufacturing_count=len(parsed_data.get("manufacturing") or []),
        freight_count=len(parsed_data.get("freight") or []),
        message=f"File parsed and next month version created ({next_period}). Ready for validation.",
        parsed_data=parsed_data
    )


@router.post("/{cost_model_id}/manual-next-month-ingredients", response_model=NextMonthUploadResponse)
async def manual_next_month_ingredients(
    cost_model_id: UUID,
    body: ManualNextMonthIngredientsRequest,
    db: AsyncSession = Depends(get_db),
):
    """
    Same workflow as upload-next-month without a file: create/reuse the next-period cost model,
    apply edited ingredients, and copy manufacturing/freight/delivered from the source month.
    """
    result = await db.execute(select(CostModel).where(CostModel.id == cost_model_id))
    cost_model = result.scalar_one_or_none()
    if not cost_model:
        raise NotFoundException("Cost Model", str(cost_model_id))
    if not cost_model.contract_id:
        raise BadRequestException("Manual next-month requires the source cost model to have a contract_id")
    if not body.ingredients:
        raise BadRequestException("At least one ingredient row is required")

    next_model, next_period = await _ensure_next_month_model(db, cost_model, None)
    carry = await _non_ingredient_dicts_from_source(db, cost_model_id)

    ingredients: list[dict] = []
    for row in body.ingredients:
        iname = (row.ingredient_name or "").strip()
        if not iname:
            raise BadRequestException("Each ingredient row must have a name")
        q = row.quantity
        uc = row.unit_cost
        tc = row.total_cost
        if tc is None:
            try:
                qf = float(q) if q is not None else 0.0
                ucf = float(uc) if uc is not None else 0.0
                tc = qf * ucf
            except (TypeError, ValueError):
                tc = 0.0
        ingredients.append(
            {
                "ingredient_name": iname,
                "quantity": q,
                "unit_cost": uc,
                "units_per_case": row.units_per_case,
                "total_cost": tc,
                "unit": row.unit,
                "notes": row.notes,
            }
        )

    parsed = {
        "ingredients": ingredients,
        "manufacturing": carry["manufacturing"],
        "freight": carry["freight"],
        "delivered_pricing": carry["delivered_pricing"],
    }
    try:
        parsed_data = await apply_parsed_cost_model_lines(db, next_model.id, parsed)
    except ValueError as e:
        await db.rollback()
        raise BadRequestException(str(e)) from e

    await business_rules.recalculate_cost_model_totals(db, next_model.id)
    await db.commit()
    await db.refresh(next_model)

    return NextMonthUploadResponse(
        cost_model_id=str(next_model.id),
        filename="manual-edit",
        status="parsed",
        ingredients_count=len(parsed_data.get("ingredients") or []),
        manufacturing_count=len(parsed_data.get("manufacturing") or []),
        freight_count=len(parsed_data.get("freight") or []),
        message=f"Next month version saved from manual edit ({next_period}). Ready for validation.",
        parsed_data=parsed_data,
    )


@router.post("/{cost_model_id}/validate", response_model=ValidationResultResponse)
async def validate_cost_model(
    cost_model_id: UUID,
    payload: ValidationRunRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
):
    """
    Default ``mode=contract``: deterministic validation against contract lines and rules.
    Use ``mode=llm`` for legacy LLM comparison (requires ``next_month_data``).
    Use ``mode=llm_auto`` to run LLM validation on current model using previous_cost_model_id.
    """
    log.info("Starting validation for cost model %s mode=%s", cost_model_id, payload.mode)

    cm_name_row = await db.execute(select(CostModel.name).where(CostModel.id == cost_model_id))
    cm_name_scalar = cm_name_row.scalar_one_or_none()
    cm_display_name = cm_name_scalar if cm_name_scalar else None
    await notify_cost_model_validation_started(db, current_user, cost_model_id, cm_display_name)
    await db.commit()

    mode = (payload.mode or "contract").strip().lower()
    
    # New mode: llm_auto - Run LLM validation on current model using previous month data
    if mode == "llm_auto":
        result = await db.execute(
            select(CostModel).where(CostModel.id == cost_model_id)
        )
        cost_model = result.scalar_one_or_none()
        if not cost_model:
            raise NotFoundException("Cost Model", str(cost_model_id))
        
        # Fetch current model's line items as "next_month_data"
        ingredient_result = await db.execute(
            select(IngredientLineItem).where(IngredientLineItem.cost_model_id == cost_model_id)
        )
        ingredients = ingredient_result.scalars().all()
        
        next_month_data = {
            "ingredients": [
                {
                    "ingredient_name": ing.ingredient_name,
                    "quantity": float(ing.quantity) if ing.quantity else None,
                    "unit_cost": float(ing.unit_cost) if ing.unit_cost else None,
                    "total_cost": float(ing.total_cost) if ing.total_cost else None,
                    "prior_cost": float(ing.prior_cost) if ing.prior_cost else None,
                }
                for ing in ingredients
            ]
        }
        
        # Use previous_cost_model_id for comparison
        previous_cost_model_id = cost_model.previous_cost_model_id
        
        log.info(f"Running LLM auto validation: current={cost_model_id}, previous={previous_cost_model_id}")
        
        # Continue to LLM validation flow below
        mode = "llm"
        payload.next_month_data = next_month_data
        if previous_cost_model_id:
            payload.previous_cost_model_id = str(previous_cost_model_id)
    
    if mode == "contract":
        cm_gate = await db.execute(select(CostModel).where(CostModel.id == cost_model_id))
        cm_row = cm_gate.scalar_one_or_none()
        if not cm_row:
            raise NotFoundException("Cost Model", str(cost_model_id))
        if not cm_row.contract_id:
            raise BadRequestException(
                "This cost model has no linked contract. Validation requires a contract in Active status."
            )
        c_gate = await db.execute(select(Contract).where(Contract.id == cm_row.contract_id))
        contract_row = c_gate.scalar_one_or_none()
        if not contract_row:
            raise BadRequestException("Linked contract could not be loaded.")
        contract_st = (contract_row.status or "").strip()
        if contract_st != "Active":
            title = (contract_row.title or "").strip() or "This contract"
            raise BadRequestException(
                f'Validation cannot run because "{title}" is not Active yet. To validate this cost model, '
                "the contract must be verified and approved so its status becomes Active "
                f"(current status: {contract_st or 'unknown'})."
            )
        try:
            validation_report = await run_contract_validation(db, cost_model_id, reviewer_id=None)
        except ValueError as e:
            raise BadRequestException(str(e)) from e
        await db.commit()
        await db.refresh(validation_report)
        chk_r = await db.execute(
            select(ValidationCheck).where(ValidationCheck.report_id == validation_report.id)
        )
        checks = chk_r.scalars().all()
        deviations = [
            {
                "item_name": c.check_name.split(": ", 1)[-1] if ": " in c.check_name else c.check_name,
                "item_type": c.category,
                "current_value": None,
                "next_month_value": None,
                "deviation_percentage": _variance_string_to_float(c.variance),
                "contract_clause_violated": c.clause_ref,
                "severity": "high" if c.result == "Fail" else "low",
                "explanation": c.explanation,
            }
            for c in checks
        ]
        summary = {
            "total_deviations": validation_report.total_checks,
            "critical_count": 0,
            "high_count": sum(1 for c in checks if c.result == "Fail"),
            "medium_count": 0,
            "low_count": sum(1 for c in checks if c.result == "Pass"),
            "overall_compliance": "compliant" if validation_report.status == "Passed" else "non-compliant",
            "engine": "contract_deterministic",
            "summary_json": validation_report.summary_json,
        }
        await notify_cost_model_validation_completed(
            db, current_user, cost_model_id, cm_display_name, validation_report.status
        )
        return ValidationResultResponse(
            validation_id=str(validation_report.id),
            cost_model_id=str(cost_model_id),
            status=validation_report.status,
            overall_score=validation_report.overall_score,
            total_checks=validation_report.total_checks,
            passed_checks=validation_report.passed_checks,
            discrepancies=validation_report.discrepancies,
            deviations=deviations,
            summary=summary,
            completed_at=validation_report.completed_at.isoformat() if validation_report.completed_at else None,
        )

    if not payload.next_month_data:
        raise BadRequestException("next_month_data is required when mode=llm")

    result = await db.execute(
        select(CostModel).where(CostModel.id == cost_model_id)
    )
    cost_model = result.scalar_one_or_none()
    if not cost_model:
        raise NotFoundException("Cost Model", str(cost_model_id))

    try:
        await assert_previous_cost_model_approved_for_validation(db, cost_model)
    except ValueError as e:
        raise BadRequestException(str(e)) from e

    cost_model.status = "Pending Validation"
    await db.flush()
    
    # Create or update validation report
    report_result = await db.execute(
        select(ValidationReport).where(ValidationReport.cost_model_id == cost_model_id)
    )
    validation_report = report_result.scalar_one_or_none()
    
    if not validation_report:
        validation_report = ValidationReport(
            cost_model_id=cost_model_id,
            cost_model_name=cost_model.name,
            vendor_name=cost_model.vendor_name,
            status="In Progress"
        )
        db.add(validation_report)
        await db.flush()
    else:
        validation_report.status = "In Progress"
        # Delete old checks using explicit query
        old_checks_result = await db.execute(
            select(ValidationCheck).where(ValidationCheck.report_id == validation_report.id)
        )
        old_checks = old_checks_result.scalars().all()
        for check in old_checks:
            await db.delete(check)
        await db.flush()
    
    previous_cost_model_id: Optional[UUID] = None
    if payload.previous_cost_model_id:
        try:
            previous_cost_model_id = UUID(payload.previous_cost_model_id)
        except ValueError:
            raise BadRequestException("Invalid previous_cost_model_id")

    # Run LLM validation
    try:
        validation_results = await cost_model_validation_llm_service.validate_cost_model_against_contract(
            db=db,
            current_cost_model_id=cost_model_id,
            next_month_data=payload.next_month_data,
            previous_cost_model_id=previous_cost_model_id
        )
    except Exception as e:
        log.exception(f"Validation failed: {e}")
        validation_report.status = "Failed"
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Validation failed: {str(e)}"
        )
    
    # Store validation results
    deviations = validation_results.get("deviations", [])
    summary = validation_results.get("summary", {})
    
    # Create validation checks from deviations
    for deviation in deviations:
        check = ValidationCheck(
            report_id=validation_report.id,
            check_name=f"{deviation.get('item_type', 'Unknown').title()}: {deviation.get('item_name', 'Unknown')}",
            category=deviation.get('item_type', 'Unknown'),
            result="Fail" if deviation.get('severity') in ['critical', 'high'] else "Warning",
            expected=str(deviation.get('current_value', '')),
            actual=str(deviation.get('next_month_value', '')),
            variance=_format_deviation_percentage(deviation.get("deviation_percentage", 0)),
            severity=deviation.get('severity', 'medium'),
            clause_ref=deviation.get('contract_clause_violated', ''),
            explanation=deviation.get('explanation', ''),
            completed_at=datetime.now(timezone.utc)
        )
        db.add(check)
    
    # Update validation report summary
    validation_report.total_checks = len(deviations)
    validation_report.discrepancies = summary.get('critical_count', 0) + summary.get('high_count', 0)
    validation_report.passed_checks = validation_report.total_checks - validation_report.discrepancies
    validation_report.overall_score = int((validation_report.passed_checks / validation_report.total_checks * 100) if validation_report.total_checks > 0 else 100)
    validation_report.status = "Failed" if validation_report.discrepancies > 0 else "Passed"
    validation_report.completed_at = datetime.now(timezone.utc)
    
    # Update cost model status based on validation
    if validation_report.status == "Passed":
        cost_model.status = "Validated"
    else:
        cost_model.status = "Rejected"
    
    # Update ingredient line items with LLM reasoning (agent_summary)
    ingredient_result = await db.execute(
        select(IngredientLineItem).where(IngredientLineItem.cost_model_id == cost_model_id)
    )
    ingredients = {ing.ingredient_name: ing for ing in ingredient_result.scalars().all()}
    
    for deviation in deviations:
        item_name = deviation.get('item_name')
        item_type = deviation.get('item_type', '').lower()
        
        if item_type == 'ingredient' and item_name in ingredients:
            ing = ingredients[item_name]
            explanation = deviation.get('explanation', '')
            severity = deviation.get('severity', 'medium')
            contract_clause = deviation.get('contract_clause_violated', '')
            
            summary_parts = []
            if severity:
                summary_parts.append(f"[{severity.upper()}]")
            if explanation:
                summary_parts.append(explanation)
            if contract_clause:
                summary_parts.append(f"Contract ref: {contract_clause}")
            
            ing.agent_summary = ' '.join(summary_parts) if summary_parts else 'No issues detected'
            ing.status = 'Flagged' if severity in ['critical', 'high'] else 'Pending'
    
    # Mark ingredients without deviations as approved
    for ing_name, ing in ingredients.items():
        if not ing.agent_summary:
            ing.agent_summary = 'Compliant with contract terms. No deviations detected.'
            ing.status = 'Approved'
    
    await db.commit()
    await db.refresh(validation_report)
    
    log.info(f"Validation complete: {validation_report.status}, {len(deviations)} deviations found")

    await notify_cost_model_validation_completed(
        db, current_user, cost_model_id, cm_display_name, validation_report.status
    )

    return ValidationResultResponse(
        validation_id=str(validation_report.id),
        cost_model_id=str(cost_model_id),
        status=validation_report.status,
        overall_score=validation_report.overall_score,
        total_checks=validation_report.total_checks,
        passed_checks=validation_report.passed_checks,
        discrepancies=validation_report.discrepancies,
        deviations=deviations,
        summary=summary,
        completed_at=validation_report.completed_at.isoformat() if validation_report.completed_at else None
    )


@router.get("/{cost_model_id}/validation-report", response_model=ValidationResultResponse)
async def get_validation_report(
    cost_model_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """Get validation report for a cost model"""
    result = await db.execute(
        select(ValidationReport).where(ValidationReport.cost_model_id == cost_model_id)
    )
    validation_report = result.scalar_one_or_none()
    
    if not validation_report:
        raise NotFoundException("Validation Report", f"for cost model {cost_model_id}")
    
    # Fetch validation checks
    checks_result = await db.execute(
        select(ValidationCheck).where(ValidationCheck.report_id == validation_report.id)
    )
    checks = checks_result.scalars().all()
    
    # Convert checks to deviations format
    deviations = [
        {
            "item_name": check.check_name.split(": ", 1)[1] if ": " in check.check_name else check.check_name,
            "item_type": check.category,
            "current_value": float(check.expected) if check.expected and check.expected.replace('.', '').isdigit() else None,
            "next_month_value": float(check.actual) if check.actual and check.actual.replace('.', '').isdigit() else None,
            "deviation_percentage": _variance_string_to_float(check.variance),
            "contract_clause_violated": check.clause_ref,
            "severity": check.severity,
            "explanation": check.explanation,
        }
        for check in checks
    ]
    
    sj = validation_report.summary_json if isinstance(validation_report.summary_json, dict) else {}
    summary = {
        "total_deviations": validation_report.total_checks,
        "critical_count": sum(1 for d in deviations if d.get('severity') == 'critical'),
        "high_count": sum(1 for d in deviations if d.get('severity') == 'high'),
        "medium_count": sum(1 for d in deviations if d.get('severity') == 'medium'),
        "low_count": sum(1 for d in deviations if d.get('severity') == 'low'),
        "overall_compliance": "compliant" if validation_report.status == "Passed" else "non-compliant",
        "summary_json": sj,
        "overall_summary": sj.get("overall_summary") if isinstance(sj, dict) else None,
    }
    
    return ValidationResultResponse(
        validation_id=str(validation_report.id),
        cost_model_id=str(cost_model_id),
        status=validation_report.status,
        overall_score=validation_report.overall_score,
        total_checks=validation_report.total_checks,
        passed_checks=validation_report.passed_checks,
        discrepancies=validation_report.discrepancies,
        deviations=deviations,
        summary=summary,
        completed_at=validation_report.completed_at.isoformat() if validation_report.completed_at else None
    )
