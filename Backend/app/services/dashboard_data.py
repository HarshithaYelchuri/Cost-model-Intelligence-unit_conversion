"""Aggregates for dashboard widgets (cost models, validations, vendors, activity)."""

from __future__ import annotations

from calendar import month_abbr
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Sequence, Tuple
import re
import uuid

from dateutil.relativedelta import relativedelta
from sqlalchemy import Integer, case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.activity import ActivityLog
from app.models.contract import Contract
from app.models.cost_model import CostModel, IngredientLineItem, ManufacturingLineItem
from app.models.ingredient import Ingredient, IngredientVendorSource
from app.models.product import BOMItem, Product
from app.models.validation import ValidationCheck, ValidationReport
from app.models.vendor import Vendor
from app.schemas.dashboard import (
    ActivityResponse,
    CostEfficiencyResponse,
    CostModelStatusSlice,
    CostSavingsResponse,
    DashboardInsightsResponse,
    DashboardKpisPercentageChange,
    DashboardKpisResponse,
    DashboardKpisTrends,
    DashboardResponse,
    IngredientValidationByModelRow,
    KPIResponse,
    MonthlyTrendItem,
    MonthDashboardAnalyticsResponse,
    PendingActionResponse,
    PendingActionsListResponse,
    YearlyValidationMonthRow,
    YearlyValidationResponse,
    QuickShortcutResponse,
    SidebarBadgesResponse,
    TopVendorSpendResponse,
    TrendMonthPoint,
    ValidationStatusItem,
)

_CM_PENDING = (
    "Draft",
    "Pending Validation",
    "UPLOADED",
    "EXTRACTED",
    "PENDING",
    "PENDING_REVIEW",
)

ICON_PACKAGE = "package"

# Frontend icon keys (DashboardPage kpiIconMap)
ICON_CLOCK = "clock"
ICON_CHECK = "check-circle"
ICON_ALERT = "alert-triangle"
ICON_TIMER = "timer"

# Donut colors aligned with Frontend mock (dashboard.ts)
_STATUS_COLORS = {
    "Passed": "#86EFAC",
    "Failed": "#FCA5A5",
    "Pending": "#FCD34D",
    "In Progress": "#93C5FD",
}

# Static shortcuts / savings (no ER table yet; documented in dashboard plan)
DEFAULT_QUICK_SHORTCUTS: List[QuickShortcutResponse] = [
    QuickShortcutResponse(
        id="qs1",
        label="Upload Model",
        description="Import new cost model",
        icon="upload",
        path="/cost-models/upload",
        color="#A5B4FC",
    ),
    QuickShortcutResponse(
        id="qs2",
        label="Add Vendor",
        description="Register a new vendor",
        icon="building",
        path="/vendors/new",
        color="#5EEAD4",
    ),
    QuickShortcutResponse(
        id="qs3",
        label="Add Product",
        description="Create a new product",
        icon="package",
        path="/products/new",
        color="#C4B5FD",
    ),
    QuickShortcutResponse(
        id="qs4",
        label="Validation",
        description="Cost model validations",
        icon="shield",
        path="/validation",
        color="#FCD34D",
    ),
]

DEFAULT_COST_SAVINGS: List[CostSavingsResponse] = [
    CostSavingsResponse(
        label="Q1 Negotiation Savings",
        current=340_000,
        target=500_000,
        unit="USD",
        color="#A5B4FC",
    ),
    CostSavingsResponse(
        label="Waste Reduction",
        current=128_000,
        target=200_000,
        unit="USD",
        color="#5EEAD4",
    ),
    CostSavingsResponse(
        label="Supplier Consolidation",
        current=89_000,
        target=150_000,
        unit="USD",
        color="#C4B5FD",
    ),
]


def _now_utc() -> datetime:
    return datetime.now(timezone.utc)


def _month_start(d: datetime) -> datetime:
    return datetime(d.year, d.month, 1, tzinfo=timezone.utc)


def _month_windows(n: int, now: datetime | None = None) -> List[Tuple[datetime, datetime]]:
    """Last n calendar months as (start, end) UTC, oldest first."""
    now = now or _now_utc()
    end_this = _month_start(now) + relativedelta(months=1)
    first = end_this - relativedelta(months=n)
    windows: List[Tuple[datetime, datetime]] = []
    cur = first
    for _ in range(n):
        nxt = cur + relativedelta(months=1)
        windows.append((cur, nxt))
        cur = nxt
    return windows


def _pct_change(current: float, previous: float) -> float:
    if previous == 0:
        return round(100.0 if current else 0.0, 1)
    return round((current - previous) / previous * 100, 1)


async def _count_cm(
    db: AsyncSession,
    *conditions,
) -> int:
    q = select(func.count()).select_from(CostModel).where(
        CostModel.deleted_at.is_(None),
        *conditions,
    )
    return (await db.execute(q)).scalar() or 0


async def _count_vr(db: AsyncSession, *conditions) -> int:
    q = select(func.count()).select_from(ValidationReport).where(*conditions)
    return (await db.execute(q)).scalar() or 0


async def _count_vc_fail_between(db: AsyncSession, start: datetime, end: datetime) -> int:
    q = (
        select(func.count())
        .select_from(ValidationCheck)
        .where(
            ValidationCheck.result == "Fail",
            ValidationCheck.created_at >= start,
            ValidationCheck.created_at < end,
        )
    )
    return (await db.execute(q)).scalar() or 0


