from pydantic import BaseModel, Field, computed_field, field_validator, model_validator
from typing import Any, Literal, Optional
from uuid import UUID
from datetime import date, datetime

# Must match CheckConstraint on models.contract.Contract
CONTRACT_TYPES = ("Master Agreement", "Purchase Order", "Amendment", "Renewal")
CONTRACT_STATUSES = (
    "Active",
    "Pending Review",
    "Expired",
    "Under Negotiation",
    "AI Processing",
    "Superseded",
    "On Hold",
)

ContractTypeLiteral = Literal["Master Agreement", "Purchase Order", "Amendment", "Renewal"]
ContractStatusLiteral = Literal[
    "Active",
    "Pending Review",
    "Expired",
    "Under Negotiation",
    "AI Processing",
    "Superseded",
    "On Hold",
]


# --- Contract ---
class ContractCreate(BaseModel):
    title: str
    vendor_id: UUID
    type: ContractTypeLiteral
    status: ContractStatusLiteral = "Pending Review"
    start_date: date
    end_date: date
    total_value: Optional[float] = None

    @model_validator(mode="after")
    def end_date_must_be_after_start(self) -> "ContractCreate":
        if self.end_date <= self.start_date:
            raise ValueError("end_date must be after start_date (same day is not allowed)")
        return self


class ContractUpdate(BaseModel):
    title: Optional[str] = None
    vendor_id: Optional[UUID] = None
    type: Optional[str] = None
    status: Optional[str] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    total_value: Optional[float] = None
    product_count: Optional[int] = None
    ai_confidence: Optional[int] = None
    extracted_terms: Optional[int] = None
    contract_metadata: Optional[dict[str, Any]] = None

    @field_validator("type")
    @classmethod
    def type_allowed(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in CONTRACT_TYPES:
            raise ValueError(
                f"type must be one of: {', '.join(CONTRACT_TYPES)}"
            )
        return v

    @field_validator("status")
    @classmethod
    def status_allowed(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v not in CONTRACT_STATUSES:
            raise ValueError(
                f"status must be one of: {', '.join(CONTRACT_STATUSES)}"
            )
        return v


class ContractResponse(BaseModel):
    id: UUID
    title: str
    vendor_id: UUID
    vendor_name: Optional[str] = None
    type: str
    status: str
    start_date: date
    end_date: date
    total_value: Optional[float] = None
    product_count: int
    vendor_product_count: int = Field(
        default=0,
        description="Catalog products for contract.vendor_id (primary_vendor or product_vendors).",
    )
    #The API response can be a richer representation assembled from 
    # multiple database objects/queries, rather than simply exposing one table
    ai_confidence: Optional[int] = None
    extracted_terms: int
    file_path: Optional[str] = None
    uploaded_at: datetime
    uploaded_by: Optional[UUID] = None
    uploaded_by_name: Optional[str] = None
    last_modified: datetime
    is_archived: bool = False
    contract_metadata: dict[str, Any] = Field(default_factory=dict)

    @field_validator("contract_metadata", mode="before")
    @classmethod
    def _contract_metadata_coerce(cls, v: Any) -> dict[str, Any]:
        return v if isinstance(v, dict) else {}
    #means the schema can be constructed from ORM objects.
    model_config = {"from_attributes": True}


class ContractSummary(BaseModel):
    id: UUID
    title: str
    vendor_name: Optional[str] = None
    status: str
    type: str
    is_archived: bool = False

    model_config = {"from_attributes": True}


# --- Contract Term ---
class ContractTermCreate(BaseModel):
    contract_id: UUID
    clause: str
    category: str
    extracted_value: str
    confidence: int
    page_ref: Optional[str] = None
    status: str = "Needs Review"


class ContractTermUpdate(BaseModel):
    clause: Optional[str] = None
    extracted_value: Optional[str] = None
    confidence: Optional[int] = None
    status: Optional[str] = None
    llm_enrichment: Optional[dict] = None


class ContractTermResponse(BaseModel):
    id: UUID
    contract_id: UUID
    clause: str
    category: str
    extracted_value: str
    confidence: int
    page_ref: Optional[str] = None
    status: str
    # ORM field is `created_at`
    extracted_at: datetime = Field(validation_alias="created_at")
    verified_by: Optional[UUID] = None
    verified_at: Optional[datetime] = None
    llm_enrichment: dict = Field(default_factory=dict)
    #allows Pydantic to work with the configured field naming behavior
    model_config = {"from_attributes": True, "populate_by_name": True}


# --- Contract Document ---
class ContractDocumentResponse(BaseModel):
    id: UUID
    contract_id: UUID
    file_name: str
    file_path: str
    mime_type: str
    file_size: int
    version: str
    uploaded_at: datetime
    uploaded_by: Optional[UUID] = None

    model_config = {"from_attributes": True}


# --- Contract Extracted Ingredient ---
class ExtractedIngredientResponse(BaseModel):
    id: UUID
    contract_id: UUID
    contract_title: Optional[str] = None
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
    match_score: Optional[int] = None
    status: str
    extracted_at: datetime
    reviewed_by: Optional[UUID] = None
    reviewed_at: Optional[datetime] = None
    review_notes: Optional[str] = None
    rules: dict = Field(default_factory=dict)

    model_config = {"from_attributes": True}

    @computed_field
    @property
    def allowable_change_frequency(self) -> Optional[float]:
        r = self.rules
        if not isinstance(r, dict):
            return None
        #That's a schema-level computed representation
        v = r.get("allowable_change_frequency")
        if v is None:
            return None
        try:
            return float(v)
        except (TypeError, ValueError):
            return None

    @computed_field
    @property
    def allowable_frequency_period(self) -> Optional[int]:
        r = self.rules
        if not isinstance(r, dict):
            return None
        v = r.get("allowable_change_period")
        if v is None:
            v = r.get("allowable_frequency_period")
        if v is None:
            return None
        try:
            return int(v)
        except (TypeError, ValueError):
            return None

    @field_validator("match_score", mode="before")
    @classmethod
    def _match_score_none_as_zero(cls, v: Any) -> int:
        return 0 if v is None else int(v)


class LinkExtractedRequest(BaseModel):
    ingredient_id: UUID
    category: str = Field(..., min_length=1, max_length=100)

    @field_validator("category", mode="before")
    @classmethod
    def _require_category_link(cls, v: object) -> str:
        if not isinstance(v, str) or not v.strip():
            raise ValueError("category is required")
        return v.strip()


class CreateFromExtractedRequest(BaseModel):
    category: str = Field(..., min_length=1, max_length=100)
    code: Optional[str] = Field(None, max_length=50)

    @field_validator("category", mode="before")
    @classmethod
    def _require_category_create(cls, v: object) -> str:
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
