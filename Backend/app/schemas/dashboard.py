from pydantic import BaseModel, Field
from typing import Literal, Optional, List
from uuid import UUID
from datetime import datetime


class TrendMonthPoint(BaseModel):
    month: str
    value: int


class DashboardKpisTrends(BaseModel):
    total_models: List[TrendMonthPoint] = []
    pending_models: List[TrendMonthPoint] = []
    approved_models: List[TrendMonthPoint] = []
    flagged_issues: List[TrendMonthPoint] = []


class DashboardKpisPercentageChange(BaseModel):
    """MoM % change; null when no prior-month baseline."""

    total_models: Optional[int] = None
    pending_models: Optional[int] = None
    approved_models: Optional[int] = None
    flagged_issues: Optional[int] = None


class DashboardKpisResponse(BaseModel):
    """GET /dashboard/kpis — real counts, 6‑month trends, MoM percentages."""

    total_models: int = 0
    pending_models: int = 0
    approved_models: int = 0
    flagged_issues: int = 0
    trends: DashboardKpisTrends = Field(default_factory=DashboardKpisTrends)
    percentage_change: DashboardKpisPercentageChange = Field(default_factory=DashboardKpisPercentageChange)


class KPIResponse(BaseModel):
    label: str
    value: str
    change: float
    change_label: str = Field(default="vs last month")
    icon: str
    path: str
    sparkline: List[float] = []


class PendingActionResponse(BaseModel):
    """Single actionable row; use contract_name XOR cost_model_name by type."""

    type: Literal["contract", "cost_model"]
    id: UUID
    reason: str
    contract_name: Optional[str] = None
    cost_model_name: Optional[str] = None
    period: Optional[str] = None


class PendingActionsListResponse(BaseModel):
    """GET /dashboard/pending-actions — total count (all matching) + limited items."""

    total: int = 0
    items: List[PendingActionResponse] = Field(default_factory=list)


class ActivityResponse(BaseModel):
    """GET /dashboard/recent-activity — derived from ``activity_logs`` + metadata JSON."""

    id: UUID
    text: str
    time: str
    user: str = "System"
    created_at: datetime
    entity_id: Optional[UUID] = None


class ValidationStatusItem(BaseModel):
    """Donut chart: use `label` as segment name (frontend maps to Recharts `name`)."""

    label: str
    value: int
    color: str


class MonthlyTrendItem(BaseModel):
    month: str
    approved: int
    rejected: int
    pending: int


class QuickShortcutResponse(BaseModel):
    id: str
    label: str
    description: str
    icon: str
    path: str
    color: str


class CostSavingsResponse(BaseModel):
    """Dashboard savings targets; values may be static until a dedicated ER entity exists."""

    label: str
    current: float
    target: float
    unit: str = "USD"
    color: str


class TopVendorSpendResponse(BaseModel):
    """GET /dashboard/top-vendors — BOM × ingredient_vendor_sources pricing by period."""

    vendor_id: UUID
    vendor_name: str
    spend: float = 0.0
    share: int = 0
    products: int = 0

    model_config = {"from_attributes": True}


class VendorRiskBubbleResponse(BaseModel):
    vendor: str
    cost_variance: float
    validation_score: float
    spend: float
    findings: int
    risk: str


class SidebarBadgesResponse(BaseModel):
    cost_models: int = 0
    validation: int = 0
    contracts: int = 0
    ingredients: int = 0


class DashboardInsightsResponse(BaseModel):
    title: str
    body: str
    cta_path: str
    anomaly_cost_model_count: Optional[int] = None


class CostModelStatusSlice(BaseModel):
    """Pie bucket: Pending | Extracted | Validated | Approved."""

    status: str
    count: int


class IngredientValidationByModelRow(BaseModel):
    """Ingredient line validation counts per cost model (period filtered via cost_models)."""

    cost_model_id: UUID
    cost_model_name: Optional[str] = None
    passed: int = 0
    flagged: int = 0
    pending: int = 0


class MonthDashboardAnalyticsResponse(BaseModel):
    """GET /dashboard/month-analytics — pie + bar for cost_models.period Mon-YYYY."""

    year: int = 0
    month: int = 0
    period_label: str = ""
    month_input: str = ""
    month_prefix: str = ""
    month_display: str = ""
    cost_model_status: List[CostModelStatusSlice] = []
    ingredient_validation_by_model: List[IngredientValidationByModelRow] = []


class YearlyValidationMonthRow(BaseModel):
    """One calendar month in a year (Jan–Dec), aggregated validation counts."""

    month: str
    month_index: int
    passed: int = 0
    flagged: int = 0
    pending: int = 0


class YearlyValidationResponse(BaseModel):
    """GET /dashboard/yearly-validation — ili + mli by cost_models.period year."""

    year: int
    months: List[YearlyValidationMonthRow] = []


class CostEfficiencyResponse(BaseModel):
    """GET /dashboard/cost-efficiency — products.target_cost vs unit_cost JSON by month."""

    period_label: str
    period_key: str
    target: float = 0.0
    actual: float = 0.0
    savings: float = 0.0
    percentage: int = 0
    status: str = "saving"  # "saving" | "over_budget"


class DashboardResponse(BaseModel):
    kpis: List[KPIResponse] = []
    pending_actions: PendingActionsListResponse = Field(default_factory=PendingActionsListResponse)
    recent_activity: List[ActivityResponse] = []
    validation_status: List[ValidationStatusItem] = []
    monthly_trends: List[MonthlyTrendItem] = []
    quick_shortcuts: List[QuickShortcutResponse] = []
    cost_savings: List[CostSavingsResponse] = []
    top_vendors: List[TopVendorSpendResponse] = []
    vendor_risk_bubbles: List[VendorRiskBubbleResponse] = []
    insights: Optional[DashboardInsightsResponse] = None