async def _count_vc_fail_total(db: AsyncSession) -> int:
    q = select(func.count()).select_from(ValidationCheck).where(ValidationCheck.result == "Fail")
    return (await db.execute(q)).scalar() or 0


# --- Dashboard KPI card semantics (cost_models.status + ingredient_line_items.validation_status) ---

def _cm_status_lower_expr():
    return func.lower(func.trim(func.coalesce(CostModel.status, "")))


_CM_KPI_PENDING = _cm_status_lower_expr() == "pending"
_CM_KPI_APPROVED = _cm_status_lower_expr() == "approved"


async def _count_ili_flagged_validation(db: AsyncSession) -> int:
    """Ingredient lines with validation_status = flagged (case-insensitive); parent cost model not soft-deleted."""
    q = (
        select(func.count())
        .select_from(IngredientLineItem)
        .join(CostModel, IngredientLineItem.cost_model_id == CostModel.id)
        .where(
            CostModel.deleted_at.is_(None),
            IngredientLineItem.validation_status.isnot(None),
            func.lower(IngredientLineItem.validation_status) == "flagged",
        )
    )
    return (await db.execute(q)).scalar() or 0


async def _count_ili_flagged_validation_between(db: AsyncSession, start: datetime, end: datetime) -> int:
    """New / counted in window by ingredient line created_at (for trends and MoM)."""
    q = (
        select(func.count())
        .select_from(IngredientLineItem)
        .join(CostModel, IngredientLineItem.cost_model_id == CostModel.id)
        .where(
            CostModel.deleted_at.is_(None),
            IngredientLineItem.validation_status.isnot(None),
            func.lower(IngredientLineItem.validation_status) == "flagged",
            IngredientLineItem.created_at >= start,
            IngredientLineItem.created_at < end,
        )
    )
    return (await db.execute(q)).scalar() or 0


def _pct_change_int(current: int, previous: int) -> int | None:
    if previous > 0:
        return int(round((current - previous) / previous * 100))
    if current > 0:
        return 100
    return None


def _month_key(start: datetime) -> str:
    return f"{start.year:04d}-{start.month:02d}"


_APPROVED_STATUSES = ("APPROVED", "Approved")


async def build_dashboard_kpis_response(db: AsyncSession) -> DashboardKpisResponse:
    """Real KPI counts, 6‑month trends, MoM % (upload / approval / check timestamps)."""
    now = _now_utc()
    windows = _month_windows(6, now)
    this_start, this_end = windows[-1]
    prev_start, prev_end = windows[-2]

    trend_total: List[TrendMonthPoint] = []
    trend_pending: List[TrendMonthPoint] = []
    trend_approved: List[TrendMonthPoint] = []
    trend_flagged: List[TrendMonthPoint] = []

    for w_start, w_end in windows:
        mk = _month_key(w_start)
        trend_total.append(
            TrendMonthPoint(
                month=mk,
                value=int(
                    await _count_cm(
                        db,
                        CostModel.uploaded_at >= w_start,
                        CostModel.uploaded_at < w_end,
                    )
                ),
            )
        )
        trend_pending.append(
            TrendMonthPoint(
                month=mk,
                value=int(
                    await _count_cm(
                        db,
                        _CM_KPI_PENDING,
                        CostModel.uploaded_at >= w_start,
                        CostModel.uploaded_at < w_end,
                    )
                ),
            )
        )
        trend_approved.append(
            TrendMonthPoint(
                month=mk,
                value=int(
                    await _count_cm(
                        db,
                        _CM_KPI_APPROVED,
                        CostModel.approved_at.isnot(None),
                        CostModel.approved_at >= w_start,
                        CostModel.approved_at < w_end,
                    )
                ),
            )
        )
        trend_flagged.append(
            TrendMonthPoint(
                month=mk,
                value=int(await _count_ili_flagged_validation_between(db, w_start, w_end)),
            )
        )

    total_all = int(await _count_cm(db))
    pending_all = int(await _count_cm(db, _CM_KPI_PENDING))
    approved_all = int(await _count_cm(db, _CM_KPI_APPROVED))
    flagged_all = int(await _count_ili_flagged_validation(db))

    cur_uploads = int(
        await _count_cm(
            db,
            CostModel.uploaded_at >= this_start,
            CostModel.uploaded_at < this_end,
        )
    )
    prev_uploads = int(
        await _count_cm(
            db,
            CostModel.uploaded_at >= prev_start,
            CostModel.uploaded_at < prev_end,
        )
    )
    cur_pending_m = int(
        await _count_cm(
            db,
            _CM_KPI_PENDING,
            CostModel.uploaded_at >= this_start,
            CostModel.uploaded_at < this_end,
        )
    )
    prev_pending_m = int(
        await _count_cm(
            db,
            _CM_KPI_PENDING,
            CostModel.uploaded_at >= prev_start,
            CostModel.uploaded_at < prev_end,
        )
    )
    cur_appr = int(
        await _count_cm(
            db,
            _CM_KPI_APPROVED,
            CostModel.approved_at.isnot(None),
            CostModel.approved_at >= this_start,
            CostModel.approved_at < this_end,
        )
    )
    prev_appr = int(
        await _count_cm(
            db,
            _CM_KPI_APPROVED,
            CostModel.approved_at.isnot(None),
            CostModel.approved_at >= prev_start,
            CostModel.approved_at < prev_end,
        )
    )
    cur_fail = int(await _count_ili_flagged_validation_between(db, this_start, this_end))
    prev_fail = int(await _count_ili_flagged_validation_between(db, prev_start, prev_end))

    pct = DashboardKpisPercentageChange(
        total_models=_pct_change_int(cur_uploads, prev_uploads),
        pending_models=_pct_change_int(cur_pending_m, prev_pending_m),
        approved_models=_pct_change_int(cur_appr, prev_appr),
        flagged_issues=_pct_change_int(cur_fail, prev_fail),
    )

    return DashboardKpisResponse(
        total_models=total_all,
        pending_models=pending_all,
        approved_models=approved_all,
        flagged_issues=flagged_all,
        trends=DashboardKpisTrends(
            total_models=trend_total,
            pending_models=trend_pending,
            approved_models=trend_approved,
            flagged_issues=trend_flagged,
        ),
        percentage_change=pct,
    )


