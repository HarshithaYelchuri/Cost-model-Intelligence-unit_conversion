"""
Pydantic schemas for Azure-enhanced contract APIs.
"""
from pydantic import BaseModel, Field, field_validator
from typing import Any, Literal, Optional, List
from uuid import UUID
from datetime import datetime, date

from app.schemas.contract import ContractDocumentResponse, ContractResponse


class ProcurementSyncRequest(BaseModel):
    """Request body for mock procurement connector sync (SAP Ariba / Coupa)."""

    connector: Literal["sap-ariba", "coupa"] = Field(
        ...,
        description="Connector id; PDFs are read from Backend/data/procurement_mock/{connector}/",
    )


class ContractUploadRequest(BaseModel):
    """Request schema for contract upload."""
    vendor_id: UUID
    title: str
    type: str = Field(..., description="Master Agreement|Purchase Order|Renewal")
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    total_value: Optional[float] = None


class ExtractionSummary(BaseModel):
    """Summary of extraction results."""
    terms_extracted: int
    ingredients_extracted: int
    confidence: float
    page_count: int


class ContractTermPreview(BaseModel):
    """Contract term for preview (aligned with ContractTermResponse for upload payload)."""

    id: UUID
    contract_id: Optional[UUID] = None
    clause: str
    category: str
    extracted_value: str
    confidence: int
    page_ref: Optional[str]
    status: str
    extracted_at: Optional[datetime] = None
    verified_by: Optional[UUID]
    verified_at: Optional[datetime]


class ExtractedIngredientPreview(BaseModel):
    """Extracted ingredient for preview."""
    id: UUID
    extracted_name: str
    line_category: Optional[str] = None
    extracted_code: Optional[str]
    extracted_price: Optional[float]
    extracted_unit: Optional[str]
    minimum_order_quantity: float = 0.0
    minimum_order_quantity_unit: str = "0"
    allowable_change_frequency: Optional[float] = None
    allowable_frequency_period: Optional[int] = None
    confidence: Optional[int]
    matched_ingredient_id: Optional[UUID]
    matched_ingredient_name: Optional[str]
    match_score: Optional[int]
    status: str
    reviewed_by: Optional[UUID]
    reviewed_at: Optional[datetime]
    review_notes: Optional[str]


class ReviewStats(BaseModel):
    """Review statistics."""
    total_terms: int
    verified_terms: int
    needs_review_terms: int
    total_ingredients: int
    linked_ingredients: int
    pending_ingredients: int
    completion_percentage: int


class ContractUploadResponse(BaseModel):
    """Response after contract upload (summary + full UI payload)."""

    contract_id: UUID
    status: str
    blob_url: Optional[str] = None
    extraction_summary: ExtractionSummary
    pending_reviews: int
    message: str = "Contract uploaded and extraction completed"
    extraction_pending: bool = Field(
        default=False,
        description="When True, extraction runs in a background task — poll GET /contracts/{id} until status is not AI Processing.",
    )
    extraction_hold: bool = False
    extraction_hold_message: Optional[str] = None
    contract: Optional[ContractResponse] = None
    document: Optional[ContractDocumentResponse] = None
    document_url: Optional[str] = None
    terms: List[ContractTermPreview] = Field(default_factory=list)
    extracted_ingredients: List[ExtractedIngredientPreview] = Field(default_factory=list)
    review_stats: Optional[ReviewStats] = None


class ContractRawExtractResponse(BaseModel):
    """
    Header-level (pre-terms) extraction from a contract PDF.

    Used to auto-fill vendor name, contract type, effective dates, and contract title
    before the user confirms and triggers the full terms/ingredients extraction.
    """

    vendor_name: Optional[str] = None
    contract_type_slug: Optional[str] = None  # master|po|amendment|renewal
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    contract_title: Optional[str] = None
    message: Optional[str] = None


class ContractMetadata(BaseModel):
    """Contract metadata for preview."""
    id: UUID
    title: str
    vendor_name: Optional[str] = None
    status: str
    ai_confidence: Optional[int]
    start_date: Optional[date]
    end_date: Optional[date]
    total_value: Optional[float]
    contract_metadata: dict[str, Any] = Field(default_factory=dict)


class ContractPreviewResponse(BaseModel):
    """Complete contract preview data."""
    contract: ContractMetadata
    document_url: Optional[str] = None
    terms: List[ContractTermPreview]
    extracted_ingredients: List[ExtractedIngredientPreview]
    review_stats: ReviewStats


class VerifyTermRequest(BaseModel):
    """Request to verify a contract term (must match contract_terms.status check constraint)."""

    status: str = Field(
        ...,
        description="Verified | Needs Review | Disputed (client may send Rejected → mapped to Disputed)",
    )
    notes: Optional[str] = None


class VerifyTermResponse(BaseModel):
    """Response after term verification."""
    id: UUID
    status: str
    verified_by: UUID
    verified_at: datetime


class ReviewIngredientRequest(BaseModel):
    """Request to review extracted ingredient."""
    status: str = Field(..., description="Linked|Rejected|Create New")
    matched_ingredient_id: Optional[UUID] = None
    review_notes: Optional[str] = None


class ReviewIngredientResponse(BaseModel):
    """Response after ingredient review."""
    id: UUID
    status: str
    matched_ingredient_id: Optional[UUID]
    reviewed_by: UUID
    reviewed_at: datetime


class CreateIngredientFromExtractedRequest(BaseModel):
    """Request to create new ingredient from extracted data."""

    code: Optional[str] = Field(None, max_length=50)
    name: str
    category: str
    unit: str
    current_price: float
    origin: Optional[str] = None

    @field_validator("code", mode="before")
    @classmethod
    def _empty_code_none(cls, v: object) -> Optional[str]:
        if v is None:
            return None
        if not isinstance(v, str):
            return None
        s = v.strip()
        return s or None


class CreateIngredientFromExtractedResponse(BaseModel):
    """Response after creating ingredient."""
    ingredient_id: UUID
    extracted_ingredient_updated: bool
    status: str


class ApproveAllTermsResponse(BaseModel):
    """Response after approving all terms."""
    terms_approved: int
    contract_status: str
    ai_confidence_updated: int


class DocumentUrlResponse(BaseModel):
    """Response with document SAS URL."""
    url: str
    expires_at: datetime


class ContractAgentStatusResponse(BaseModel):
    """LangGraph agent + pipeline status for polling (upload, procurement, resume)."""

    contract_id: UUID
    agent_pipeline_phase: Optional[str] = None
    agent_hitl: Optional[dict[str, Any]] = Field(
        default=None,
        description="Present when extraction paused for human review (cross-check or policy).",
    )
    agent_cross_check_warnings: List[str] = Field(default_factory=list)
    agent_cross_check_severity: Optional[str] = None
    agent_graph_trace: List[str] = Field(default_factory=list)
    agent_llm_policy: Optional[dict[str, Any]] = Field(
        default=None,
        description="Last LLM policy decision (strict materials, risk tier, suggest HITL, rationale).",
    )
    contract_status: Optional[str] = None


class ContractAgentResumeRequest(BaseModel):
    """Resume full extraction after a cross-check HITL pause (PDF already stored)."""

    vendor_id: Optional[UUID] = Field(default=None, description="Optional catalog vendor correction.")
    title: Optional[str] = None
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    strict_materials_extraction: Optional[bool] = Field(
        default=None,
        description="Override strict Materials validation; default from upload_source metadata.",
    )


class ContractAgentResumeAcceptedResponse(BaseModel):
    contract_id: UUID
    message: str
    extraction_pending: bool = True
