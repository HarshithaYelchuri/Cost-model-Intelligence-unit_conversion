from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from typing import Optional, List
from uuid import UUID
from datetime import datetime, timezone

from app.database import get_db
from app.models.user import User
from app.models.system import SystemMetric, SystemAlert, JobLog
from app.schemas.system import SystemMetricResponse, SystemAlertResponse, SystemAlertResolve, JobLogResponse
from app.schemas.common import MessageResponse
from app.core.exceptions import NotFoundException
from app.api.deps import get_current_user
from app.services.azure_blob_storage import azure_blob_service
from app.services.azure_document_intelligence import azure_document_intelligence
from app.services.azure_openai_service import azure_openai_service

router = APIRouter(prefix="/system", tags=["System"])


@router.get("/integration-status")
async def integration_status():
    """
    Reports whether Azure-related env is present (not a live call to Azure).
    Use after upload errors to see if Blob, Document Intelligence, and OpenAI are configured.
    """
    blob = azure_blob_service.is_configured()
    di = azure_document_intelligence.is_configured()
    oai = azure_openai_service.is_configured()
    return {
        "azure_blob_storage_configured": blob,
        "azure_document_intelligence_configured": di,
        "azure_openai_configured": oai,
        "contract_extraction_fully_configured": blob and di and oai,
        "document_intelligence_client": "azure-ai-documentintelligence (REST /documentintelligence)",
    }


# ─── System Metrics ───────────────────────────────────────────────

@router.get("/metrics", response_model=List[SystemMetricResponse])
async def list_system_metrics(db: AsyncSession = Depends(get_db)):
    """Get current system metrics."""
    result = await db.execute(select(SystemMetric).order_by(SystemMetric.metric_name))
    return [SystemMetricResponse.model_validate(m) for m in result.scalars().all()]


# ─── System Alerts ────────────────────────────────────────────────

@router.get("/alerts", response_model=List[SystemAlertResponse])
async def list_system_alerts(
    resolved: Optional[bool] = None,
    type: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
):
    """List system alerts with optional filters."""
    query = select(SystemAlert)
    if resolved is not None:
        query = query.where(SystemAlert.resolved == resolved)
    if type:
        query = query.where(SystemAlert.type == type)

    result = await db.execute(query.order_by(SystemAlert.created_at.desc()))
    return [SystemAlertResponse.model_validate(a) for a in result.scalars().all()]


@router.patch("/alerts/{alert_id}", response_model=SystemAlertResponse)
async def resolve_alert(
    alert_id: UUID,
    body: SystemAlertResolve,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Resolve or unresolve a system alert."""
    result = await db.execute(select(SystemAlert).where(SystemAlert.id == alert_id))
    alert = result.scalar_one_or_none()
    if not alert:
        raise NotFoundException("System Alert", str(alert_id))

    alert.resolved = body.resolved
    if body.resolved:
        alert.resolved_at = datetime.now(timezone.utc)
        alert.resolved_by = current_user.id
    else:
        alert.resolved_at = None
        alert.resolved_by = None

    await db.flush()
    await db.refresh(alert)
    return SystemAlertResponse.model_validate(alert)


# ─── Job Logs ─────────────────────────────────────────────────────

@router.get("/jobs", response_model=List[JobLogResponse])
async def list_job_logs(
    status: Optional[str] = None,
    type: Optional[str] = None,
    limit: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
):
    """List background job logs."""
    query = select(JobLog)
    if status:
        query = query.where(JobLog.status == status)
    if type:
        query = query.where(JobLog.type == type)

    result = await db.execute(query.order_by(JobLog.start_time.desc()).limit(limit))
    return [JobLogResponse.model_validate(j) for j in result.scalars().all()]


@router.get("/jobs/{job_id}", response_model=JobLogResponse)
async def get_job_log(job_id: UUID, db: AsyncSession = Depends(get_db)):
    """Get a specific job log."""
    result = await db.execute(select(JobLog).where(JobLog.id == job_id))
    job = result.scalar_one_or_none()
    if not job:
        raise NotFoundException("Job Log", str(job_id))
    return JobLogResponse.model_validate(job)