def _dashboard_kpis_to_legacy_kpis(resp: DashboardKpisResponse) -> List[KPIResponse]:
    """Backward compatibility for GET /dashboard bundle."""

    def _spark(points: List[TrendMonthPoint]) -> List[float]:
        return [float(p.value) for p in points]

    def _ch(field: str) -> float:
        v = getattr(resp.percentage_change, field, None)
        return float(v) if v is not None else 0.0

    return [
        KPIResponse(
            label="Total Cost Models",
            value=str(resp.total_models),
            change=_ch("total_models"),
            change_label="System growth",
            icon=ICON_PACKAGE,
            path="/cost-models",
            sparkline=_spark(resp.trends.total_models),
        ),
        KPIResponse(
            label="Pending Cost Models",
            value=str(resp.pending_models),
            change=_ch("pending_models"),
            change_label="Backlog status",
            icon=ICON_CLOCK,
            path="/cost-models",
            sparkline=_spark(resp.trends.pending_models),
        ),
        KPIResponse(
            label="Approved Cost Models",
            value=str(resp.approved_models),
            change=_ch("approved_models"),
            change_label="Completed models",
            icon=ICON_CHECK,
            path="/cost-models",
            sparkline=_spark(resp.trends.approved_models),
        ),
        KPIResponse(
            label="Flagged Issues",
            value=str(resp.flagged_issues),
            change=_ch("flagged_issues"),
            change_label="Validation risks",
            icon=ICON_ALERT,
            path="/validation",
            sparkline=_spark(resp.trends.flagged_issues),
        ),
    ]


async def _sparkline_pending_by_upload_month(db: AsyncSession, windows: Sequence[Tuple[datetime, datetime]]) -> List[float]:
    series: List[float] = []
    for start, end in windows:
        c = await _count_cm(
            db,
            CostModel.uploaded_at >= start,
            CostModel.uploaded_at < end,
            CostModel.status.in_(_CM_PENDING),
        )
        series.append(float(c))
    return series


async def _sparkline_approved_by_month(db: AsyncSession, windows: Sequence[Tuple[datetime, datetime]]) -> List[float]:
    series: List[float] = []
    for start, end in windows:
        c = await _count_cm(
            db,
            CostModel.approved_at.isnot(None),
            CostModel.approved_at >= start,
            CostModel.approved_at < end,
            CostModel.status == "Approved",
        )
        series.append(float(c))
    return series


async def _sparkline_flagged_by_month(db: AsyncSession, windows: Sequence[Tuple[datetime, datetime]]) -> List[float]:
    series: List[float] = []
    for start, end in windows:
        failed_vr = await _count_vr(
            db,
            ValidationReport.status == "Failed",
            ValidationReport.created_at >= start,
            ValidationReport.created_at < end,
        )
        rejected_cm = await _count_cm(
            db,
            CostModel.status == "Rejected",
            CostModel.rejected_at.isnot(None),
            CostModel.rejected_at >= start,
            CostModel.rejected_at < end,
        )
        series.append(float(failed_vr + rejected_cm))
    return series


async def _sparkline_avg_validation_days(db: AsyncSession, windows: Sequence[Tuple[datetime, datetime]]) -> List[float]:
    series: List[float] = []
    for start, end in windows:
        q = select(
            func.avg(
                (
                    func.extract("epoch", ValidationReport.completed_at)
                    - func.extract("epoch", ValidationReport.created_at)
                )
                / 86400.0
            )
        ).where(
            ValidationReport.completed_at.isnot(None),
            ValidationReport.completed_at >= start,
            ValidationReport.completed_at < end,
        )
        val = (await db.execute(q)).scalar()
        series.append(round(float(val or 0.0), 2))
    return series


async def build_kpis(db: AsyncSession) -> List[KPIResponse]:
    """Legacy list shape for `GET /dashboard` — same four cards as `/dashboard/kpis`."""
    api = await build_dashboard_kpis_response(db)
    return _dashboard_kpis_to_legacy_kpis(api)


async def build_validation_status(db: AsyncSession) -> List[ValidationStatusItem]:
    items: List[ValidationStatusItem] = []
    for status in ("Passed", "Failed", "Pending", "In Progress"):
        c = await _count_vr(db, ValidationReport.status == status)
        items.append(
            ValidationStatusItem(
                label=status,
                value=int(c),
                color=_STATUS_COLORS.get(status, "#94A3B8"),
            )
        )
    return items


