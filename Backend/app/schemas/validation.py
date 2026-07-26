from pydantic import BaseModel, Field
from typing import Optional, List, Any
from uuid import UUID
from datetime import datetime

from app.schemas.cost_model import IngredientLineItemResponse, ManufacturingLineItemResponse


# --- Validation Report ---
class ValidationReportCreate(BaseModel):
    cost_model_id: UUID
    status: str = "Pending"


class ValidationReportUpdate(BaseModel):
    status: Optional[str] = None
    overall_score: Optional[int] = None
    reviewed_by: Optional[UUID] = None


class ValidationReportResponse(BaseModel):
    id: UUID
    cost_model_id: UUID
    cost_model_name: Optional[str] = None
    vendor_name: Optional[str] = None
    status: str
    overall_score: Optional[int] = None
    discrepancies: int
    total_checks: int
    passed_checks: int
    created_at: datetime
    completed_at: Optional[datetime] = None
    reviewed_by: Optional[UUID] = None

    model_config = {"from_attributes": True}


# --- Validation Check ---
class ValidationCheckCreate(BaseModel):
    check_name: str
    category: str
    result: str
    expected: Optional[str] = None
    actual: Optional[str] = None
    variance: Optional[str] = None
    explanation: Optional[str] = None
    clause_ref: Optional[str] = None


class ValidationCheckResponse(BaseModel):
    id: UUID
    report_id: UUID
    check_name: str
    category: str
    result: str
    expected: Optional[str] = None
    actual: Optional[str] = None
    variance: Optional[str] = None
    explanation: Optional[str] = None
    clause_ref: Optional[str] = None
    created_at: datetime

    model_config = {"from_attributes": True}


# --- List item: validation report + cost model fields from DB (no computed values) ---
class ValidationReportListItemResponse(ValidationReportResponse):
    """Joined read-only fields from `cost_models` for the list view."""

    period: Optional[str] = None
    product_name: Optional[str] = None
    cost_model_status: Optional[str] = None


# --- Detail: report + stored summary_json + ingredient lines from the cost model ---
class ValidationReportDetailResponse(ValidationReportResponse):
    summary_json: Optional[dict[str, Any]] = None
    ingredient_lines: List[IngredientLineItemResponse] = Field(default_factory=list)
    manufacturing_line_items: List[ManufacturingLineItemResponse] = Field(default_factory=list)
