from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.activity import PendingAction, Notification
from app.schemas.common import MessageResponse
from app.schemas.dashboard import (
    ActivityResponse,
    CostEfficiencyResponse,
    CostSavingsResponse,
    DashboardInsightsResponse,
    DashboardKpisResponse,
    DashboardResponse,
    KPIResponse,
    MonthlyTrendItem,
    MonthDashboardAnalyticsResponse,
    PendingActionsListResponse,
    YearlyValidationResponse,
    QuickShortcutResponse,
    SidebarBadgesResponse,
    TopVendorSpendResponse,
    ValidationStatusItem,
)
from app.services import dashboard_data
from datetime import datetime, timezone
from sqlalchemy import select
from uuid import UUID

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])


@router.get("", response_model=DashboardResponse)
async def get_dashboard(
    db: AsyncSession = Depends(get_db),
):
    """Full dashboard payload (KPIs, charts, lists, insights). Public for demo / local viewing."""
    return await dashboard_data.build_dashboard(db)


@router.get("/kpis", response_model=DashboardKpisResponse)
async def get_dashboard_kpis(
    db: AsyncSession = Depends(get_db),
):
    """Aggregated KPI counts, 6‑month trends, month‑over‑month % change."""
    return await dashboard_data.build_dashboard_kpis_response(db)


@router.get("/validation-status", response_model=List[ValidationStatusItem])
async def get_validation_status(
    db: AsyncSession = Depends(get_db),
):
    return await dashboard_data.build_validation_status(db)


@router.get("/monthly-trends", response_model=List[MonthlyTrendItem])
async def get_monthly_trends(
    db: AsyncSession = Depends(get_db),
    months: int = Query(default=6, ge=1, le=24),
):
    return await dashboard_data.build_monthly_trends(db, months)


@router.get("/month-analytics", response_model=MonthDashboardAnalyticsResponse)
async def get_month_dashboard_analytics(
    db: AsyncSession = Depends(get_db),
    month: Optional[int] = Query(default=None, ge=1, le=12, description="Calendar month 1–12; default UTC now"),
    year: Optional[int] = Query(default=None, ge=2000, le=2100, description="Year; default UTC now"),
):
    """Pie (4 status buckets) + bar charts for cost_models.period = Mon-YYYY."""
    now = datetime.now(timezone.utc)
    m = month if month is not None else now.month
    y = year if year is not None else now.year
    return await dashboard_data.build_month_dashboard_analytics(db, month=m, year=y)


@router.get("/yearly-validation", response_model=YearlyValidationResponse)
async def get_yearly_validation(
    db: AsyncSession = Depends(get_db),
    year: int = Query(..., ge=2000, le=2100, description="Calendar year for cost_models.period (Mon-YYYY)"),
):
    """Monthly PASSED / FLAGGED / PENDING counts from ingredient + manufacturing line items."""
    return await dashboard_data.build_yearly_validation(db, year)


@router.get("/cost-efficiency", response_model=CostEfficiencyResponse)
async def get_cost_efficiency(
    db: AsyncSession = Depends(get_db),
    month: str = Query(
        ...,
        description="Month label (first 3 letters), e.g. Jan or January",
        examples=["Jan"],
    ),
    year: int = Query(..., ge=2000, le=2100, description="Calendar year"),
):
    """Aggregate products.target_cost vs unit_cost JSON; missing period uses nearest prior month in JSON."""
    try:
        return await dashboard_data.build_cost_efficiency(db, month, year)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


@router.get("/quick-shortcuts", response_model=List[QuickShortcutResponse])
async def get_quick_shortcuts():
    return dashboard_data.build_quick_shortcuts()


@router.get("/cost-savings", response_model=List[CostSavingsResponse])
async def get_cost_savings():
    return dashboard_data.build_cost_savings()