async def build_monthly_trends(db: AsyncSession, months: int = 6) -> List[MonthlyTrendItem]:
    now = _now_utc()
    windows = _month_windows(months, now)
    start_cut = windows[0][0]

    bucket = func.date_trunc("month", ValidationReport.created_at)
    stmt = (
        select(
            bucket.label("bucket"),
            func.sum(case((ValidationReport.status == "Passed", 1), else_=0)).label("approved"),
            func.sum(case((ValidationReport.status == "Failed", 1), else_=0)).label("rejected"),
            func.sum(
                case(
                    (ValidationReport.status.in_(("Pending", "In Progress")), 1),
                    else_=0,
                )
            ).label("pending"),
        )
        .where(ValidationReport.created_at >= start_cut)
        .group_by(bucket)
        .order_by(bucket)
    )
    rows = (await db.execute(stmt)).all()
    by_key = {}
    for row in rows:
        b = row.bucket
        if b is None:
            continue
        if hasattr(b, "astimezone"):
            bdt = b.astimezone(timezone.utc)
        else:
            bdt = b
        key = f"{bdt.year:04d}-{bdt.month:02d}"
        by_key[key] = {
            "approved": int(row.approved or 0),
            "rejected": int(row.rejected or 0),
            "pending": int(row.pending or 0),
        }

    out: List[MonthlyTrendItem] = []
    for start, _end in windows:
        key = f"{start.year:04d}-{start.month:02d}"
        cell = by_key.get(key, {"approved": 0, "rejected": 0, "pending": 0})
        mon = month_abbr[start.month]
        out.append(
            MonthlyTrendItem(
                month=mon,
                approved=cell["approved"],
                rejected=cell["rejected"],
                pending=cell["pending"],
            )
        )
    return out


DASHBOARD_PIE_BUCKETS_ORDERED: Tuple[str, ...] = (
    "Pending",
    "Extracted",
    "Validated",
    "Approved",
)


def _bucket_cost_model_status_for_pie(raw: str | None) -> str | None:
    if raw is None:
        return None
    s = str(raw).strip()
    if s in ("PENDING", "Pending Validation", "UPLOADED", "Draft"):
        return "Pending"
    if s == "EXTRACTED":
        return "Extracted"
    if s in ("VALIDATED", "Validated"):
        return "Validated"
    if s in ("APPROVED", "Approved"):
        return "Approved"
    return None


def _period_label_for(year: int, month: int) -> str:
    return date(year, month, 1).strftime("%b-%Y")


async def build_month_dashboard_analytics(
    db: AsyncSession, month: int, year: int
) -> MonthDashboardAnalyticsResponse:
    """Pie: four buckets by cost_models.period (%b-%Y). Bar: ili counts (join cost_models)."""
    month = max(1, min(12, int(month)))
    year = max(2000, min(2100, int(year)))
    period_label = _period_label_for(year, month)
    mon_abbr = date(year, month, 1).strftime("%b")
    month_display = f"{mon_abbr} {year}"
    month_prefix = mon_abbr[:3].lower()

    period_ok = (
        CostModel.period.isnot(None),
        func.coalesce(func.trim(CostModel.period), "") != "",
        func.lower(func.trim(CostModel.period)) == period_label.lower(),
    )

    pie_stmt = (
        select(CostModel.status, func.count())
                .where(
                    CostModel.deleted_at.is_(None),
            *period_ok,
        )
        .group_by(CostModel.status)
        .order_by(func.count().desc())
    )
    pie_rows = (await db.execute(pie_stmt)).all()
    counts: Dict[str, int] = {b: 0 for b in DASHBOARD_PIE_BUCKETS_ORDERED}
    for r in pie_rows:
        st_raw = r[0]
        c = int(r[1] or 0)
        bucket = _bucket_cost_model_status_for_pie(st_raw if st_raw is not None else None)
        if bucket is not None:
            counts[bucket] += c

    cost_model_status: List[CostModelStatusSlice] = [
        CostModelStatusSlice(status=b, count=counts[b]) for b in DASHBOARD_PIE_BUCKETS_ORDERED
    ]

    passed_sum = func.sum(case((IngredientLineItem.validation_status == "PASSED", 1), else_=0))
    flagged_sum = func.sum(case((IngredientLineItem.validation_status == "FLAGGED", 1), else_=0))
    pending_sum = func.sum(
        case(
            (
                or_(
                    IngredientLineItem.validation_status.in_(("PENDING", "UNMATCHED")),
                    IngredientLineItem.validation_status.is_(None),
                ),
                1,
            ),
            else_=0,
        )
    )

    bar_stmt = (
        select(
            IngredientLineItem.cost_model_id,
            CostModel.name.label("cost_model_name"),
            passed_sum.label("passed"),
            flagged_sum.label("flagged"),
            pending_sum.label("pending"),
        )
        .select_from(IngredientLineItem)
        .join(CostModel, IngredientLineItem.cost_model_id == CostModel.id)
                .where(
                    CostModel.deleted_at.is_(None),
            *period_ok,
        )
        .group_by(IngredientLineItem.cost_model_id, CostModel.name)
        .order_by(CostModel.name.asc().nulls_last(), IngredientLineItem.cost_model_id)
    )
    bar_rows = (await db.execute(bar_stmt)).all()
    ingredient_validation_by_model: List[IngredientValidationByModelRow] = []
    for row in bar_rows:
        m = row._mapping
        ingredient_validation_by_model.append(
            IngredientValidationByModelRow(
                cost_model_id=m["cost_model_id"],
                cost_model_name=m.get("cost_model_name"),
                passed=int(m["passed"] or 0),
                flagged=int(m["flagged"] or 0),
                pending=int(m["pending"] or 0),
            )
        )

    return MonthDashboardAnalyticsResponse(
        year=year,
        month=month,
        period_label=period_label,
        month_input=period_label,
        month_prefix=month_prefix,
        month_display=month_display,
        cost_model_status=cost_model_status,
        ingredient_validation_by_model=ingredient_validation_by_model,
    )


