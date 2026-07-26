from pydantic import BaseModel, Field, model_validator
from typing import Optional, List, Any
from uuid import UUID
from datetime import date, datetime


# --- Cost Model ---
class CostModelCreate(BaseModel):
    name: str
    vendor_id: UUID
    product_id: Optional[UUID] = None
    contract_id: Optional[UUID] = None
    parent_version_id: Optional[UUID] = None
    version: str = "v1.0"
    status: str = "Draft"
    region: Optional[str] = None
    target_period: Optional[str] = None
    period: Optional[str] = None
    initiated_on: Optional[date] = None


class CostModelUpdate(BaseModel):
    name: Optional[str] = None
    status: Optional[str] = None
    version: Optional[str] = None
    total_cost: Optional[float] = None
    variance: Optional[float] = None
    region: Optional[str] = None
    target_period: Optional[str] = None
    period: Optional[str] = None


class CostModelResponse(BaseModel):
    id: UUID
    name: str
    vendor_id: UUID
    vendor_name: Optional[str] = None
    product_id: Optional[UUID] = None
    product_name: Optional[str] = None
    contract_id: Optional[UUID] = None
    contract_ref: Optional[str] = None
    blob_name: Optional[str] = None
    blob_url: Optional[str] = None
    version: str
    status: str
    total_cost: Optional[float] = None
    variance: Optional[float] = None
    line_items: int
    region: Optional[str] = None
    target_period: Optional[str] = None
    period: Optional[str] = None
    ingredients_cost: Optional[float] = None
    total_fob_price: Optional[float] = None
    initiated_on: Optional[date] = None
    uploaded_at: datetime
    uploaded_by: Optional[UUID] = None
    uploaded_by_name: Optional[str] = None
    validated_at: Optional[datetime] = None
    validated_by: Optional[UUID] = None
    parent_version_id: Optional[UUID] = None
    previous_cost_model_id: Optional[UUID] = None

    model_config = {"from_attributes": True}


# --- Ingredient Line Item ---
class IngredientLineItemCreate(BaseModel):
    ingredient_id: Optional[UUID] = None
    contract_extracted_ingredient_id: Optional[UUID] = None
    ingredient_name: str
    quantity: Optional[float] = None
    unit: Optional[str] = None
    unit_cost: Optional[float] = None
    units_per_case: Optional[int] = None
    total_cost: Optional[float] = None
    prior_cost: Optional[float] = None
    rate_of_change: Optional[float] = None
    allowable_change_frequency: Optional[str] = None
    within_acceptance: bool = True
    notes: Optional[str] = None
    status: str = "Pending"
    agent_summary: Optional[str] = None
    contract_ref: Optional[str] = None


class IngredientLineItemResponse(BaseModel):
    id: UUID
    cost_model_id: UUID
    ingredient_id: Optional[UUID] = None
    contract_extracted_ingredient_id: Optional[UUID] = None
    ingredient_name: str
    quantity: Optional[float] = None
    unit: Optional[str] = None
    unit_cost: Optional[float] = None
    units_per_case: Optional[int] = None
    total_cost: Optional[float] = None
    prior_cost: Optional[float] = None
    rate_of_change: Optional[float] = None
    allowable_change_period_months: Optional[int] = Field(
        default=None,
        description="From CEI.rules.allowable_change_period; used with contract cost-model count for unit-cost editability.",
    )
    allowable_change_frequency: Optional[str] = None
    within_acceptance: bool
    notes: Optional[str] = None
    status: str
    validation_status: Optional[str] = None
    review_status: Optional[str] = None
    violations: List[Any] = Field(default_factory=list)
    agent_summary: Optional[str] = None
    contract_ref: Optional[str] = None
    source_row_key: Optional[str] = None
    created_at: datetime

    model_config = {"from_attributes": True}


class IngredientLineItemReviewPatch(BaseModel):
    """PATCH body: review fields and/or inline numeric edits (manual cost model grid)."""

    review_status: Optional[str] = None
    note: Optional[str] = None
    quantity: Optional[float] = None
    unit_cost: Optional[float] = None
    units_per_case: Optional[int] = None
    total_cost: Optional[float] = None

    @model_validator(mode="after")
    def require_some_update(self):
        if self.review_status is None and all(
            x is None for x in (self.quantity, self.unit_cost, self.units_per_case, self.total_cost)
        ):
            raise ValueError("Provide review_status and/or at least one numeric field")
        return self


class CostModelBlobUploadResponse(BaseModel):
    cost_model_id: UUID
    blob_name: Optional[str] = None
    blob_url: Optional[str] = None
    status: str
    message: str


# --- Manufacturing Line Item ---
class ManufacturingLineItemCreate(BaseModel):
    item: str
    cost: Optional[float] = None
    prior_cost: Optional[float] = None
    rate_of_change: Optional[float] = None
    allowable_change_frequency: Optional[str] = None
    noted: bool = False
    status: str = "Pending"
    contract_extracted_ingredient_id: Optional[UUID] = None
    validation_status: Optional[str] = None
    review_status: Optional[str] = None
    violations: Optional[List[Any]] = None
    agent_summary: Optional[str] = None