@router.get("/top-vendors", response_model=List[TopVendorSpendResponse])
async def get_top_vendors(
    db: AsyncSession = Depends(get_db),
    month: Optional[str] = Query(
        default=None,
        description="Month prefix e.g. Jan (with year); omit both for UTC current month",
    ),
    year: Optional[int] = Query(default=None, ge=2000, le=2100),
    limit: int = Query(default=5, ge=1, le=50),
):
    """Top vendors by BOM spend for the selected ``Mon-YYYY`` only (exact JSON keys; no other months)."""
    if (month is None) ^ (year is None):
        raise HTTPException(
            status_code=422,
            detail="Provide both month and year, or omit both to use the current month",
        )
    try:
        return await dashboard_data.build_top_vendors(db, limit=limit, month=month, year=year)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e


@router.get("/pending-actions", response_model=PendingActionsListResponse)
async def get_pending_actions(
    db: AsyncSession = Depends(get_db),
    limit: int = Query(default=10, ge=1, le=100),
):
    return await dashboard_data.build_pending_actions(db, limit)


@router.get("/recent-activity", response_model=List[ActivityResponse])
async def get_recent_activity(
    db: AsyncSession = Depends(get_db),
    limit: int = Query(default=50, ge=1, le=100),
    entity_type: str | None = Query(
        default=None,
        description="Filter by activity_logs.entity_type (e.g. contract for contract agent).",
    ),
):
    return await dashboard_data.build_recent_activity(db, limit, entity_type=entity_type)


@router.get("/insights", response_model=DashboardInsightsResponse)
async def get_dashboard_insights(
    db: AsyncSession = Depends(get_db),
):
    return await dashboard_data.build_insights(db)


@router.get("/sidebar-badges", response_model=SidebarBadgesResponse)
async def get_sidebar_badges(db: AsyncSession = Depends(get_db)):
    """Badge counts for sidebar navigation items."""
    return await dashboard_data.build_sidebar_badges(db)


@router.get("/badges", response_model=SidebarBadgesResponse)
async def get_sidebar_badges_alias(db: AsyncSession = Depends(get_db)):
    """Alias for sidebar-badges (frontend compatibility)."""
    return await dashboard_data.build_sidebar_badges(db)


# ─── Notifications ────────────────────────────────────────────────


@router.get("/notifications", response_model=List[dict])
async def get_notifications(
    db: AsyncSession = Depends(get_db),
):
    """Recent notifications (all users — demo / unauthenticated header)."""
    result = await db.execute(
        select(Notification).order_by(Notification.created_at.desc()).limit(20)
    )
    notifications = result.scalars().all()
    return [
        {
            "id": str(n.id),
            "type": n.type,
            "title": n.title,
            "message": n.message,
            "path": n.path,
            "is_read": n.is_read,
            "created_at": n.created_at.isoformat(),
        }
        for n in notifications
    ]


@router.patch("/notifications/{notification_id}/read", response_model=MessageResponse)
async def mark_notification_read(
    notification_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """Mark a notification as read (demo — no user scope)."""
    result = await db.execute(select(Notification).where(Notification.id == notification_id))
    notification = result.scalar_one_or_none()
    if not notification:
        return MessageResponse(message="Notification not found")

    notification.is_read = True
    notification.read_at = datetime.now(timezone.utc)
    await db.flush()
    return MessageResponse(message="Notification marked as read")


@router.post("/notifications/mark-all-read", response_model=MessageResponse)
async def mark_all_notifications_read(
    db: AsyncSession = Depends(get_db),
):
    """Mark all unread notifications as read (demo)."""
    result = await db.execute(select(Notification).where(Notification.is_read == False))
    for n in result.scalars().all():
        n.is_read = True
        n.read_at = datetime.now(timezone.utc)

    await db.flush()
    return MessageResponse(message="All notifications marked as read")


# ─── Pending Actions ──────────────────────────────────────────────


@router.patch("/actions/{action_id}/complete", response_model=MessageResponse)
async def complete_action(
    action_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """Mark a pending action as completed."""
    result = await db.execute(select(PendingAction).where(PendingAction.id == action_id))
    action = result.scalar_one_or_none()
    if not action:
        return MessageResponse(message="Action not found")

    action.status = "completed"
    action.progress = 100
    action.completed_at = datetime.now(timezone.utc)
    await db.flush()
    return MessageResponse(message=f"Action '{action.title}' completed")