async def build_yearly_validation(db: AsyncSession, year: int) -> YearlyValidationResponse:
    """Aggregate PASSED / FLAGGED / PENDING from ingredient + manufacturing line items by calendar month.

    Period is read from ``cost_models.period`` (``Mon-YYYY``). Month key = first 3 letters (case-insensitive);
    year = last 4 digits, compared to ``year``.
    """
    year = max(2000, min(2100, int(year)))
    mon_prefix = func.lower(func.substr(func.trim(CostModel.period), 1, 3))
    year_part = func.cast(func.right(func.trim(CostModel.period), 4), Integer)
    period_ok = (
        CostModel.period.isnot(None),
        func.length(func.trim(CostModel.period)) >= 8,
        year_part == year,
    )

    passed_ili = func.sum(case((IngredientLineItem.validation_status == "PASSED", 1), else_=0))
    flagged_ili = func.sum(case((IngredientLineItem.validation_status == "FLAGGED", 1), else_=0))
    pending_ili = func.sum(
        case(
            (
                or_(
                    IngredientLineItem.validation_status.in_(("PENDING", "UNMATCHED")),
                    IngredientLineItem.validation_status.is_(None),
                ),
                1,
            ),
            else_=0,
        )
    )
    stmt_ili = (
        select(mon_prefix.label("mp"), passed_ili.label("passed"), flagged_ili.label("flagged"), pending_ili.label("pending"))
        .select_from(IngredientLineItem)
        .join(CostModel, IngredientLineItem.cost_model_id == CostModel.id)
        .where(CostModel.deleted_at.is_(None), *period_ok)
        .group_by(mon_prefix)
    )

    passed_mli = func.sum(case((ManufacturingLineItem.validation_status == "PASSED", 1), else_=0))
    flagged_mli = func.sum(case((ManufacturingLineItem.validation_status == "FLAGGED", 1), else_=0))
    pending_mli = func.sum(
        case(
            (
                or_(
                    ManufacturingLineItem.validation_status.in_(("PENDING", "UNMATCHED")),
                    ManufacturingLineItem.validation_status.is_(None),
                ),
                1,
            ),
            else_=0,
        )
    )
    stmt_mli = (
        select(mon_prefix.label("mp"), passed_mli.label("passed"), flagged_mli.label("flagged"), pending_mli.label("pending"))
        .select_from(ManufacturingLineItem)
        .join(CostModel, ManufacturingLineItem.cost_model_id == CostModel.id)
        .where(CostModel.deleted_at.is_(None), *period_ok)
        .group_by(mon_prefix)
    )

    merged: Dict[str, Dict[str, int]] = {}

    def _merge_rows(rows) -> None:
        for row in rows:
            m = row._mapping
            mp = m.get("mp")
            if not mp:
                continue
            mp = str(mp).strip().lower()
            if mp not in merged:
                merged[mp] = {"passed": 0, "flagged": 0, "pending": 0}
            merged[mp]["passed"] += int(m["passed"] or 0)
            merged[mp]["flagged"] += int(m["flagged"] or 0)
            merged[mp]["pending"] += int(m["pending"] or 0)

    _merge_rows((await db.execute(stmt_ili)).all())
    _merge_rows((await db.execute(stmt_mli)).all())

    months_out: List[YearlyValidationMonthRow] = []
    for mi in range(1, 13):
        label = month_abbr[mi]
        key = label[:3].lower()
        cell = merged.get(key, {"passed": 0, "flagged": 0, "pending": 0})
        months_out.append(
            YearlyValidationMonthRow(
                month=label,
                month_index=mi,
                passed=cell["passed"],
                flagged=cell["flagged"],
                pending=cell["pending"],
            )
        )

    return YearlyValidationResponse(year=year, months=months_out)


def _canonical_period_from_month_year(month_str: str, year: int) -> tuple[int, str]:
    """Returns (month 1–12, ``Jan-YYYY`` key). Month: first 3 letters, case-insensitive."""
    if year < 2000 or year > 2100:
        raise ValueError("Year out of range")
    mon_prefix = (month_str or "").strip().lower()[:3]
    month_i: int | None = None
    for i in range(1, 13):
        if month_abbr[i].lower()[:3] == mon_prefix:
            month_i = i
            break
    if month_i is None:
        raise ValueError("Unknown month; use Jan, Feb, … (3-letter prefix)")
    return month_i, f"{month_abbr[month_i]}-{year}"


def _period_tuple_from_unit_cost_key(key: str) -> tuple[int, int] | None:
    """Parse ``Mon-YYYY`` JSON key to ``(year, month_1_12)`` for ordering."""
    s = str(key).strip()
    if "-" not in s:
        return None
    mon_part, _, yr_part = s.partition("-")
    yr_part = yr_part.strip()
    if not yr_part.isdigit() or len(yr_part) != 4:
        return None
    y = int(yr_part)
    mp = mon_part[:3].lower()
    for i in range(1, 13):
        if month_abbr[i].lower()[:3] == mp:
            return (y, i)
    return None


