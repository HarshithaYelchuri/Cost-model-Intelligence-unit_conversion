from pydantic import BaseModel, Field, field_validator
from typing import Any, Optional
from uuid import UUID
from datetime import date, datetime


# --- Ingredient ---
class IngredientCreate(BaseModel):
    code: str
    name: str
    category: str
    unit: str
    current_price: Optional[float] = None
    primary_vendor: Optional[str] = None
    origin: Optional[str] = None
    status: str = "Available"
    vendor_id: Optional[UUID] = None
    contract_id: Optional[UUID] = None


class IngredientUpdate(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None
    unit: Optional[str] = None
    current_price: Optional[float] = None
    primary_vendor: Optional[str] = None
    origin: Optional[str] = None
    status: Optional[str] = None
    vendor_id: Optional[UUID] = None
    contract_id: Optional[UUID] = None


class IngredientResponse(BaseModel):
    id: UUID
    code: str
    name: str
    category: str
    unit: str
    current_price: Optional[float] = None
    previous_price: Optional[float] = None
    previous_prices_by_period: Optional[dict[str, float]] = None
    price_change: Optional[float] = None
    primary_vendor: Optional[str] = None
    origin: Optional[str] = None
    status: str
    last_updated: datetime
    created_at: datetime
    created_by: Optional[UUID] = None

    model_config = {"from_attributes": True}

    @field_validator("previous_prices_by_period", mode="before")
    @classmethod
    def _coerce_previous_prices_by_period(cls, v: Any) -> Any:
        if v is None:
            return None
        if not isinstance(v, dict):
            return None
        out: dict[str, float] = {}
        for k, val in v.items():
            try:
                out[str(k)] = round(float(val), 4)
            except (TypeError, ValueError):
                continue
        return out or None


class IngredientListItem(IngredientResponse):
    """Master list row: base ingredient fields plus aggregates (snake_case)."""

    primary_vendor_id: Optional[UUID] = None
    primary_vendor_name: Optional[str] = None
    vendor_count: int = 0
    active_vendor_count: int = 0
    additional_vendor_count: int = 0
    display_price: Optional[float] = None
    display_unit: str = ""
    price_change_pct: Optional[float] = None
    lowest_active_price: Optional[float] = None
    highest_active_price: Optional[float] = None
    price_spread_pct: Optional[float] = None
    derived_status: str = "Available"


class IngredientTabCounts(BaseModel):
    vendor_sources: int
    product_usages: int


class IngredientSourcingSummary(BaseModel):
    active_vendor_count: int
    lowest_price: Optional[float] = None
    highest_price: Optional[float] = None
    price_spread_pct: Optional[float] = None
    sourcing_risk: str


class IngredientPriceTrend(BaseModel):
    current_price: Optional[float] = None
    previous_price: Optional[float] = None
    change_pct: Optional[float] = None


class IngredientDetailResponse(BaseModel):
    ingredient: IngredientResponse
    tab_counts: IngredientTabCounts
    sourcing: IngredientSourcingSummary
    price_trend: IngredientPriceTrend
    derived_status: str


class IngredientSummaryResponse(BaseModel):
    master_ingredient_count: int
    extracted_pending_count: int
    extracted_linked_count: int
    extracted_created_new_count: int
    extracted_ignored_count: int
    extracted_total_count: int
    unmapped_count: int


# --- Vendor Source ---
class VendorSourceCreate(BaseModel):
    vendor_id: UUID
    contract_id: Optional[UUID] = None
    price: float
    unit: str
    is_primary: bool = False
    lead_time_days: int = 0
    moq: float = 0
    moq_unit: Optional[str] = None
    status: str = "Active"


class VendorSourceUpdate(BaseModel):
    price: Optional[float] = None
    is_primary: Optional[bool] = None
    lead_time_days: Optional[int] = None
    moq: Optional[float] = None
    moq_unit: Optional[str] = None
    status: Optional[str] = None
    contract_id: Optional[UUID] = None


class LinkableContractForVendorSource(BaseModel):
    """Contract titles eligible to link to a vendor source (extracted line matches ingredient name + vendor)."""

    id: UUID
    title: str


class VendorSourceResponse(BaseModel):
    id: UUID
    ingredient_id: UUID
    vendor_id: UUID
    vendor_name: Optional[str] = None
    contract_id: Optional[UUID] = None
    contract_ref: Optional[str] = None
    price: float
    unit: str
    is_primary: bool
    lead_time_days: int
    moq: float
    moq_unit: Optional[str] = None
    status: str
    last_negotiated: Optional[datetime] = None
    created_at: datetime
    is_best_price: bool = False
    pct_vs_best: Optional[float] = None
    range_min: Optional[float] = None
    range_max: Optional[float] = None

    model_config = {"from_attributes": True}


class IngredientVendorPriceResponse(BaseModel):
    """Simplified vendor + price from ingredient_vendor_sources (GET /ingredients/{id}/vendors)."""

    vendor_id: UUID
    vendor_name: str = Field(description="Always from vendors.name join")
    price: float
    is_primary: bool


class IngredientProductUsageResponse(BaseModel):
    """BOM lines linking this ingredient to products (GET /ingredients/{id}/product-usages)."""

    product_id: UUID
    product_name: str
    vendor_id: Optional[UUID] = None
    vendor_name: Optional[str] = None
    quantity: float
    unit: str
    cost: Optional[float] = None
    percentage: Optional[float] = None


# --- Price History ---
class PriceHistoryResponse(BaseModel):
    id: UUID
    ingredient_id: UUID
    vendor_id: Optional[UUID] = None
    price: float
    unit: str
    effective_date: date
    source: Optional[str] = None
    recorded_at: datetime

    model_config = {"from_attributes": True}


# --- Unmapped Ingredient ---
class UnmappedIngredientResponse(BaseModel):
    id: UUID
    name: str
    code: Optional[str] = None
    category: Optional[str] = None
    unit: Optional[str] = None
    current_price: Optional[float] = None
    ingredient_id: Optional[UUID] = None
    created_at: datetime

    model_config = {"from_attributes": True}


class MapUnmappedRequest(BaseModel):
    ingredient_id: UUID


class AssignUnmappedVendorRequest(BaseModel):
    vendor_id: UUID
    ingredient_id: Optional[UUID] = None
    contract_id: Optional[UUID] = None


class ContractWithExtractedMaterialsItem(BaseModel):
    """One contract that has at least one materials / raw-material extracted line (Contract Extracted tab scope)."""

    id: UUID
    title: str
    vendor_name: Optional[str] = None


class ContractExtractedListItem(BaseModel):
    id: UUID
    contract_id: UUID
    contract_title: Optional[str] = None
    vendor_id: Optional[UUID] = None
    vendor_name: Optional[str] = None
    extracted_name: str
    line_category: Optional[str] = None
    extracted_code: Optional[str] = None
    extracted_price: Optional[float] = None
    extracted_unit: Optional[str] = None
    minimum_order_quantity: float = 0.0
    minimum_order_quantity_unit: str = "0"
    confidence: Optional[int] = None
    matched_ingredient_id: Optional[UUID] = None
    matched_ingredient_name: Optional[str] = None
    matched_ingredient_category: Optional[str] = None
    match_score: Optional[int] = None
    match_tier: str = "new"
    status: str
    extracted_at: datetime
    reviewed_by: Optional[UUID] = None
    reviewed_by_name: Optional[str] = None
    reviewed_at: Optional[datetime] = None
    review_notes: Optional[str] = None


class LinkExtractedIngredientRequest(BaseModel):
    """Link extraction to an existing master ingredient; master code and category are not changed."""

    ingredient_id: UUID


class CreateIngredientFromExtractedRequest(BaseModel):
    """category required; code omitted → generated from extracted name on the server."""

    category: str = Field(..., min_length=1, max_length=100)
    code: Optional[str] = Field(None, max_length=50)

    @field_validator("category", mode="before")
    @classmethod
    def _require_category(cls, v: object) -> str:
        if not isinstance(v, str) or not v.strip():
            raise ValueError("category is required")
        return v.strip()

    @field_validator("code", mode="before")
    @classmethod
    def _empty_code_none(cls, v: object) -> Optional[str]:
        if v is None:
            return None
        if not isinstance(v, str):
            return None
        s = v.strip()
        return s or None