class ManufacturingLineItemResponse(BaseModel):
    id: UUID
    cost_model_id: UUID
    contract_extracted_ingredient_id: Optional[UUID] = None
    item: str
    cost: Optional[float] = None
    prior_cost: Optional[float] = None
    rate_of_change: Optional[float] = None
    allowable_change_frequency: Optional[str] = None
    noted: bool
    status: str
    validation_status: Optional[str] = None
    review_status: Optional[str] = None
    violations: List[Any] = Field(default_factory=list)
    agent_summary: Optional[str] = None
    created_at: datetime

    model_config = {"from_attributes": True}


class ManufacturingLineItemReviewPatch(BaseModel):
    """PATCH body: line-level review (same workflow as ingredient lines)."""

    review_status: str
    note: Optional[str] = None


# --- Freight Line Item ---
class FreightLineItemCreate(BaseModel):
    freight_location: str
    less_than_10000: Optional[float] = None
    twenty_thousand: Optional[float] = None
    ftl: Optional[float] = None
    target_order_bracket: Optional[str] = None
    freight_per_cs: Optional[float] = None


class FreightLineItemResponse(BaseModel):
    id: UUID
    cost_model_id: UUID
    freight_location: str
    less_than_10000: Optional[float] = None
    twenty_thousand: Optional[float] = None
    ftl: Optional[float] = None
    target_order_bracket: Optional[str] = None
    freight_per_cs: Optional[float] = None
    created_at: datetime

    model_config = {"from_attributes": True}


# --- Delivered Pricing Item ---
class DeliveredPricingItemCreate(BaseModel):
    location: str
    delivered_price_per_cs: float


class DeliveredPricingItemResponse(BaseModel):
    id: UUID
    cost_model_id: UUID
    location: str
    delivered_price_per_cs: float
    created_at: datetime

    model_config = {"from_attributes": True}


# --- Cost Model Line Item ---
class CostModelLineItemCreate(BaseModel):
    component: str
    category: Optional[str] = None
    vendor_price: Optional[float] = None
    market_price: Optional[float] = None
    variance: Optional[float] = None
    contract_ref: Optional[str] = None
    status: str = "Match"


class CostModelLineItemResponse(BaseModel):
    id: UUID
    cost_model_id: UUID
    component: str
    category: Optional[str] = None
    vendor_price: Optional[float] = None
    market_price: Optional[float] = None
    variance: Optional[float] = None
    contract_ref: Optional[str] = None
    status: str
    created_at: datetime

    model_config = {"from_attributes": True}


# --- Full Cost Model with Line Items ---
class CostModelDetailResponse(CostModelResponse):
    ingredient_line_items: List[IngredientLineItemResponse] = []
    manufacturing_line_items: List[ManufacturingLineItemResponse] = []
    freight_line_items: List[FreightLineItemResponse] = []
    delivered_pricing_items: List[DeliveredPricingItemResponse] = []
    cost_model_line_items: List[CostModelLineItemResponse] = []


# --- Excel Upload Response ---
class CostModelUploadResponse(BaseModel):
    """Response after uploading and extracting cost model from Excel."""
    cost_model_id: UUID
    status: str
    extraction_summary: dict
    message: str


# --- Manual next month (Edit Data save — same lineage as upload-next-month) ---
class ManualNextMonthIngredientRow(BaseModel):
    ingredient_name: str
    quantity: Optional[float] = None
    unit_cost: Optional[float] = None
    units_per_case: Optional[int] = None
    total_cost: Optional[float] = None
    unit: Optional[str] = None
    notes: Optional[str] = None


class ManualNextMonthIngredientsRequest(BaseModel):
    ingredients: List[ManualNextMonthIngredientRow]


# --- Next Month Upload Response ---
class NextMonthUploadResponse(BaseModel):
    """Response after uploading next month cost model file."""
    cost_model_id: str
    filename: str
    status: str
    ingredients_count: int
    manufacturing_count: int
    freight_count: int
    message: str
    parsed_data: dict


# --- Validation Deviation ---
class ValidationDeviation(BaseModel):
    """Single deviation found during validation."""
    item_name: str
    item_type: str  # ingredient, manufacturing, freight
    current_value: Optional[float] = None
    next_month_value: Optional[float] = None
    deviation_amount: Optional[float] = None
    deviation_percentage: Optional[float] = None
    contract_clause_violated: Optional[str] = None
    severity: str  # critical, high, medium, low
    explanation: Optional[str] = None
    recommendation: Optional[str] = None


# --- Validation Summary ---
class ValidationSummary(BaseModel):
    """Summary of validation results."""
    total_deviations: int
    critical_count: int = 0
    high_count: int = 0
    medium_count: int = 0
    low_count: int = 0
    overall_compliance: str  # compliant, non-compliant, needs_review


# --- Validation Result Response ---
class ValidationResultResponse(BaseModel):
    """Complete validation results."""
    validation_id: str
    cost_model_id: str
    status: str  # Passed, Failed, Pending, In Progress
    overall_score: Optional[int] = None
    total_checks: int
    passed_checks: int
    discrepancies: int
    deviations: List[dict]
    summary: dict
    completed_at: Optional[str] = None


class ValidationRunRequest(BaseModel):
    """Request body for running validation. Default mode is deterministic contract validation."""
    mode: str = "contract"
    next_month_data: dict = Field(default_factory=dict)
    previous_cost_model_id: Optional[str] = None