def _period_map_value_to_float(v: Any) -> float | None:
    """Period JSON maps should store scalars; tolerate nested dicts (legacy / double-encoded IVS rows)."""
    if v is None:
        return None
    if isinstance(v, dict):
        if not v:
            return None
        from app.services.product_bom import _to_float

        return _to_float(v)
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _lookup_exact_unit_cost(uc: dict | None, canonical_key: str) -> float | None:
    """Return value only if the period key exists (exact or fuzzy); else None for fallback path."""
    if not uc:
        return None
    if canonical_key in uc:
        got = _period_map_value_to_float(uc[canonical_key])
        if got is not None:
            return got
    ck_lower = canonical_key.lower()
    for k, v in uc.items():
        if str(k).lower() == ck_lower:
            got = _period_map_value_to_float(v)
            if got is not None:
                return got
    cmon, _, cy = canonical_key.partition("-")
    cy = cy.strip()
    cmon3 = cmon[:3].lower()
    for k, v in uc.items():
        ks = str(k)
        if "-" not in ks:
            continue
        km, _, ky = ks.partition("-")
        if km[:3].lower() == cmon3 and ky.strip() == cy:
            got = _period_map_value_to_float(v)
            if got is not None:
                return got
    return None


def _actual_from_unit_cost_with_fallback(uc: dict | None, canonical_key: str) -> float:
    """Exact period if present; else nearest previous period by calendar order; else 0."""
    exact = _lookup_exact_unit_cost(uc, canonical_key)
    if exact is not None:
        return exact
    if not uc:
        return 0.0
    sel = _period_tuple_from_unit_cost_key(canonical_key)
    if sel is None:
        return 0.0
    best_t: tuple[int, int] | None = None
    best_val = 0.0
    for k, v in uc.items():
        t = _period_tuple_from_unit_cost_key(str(k))
        if t is None:
            continue
        if t >= sel:
            continue
        fv = _period_map_value_to_float(v)
        if fv is None:
            continue
        if best_t is None or t > best_t:
            best_t = t
            best_val = fv
    return 0.0 if best_t is None else best_val


def _nearest_period_value(uc: dict | None, canonical_key: str) -> float:
    """Like fallback, but if no earlier month exists, use the calendar-closest key (past or future).

    Used for top-vendor BOM × pricing so rows with only a future month (e.g. Apr-2026) still
    contribute when the user selects Jan-2026. Cost efficiency keeps strict prior-month fallback.
    """
    exact = _lookup_exact_unit_cost(uc, canonical_key)
    if exact is not None:
        return exact
    if not uc:
        return 0.0
    sel = _period_tuple_from_unit_cost_key(canonical_key)
    if sel is None:
        return 0.0
    sel_i = sel[0] * 12 + sel[1]
    best_d: int | None = None
    best_v = 0.0
    for k, v in uc.items():
        t = _period_tuple_from_unit_cost_key(str(k))
        if t is None:
            continue
        fv = _period_map_value_to_float(v)
        if fv is None:
            continue
        ti = t[0] * 12 + t[1]
        d = abs(ti - sel_i)
        if best_d is None or d < best_d:
            best_d = d
            best_v = fv
    return best_v


def _aggregate_target_actual_for_period(products: Sequence[Product], period_key: str) -> Tuple[float, float]:
    total_target = 0.0
    total_actual = 0.0
    for p in products:
        total_target += float(p.target_cost or 0)
        uc = p.unit_cost if isinstance(p.unit_cost, dict) else None
        total_actual += _actual_from_unit_cost_with_fallback(uc, period_key)
    return total_target, total_actual


async def build_cost_efficiency(db: AsyncSession, month: str, year: int) -> CostEfficiencyResponse:
    """Sum ``target_cost`` vs ``unit_cost`` JSON per product; fallback = nearest previous period."""
    month_i, canonical = _canonical_period_from_month_year(month, year)
    rows = (await db.execute(select(Product))).scalars().all()

    total_target, total_actual = _aggregate_target_actual_for_period(rows, canonical)
    savings = total_target - total_actual
    if total_target > 0:
        percentage = int(round((savings / total_target) * 100))
    else:
        percentage = 0
    status = "over_budget" if savings < 0 else "saving"

    anchor = date(year, month_i, 1)
    period_label = anchor.strftime("%b %Y")

    return CostEfficiencyResponse(
        period_label=period_label,
        period_key=canonical,
        target=round(total_target, 2),
        actual=round(total_actual, 2),
        savings=round(savings, 2),
        percentage=percentage,
        status=status,
    )


def build_quick_shortcuts() -> List[QuickShortcutResponse]:
    return list(DEFAULT_QUICK_SHORTCUTS)


def build_cost_savings() -> List[CostSavingsResponse]:
    return list(DEFAULT_COST_SAVINGS)


async def build_top_vendors(
    db: AsyncSession,
    limit: int = 5,
    month: str | None = None,
    year: int | None = None,
) -> List[TopVendorSpendResponse]:
    """BOM × pricing for the selected calendar month only (``Mon-YYYY`` exact key in JSON).

    Uses ``ingredient_vendor_sources.price`` (unit cost × qty) when that period key exists;
    otherwise ``bom_items.cost`` line total for that period only. No nearest-month or cross-period
    aggregation. Rows without an exact key for the selected period are excluded.
    """
    if month is None or year is None:
        now = datetime.now(timezone.utc)
        month = month_abbr[now.month]
        year = now.year
    _, canonical_key = _canonical_period_from_month_year(month, year)

    bom_rows = (await db.execute(select(BOMItem))).scalars().all()
    product_ids = {b.product_id for b in bom_rows}
    primary_vendor_by_product: Dict[uuid.UUID, uuid.UUID | None] = {}
    if product_ids:
        pv_rows = (
            await db.execute(
                select(Product.id, Product.primary_vendor_id).where(Product.id.in_(product_ids))
            )
        ).all()
        primary_vendor_by_product = {row[0]: row[1] for row in pv_rows}

    ivs_rows = (
        await db.execute(select(IngredientVendorSource).where(IngredientVendorSource.status == "Active"))
    ).scalars().all()

    ivs_by_pair: Dict[Tuple[uuid.UUID, uuid.UUID], List[IngredientVendorSource]] = defaultdict(list)
    for row in ivs_rows:
        ivs_by_pair[(row.ingredient_id, row.vendor_id)].append(row)
    for rows in ivs_by_pair.values():
        rows.sort(key=lambda x: (not x.is_primary, str(x.id)))

    vendor_spend: Dict[uuid.UUID, float] = defaultdict(float)
    vendor_products: Dict[uuid.UUID, set[uuid.UUID]] = defaultdict(set)

    for bom in bom_rows:
        vid = bom.vendor_id or primary_vendor_by_product.get(bom.product_id)
        if vid is None:
            continue
        qty = float(bom.quantity or 0)
        pair = (bom.ingredient_id, vid)
        ivs_list = ivs_by_pair.get(pair)

        line_spend: float | None = None
        if ivs_list:
            ivs = ivs_list[0]
            price_json = ivs.price if isinstance(ivs.price, dict) else None
            unit_opt = _lookup_exact_unit_cost(price_json, canonical_key)
            if unit_opt is not None:
                line_spend = qty * float(unit_opt)

        if line_spend is None:
            cost_json = bom.cost if isinstance(bom.cost, dict) else None
            line_total_opt = _lookup_exact_unit_cost(cost_json, canonical_key)
            if line_total_opt is not None:
                line_spend = float(line_total_opt)

        if line_spend is None or line_spend <= 0:
            continue

        vendor_spend[vid] += line_spend
        vendor_products[vid].add(bom.product_id)

    total_all = sum(vendor_spend.values())
    if total_all <= 0:
        return []

    ranked = sorted(vendor_spend.items(), key=lambda x: x[1], reverse=True)[: max(1, limit)]
    top_ids = [vid for vid, _ in ranked]

    vmap = (
        await db.execute(select(Vendor).where(Vendor.id.in_(top_ids), Vendor.deleted_at.is_(None)))
    ).scalars().all()
    name_by_id: Dict[uuid.UUID, str] = {v.id: (v.name or v.code or str(v.id)) for v in vmap}

    out: List[TopVendorSpendResponse] = []
    for vid, spend in ranked:
        share = int(round((spend / total_all) * 100)) if total_all > 0 else 0
        out.append(
            TopVendorSpendResponse(
                vendor_id=vid,
                vendor_name=name_by_id.get(vid, "Unknown"),
                spend=round(float(spend), 2),
                share=share,
                products=len(vendor_products.get(vid, set())),
            )
        )
    return out


def _normalize_dashboard_status(raw: str | None) -> str:
    return (raw or "").strip().lower().replace("_", " ")


def _contract_action_bucket(normalized: str) -> str | None:
    if normalized == "pending review":
        return "pending_review"
    if normalized == "on hold":
        return "on_hold"
    return None


def _cost_model_action_bucket(normalized: str) -> str | None:
    if normalized == "extracted":
        return "extracted"
    if normalized in ("pending", "pending validation"):
        return "pending"
    if normalized == "validated":
        return "validated"
    return None


def _pending_contract_row(c: Contract, bucket: str) -> PendingActionResponse:
    name = (c.title or "").strip() or "Unnamed"
    reason = (
        "Please verify the contract terms"
        if bucket == "pending_review"
        else "Please review contract line items"
    )
    return PendingActionResponse(
        type="contract",
        id=c.id,
        reason=reason,
        contract_name=name,
        cost_model_name=None,
        period=None,
    )


def _pending_cost_model_row(cm: CostModel, bucket: str) -> PendingActionResponse:
    display_name = (cm.name or "").strip() or "Unnamed"
    if bucket == "extracted":
        reason = "Please run validation for this cost model"
    elif bucket == "pending":
        reason = "Please verify flagged line items"
    else:
        reason = "Please confirm this cost model for the period"
    per = (cm.period or "").strip()
    return PendingActionResponse(
        type="cost_model",
        id=cm.id,
        reason=reason,
        contract_name=None,
        cost_model_name=display_name,
        period=per if per else None,
    )


async def build_pending_actions(db: AsyncSession, limit: int = 10) -> PendingActionsListResponse:
    """Contracts (pending review, on hold) + cost models (extracted, pending, validated)."""
    merged: List[Tuple[datetime, PendingActionResponse]] = []

    c_result = await db.execute(
        select(Contract).where(Contract.deleted_at.is_(None), Contract.is_archived.is_(False))
    )
    for c in c_result.scalars().all():
        if c.status is None:
            continue
        n = _normalize_dashboard_status(c.status)
        bucket = _contract_action_bucket(n)
        if bucket is None:
            continue
        ts = c.last_modified or c.uploaded_at
        merged.append((ts, _pending_contract_row(c, bucket)))

    cm_result = await db.execute(
        select(CostModel).where(
            CostModel.deleted_at.is_(None),
            CostModel.is_current_version.is_(True),
        )
    )
    for cm in cm_result.scalars().all():
        if cm.status is None:
            continue
        n = _normalize_dashboard_status(cm.status)
        bucket = _cost_model_action_bucket(n)
        if bucket is None:
            continue
        merged.append((cm.uploaded_at, _pending_cost_model_row(cm, bucket)))

    merged.sort(key=lambda x: x[0], reverse=True)
    total = len(merged)
    items = [row for _, row in merged[:limit]]
    return PendingActionsListResponse(total=total, items=items)


def _activity_display_text(action: str | None) -> str:
    """Dashboard line: use ``activity_logs.action``; standalone ``AI`` → ``System``."""
    s = (action or "").strip()
    if not s:
        return "Activity recorded"
    return re.sub(r"\bAI\b", "System", s, flags=re.IGNORECASE)


def _relative_time_ago(dt: datetime) -> str:
    """Short relative labels: ``5 min ago``, ``2h ago``, ``3d ago``."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    now = datetime.now(timezone.utc)
    secs = int((now - dt).total_seconds())
    if secs < 0:
        secs = 0
    if secs < 60:
        return "just now"
    mins = secs // 60
    if mins < 60:
        return f"{mins} min ago"
    hrs = secs // 3600
    if hrs < 24:
        return f"{hrs}h ago"
    days = secs // 86400
    return f"{days}d ago"


async def build_recent_activity(
    db: AsyncSession, limit: int = 50, entity_type: Optional[str] = None
) -> List[ActivityResponse]:
    """activity_logs ordered by recency; main text from ``action`` column."""
    stmt = select(ActivityLog)
    if entity_type is not None and entity_type.strip() != "":
        stmt = stmt.where(ActivityLog.entity_type == entity_type.strip())
    stmt = stmt.order_by(ActivityLog.created_at.desc()).limit(limit)
    activity_result = await db.execute(stmt)
    rows = activity_result.scalars().all()
    out: List[ActivityResponse] = []
    for log in rows:
        uname = (log.user_name or "").strip()
        ca = log.created_at
        if ca.tzinfo is None:
            ca = ca.replace(tzinfo=timezone.utc)
        out.append(
            ActivityResponse(
                id=log.id,
                text=_activity_display_text(log.action),
                time=_relative_time_ago(log.created_at),
                user=uname if uname else "System",
                created_at=ca,
                entity_id=log.entity_id,
            )
        )
    return out


async def build_insights(db: AsyncSession) -> DashboardInsightsResponse:
    """Derived from validation reports with discrepancies or failed status."""
    anomaly_q = select(func.count()).select_from(ValidationReport).where(
        (ValidationReport.status == "Failed") | (ValidationReport.discrepancies > 0)
    )
    anomaly_count = (await db.execute(anomaly_q)).scalar() or 0
    body = (
        f"{anomaly_count} cost model(s) show pricing or validation anomalies compared to benchmarks. "
        "Review the validation results to optimize vendor negotiations."
    )
    return DashboardInsightsResponse(
        title="Insights Available",
        body=body,
        cta_path="/validation",
        anomaly_cost_model_count=int(anomaly_count),
    )


async def build_sidebar_badges(db: AsyncSession) -> SidebarBadgesResponse:
    cost_models_badge = await _count_cm(db, CostModel.status.in_(_CM_PENDING))

    validation_badge = await _count_vr(
        db,
        ValidationReport.status.in_(("Failed", "In Progress")),
    )

    contracts_badge = (
        await db.execute(
            select(func.count())
            .select_from(Contract)
            .where(
                Contract.deleted_at.is_(None),
                Contract.is_archived.is_(False),
                Contract.status.in_(("AI Processing", "Pending Review", "On Hold")),
            )
        )
    ).scalar() or 0

    ingredients_badge = (
        await db.execute(
            select(func.count())
            .select_from(Ingredient)
            .where(Ingredient.status.in_(("Limited", "Unavailable")))
        )
    ).scalar() or 0

    return SidebarBadgesResponse(
        cost_models=cost_models_badge,
        validation=validation_badge,
        contracts=contracts_badge,
        ingredients=ingredients_badge,
    )


async def build_dashboard(db: AsyncSession) -> DashboardResponse:
    kpis = await build_kpis(db)
    validation_status = await build_validation_status(db)
    monthly_trends = await build_monthly_trends(db, 6)
    top_vendors = await build_top_vendors(db, 3)
    pending_actions = await build_pending_actions(db, 10)
    recent_activity = await build_recent_activity(db, 50)
    insights = await build_insights(db)

    return DashboardResponse(
        kpis=kpis,
        pending_actions=pending_actions,
        recent_activity=recent_activity,
        validation_status=validation_status,
        monthly_trends=monthly_trends,
        quick_shortcuts=build_quick_shortcuts(),
        cost_savings=build_cost_savings(),
        top_vendors=top_vendors,
        vendor_risk_bubbles=[],
        insights=insights,
    )
