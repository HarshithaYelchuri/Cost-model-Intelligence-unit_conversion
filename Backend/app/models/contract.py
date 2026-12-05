import uuid
from datetime import date, datetime, timezone
from sqlalchemy import String, Integer, Numeric, Text, Date, DateTime, BigInteger, ForeignKey, CheckConstraint, Index, UniqueConstraint, Boolean, text
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.dialects.postgresql import JSONB
from app.database import Base

# Canonical spelling for **ingredient / raw-material** pricing lines (LLM may return small wording drift).
CONTRACT_EXTRACTED_INGREDIENT_LINE_CATEGORY = "Materials & ingredients"


def normalize_contract_extracted_line_category(raw: str | None) -> str | None:
    """
    Stable `line_category` for `contract_extracted_ingredients` rows.

    - Rows classified as materials/ingredients → exact CONTRACT_EXTRACTED_INGREDIENT_LINE_CATEGORY.
    - Other prompt buckets (manufacturing, packaging, fees, other) → fixed canonical strings.
    - Unknown non-empty text → stored trimmed (max 100 chars) as returned by the model.
    - None / blank → CONTRACT_EXTRACTED_INGREDIENT_LINE_CATEGORY (treat as commodity line without label).
    """
    if raw is None:
        return CONTRACT_EXTRACTED_INGREDIENT_LINE_CATEGORY
    s = str(raw).strip()
    if not s:
        return CONTRACT_EXTRACTED_INGREDIENT_LINE_CATEGORY
    k = " ".join(s.lower().replace(" and ", " & ").split())

    if k in (
        "materials & ingredients",
        "material & ingredients",
        "materails & ingredients",  # common typo
        "materials and ingredients",
    ):
        return CONTRACT_EXTRACTED_INGREDIENT_LINE_CATEGORY
    if "material" in k and "ingredient" in k and "manufacturing" not in k:
        return CONTRACT_EXTRACTED_INGREDIENT_LINE_CATEGORY

    if k in (
        "manufacturing & conversion costs",
        "manufacturing and conversion costs",
    ):
        return "Manufacturing & conversion costs"

    if k in ("packaging & logistics", "packaging and logistics"):
        return "Packaging & logistics"

    if k in (
        "fees, indices & adjustments",
        "fees indices & adjustments",
        "fees, indices and adjustments",
    ):
        return "Fees, indices & adjustments"

    if k == "other":
        return "Other"

    return s[:100]


def _default_contract_metadata() -> dict:
    return {}


class Contract(Base):
    __tablename__ = "contracts"
    __table_args__ = (
        CheckConstraint(
            "type IN ('Master Agreement', 'Purchase Order', 'Amendment', 'Renewal')",
            name="ck_contracts_type",
        ),
        CheckConstraint(
            "status IN ('Active', 'Pending Review', 'Expired', 'Under Negotiation', 'AI Processing', 'Superseded', 'On Hold')",
            name="ck_contracts_status",
        ),
        CheckConstraint("end_date > start_date", name="ck_contracts_dates"),
        Index('ix_contracts_vendor_status', 'vendor_id', 'status'),
        Index('ix_contracts_vendor_type', 'vendor_id', 'type'),
        Index('ix_contracts_date_range', 'start_date', 'end_date'),
        Index('ix_contracts_uploaded_at', 'uploaded_at'),
        Index('ix_contracts_is_archived', 'is_archived'),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    title: Mapped[str] = mapped_column(String(500), nullable=False)
    vendor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("vendors.id", ondelete="CASCADE"), index=True)
    vendor_name: Mapped[str | None] = mapped_column(String(255))
    type: Mapped[str] = mapped_column(String(100), nullable=False)
    status: Mapped[str] = mapped_column(String(50), nullable=False, default="Pending Review", index=True)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    total_value: Mapped[float | None] = mapped_column(Numeric(15, 2))
    product_count: Mapped[int] = mapped_column(Integer, default=0)
    
    ai_confidence: Mapped[int | None] = mapped_column(Integer)
    extracted_terms: Mapped[int] = mapped_column(Integer, default=0)
    
    file_path: Mapped[str | None] = mapped_column(String(500))
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    uploaded_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    uploaded_by_name: Mapped[str | None] = mapped_column(String(255))
    last_modified: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    # LLM-extracted metadata (lead time, MOQ, effective_date, etc.); keys normalized in contract_llm_output
    contract_metadata: Mapped[dict] = mapped_column(
        JSONB,
        nullable=False,
        default=_default_contract_metadata,
        insert_default=_default_contract_metadata,
        server_default=text("'{}'::jsonb"),
    )

    # Contract lineage tracking
    parent_contract_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("contracts.id", ondelete="SET NULL"), index=True)
    superseded_by_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("contracts.id", ondelete="SET NULL"))
    amendment_number: Mapped[int] = mapped_column(Integer, default=0)
    auto_renew: Mapped[bool] = mapped_column(Boolean, default=False)
    renewal_notice_days: Mapped[int | None] = mapped_column(Integer)
    
    # Soft delete / archive (row kept; hidden from default lists when True)
    is_archived: Mapped[bool] = mapped_column(
        Boolean, default=False, nullable=False, server_default=text("false")
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    # Relationships
    vendor = relationship("Vendor", back_populates="contracts")
    uploader = relationship("User", back_populates="contracts", foreign_keys=[uploaded_by])
    terms = relationship("ContractTerm", back_populates="contract", cascade="all, delete-orphan")
    documents = relationship("ContractDocument", back_populates="contract", cascade="all, delete-orphan")
    extracted_ingredients = relationship("ContractExtractedIngredient", back_populates="contract", cascade="all, delete-orphan")
    raw_extractions = relationship("ContractRawExtraction", back_populates="contract", cascade="all, delete-orphan")
    cost_models = relationship("CostModel", back_populates="contract")
    ingredient_vendor_sources = relationship("IngredientVendorSource", back_populates="contract")
    
    # Contract lineage relationships
    parent_contract = relationship("Contract", remote_side=[id], foreign_keys=[parent_contract_id], backref="amendments")
    superseded_by = relationship("Contract", remote_side=[id], foreign_keys=[superseded_by_id], backref="supersedes")

#stores extracted clauses seperately in contract_terms
class ContractTerm(Base):
    __tablename__ = "contract_terms"
    __table_args__ = (
        CheckConstraint(
            "category IN ('Pricing', 'Volume', 'Delivery', 'Quality', 'Payment', 'Penalty')",
            name="ck_ct_category",
        ),
        CheckConstraint(
            "status IN ('Verified', 'Needs Review', 'Disputed')",
            name="ck_ct_status",
        ),
        UniqueConstraint('contract_id', 'clause', 'category', name='uq_contract_term_clause'),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    contract_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("contracts.id", ondelete="CASCADE"), index=True)
    clause: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    extracted_value: Mapped[str] = mapped_column(Text, nullable=False)
    confidence: Mapped[int] = mapped_column(Integer, nullable=False)
    page_ref: Mapped[str | None] = mapped_column(String(100))
    status: Mapped[str] = mapped_column(String(50), default="Needs Review", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    verified_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    llm_enrichment: Mapped[dict] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        insert_default=dict,
        server_default=text("'{}'::jsonb"),
    )

    # Relationships
    contract = relationship("Contract", back_populates="terms")


class ContractRawExtraction(Base):
    """Persisted Azure Document Intelligence (and related) output before LLM structuring."""

    __tablename__ = "contract_raw_extraction"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    # `contract_id` is nullable to support file-based DI caching rows that are created by
    # `/contracts/raw-extract` (preview) before an actual `/contracts/upload` contract exists.
    contract_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("contracts.id", ondelete="CASCADE"), nullable=True, index=True
    )
    payload: Mapped[dict] = mapped_column(JSONB, nullable=False)
    # Indexed for fast lookup: we reuse the same DI output across endpoints by matching `file_hash`.
    file_hash: Mapped[str | None] = mapped_column(String(255), index=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

    contract = relationship("Contract", back_populates="raw_extractions")

#is used to prevent duplicate processing when the same upload request is submitted more than once.
class ContractUploadIdempotency(Base):
    """Maps Idempotency-Key header to a contract created by POST /contracts/upload."""

    __tablename__ = "contract_upload_idempotency"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    idempotency_key: Mapped[str] = mapped_column(String(128), nullable=False, unique=True, index=True)
    contract_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("contracts.id", ondelete="CASCADE"), nullable=False, index=True
    )
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc)
    )

#The actual file can live in filesystem/blob storage while this table stores its metadata.
class ContractDocument(Base):
    __tablename__ = "contract_documents"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    contract_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("contracts.id", ondelete="CASCADE"), index=True)
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    file_path: Mapped[str] = mapped_column(String(500), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(100), nullable=False)
    file_size: Mapped[int] = mapped_column(BigInteger, nullable=False)
    version: Mapped[str] = mapped_column(String(20), default="v1.0")
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    uploaded_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    # Relationships
    contract = relationship("Contract", back_populates="documents")


class ContractExtractedIngredient(Base):
    __tablename__ = "contract_extracted_ingredients"
    __table_args__ = (
        CheckConstraint(
            "status IN ('Pending Review', 'Linked', 'Created New', 'Ignored')",
            name="ck_cei_status",
        ),
        Index('ix_cei_status_confidence', 'status', 'confidence'),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    contract_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("contracts.id", ondelete="CASCADE"), index=True)
    contract_title: Mapped[str | None] = mapped_column(String(500))
    vendor_name: Mapped[str | None] = mapped_column(String(255))
    extracted_name: Mapped[str] = mapped_column(String(255), nullable=False)
    line_category: Mapped[str | None] = mapped_column(String(100))
    extracted_code: Mapped[str | None] = mapped_column(String(50))
    extracted_price: Mapped[float | None] = mapped_column(Numeric(12, 6))
    extracted_unit: Mapped[str | None] = mapped_column(String(20))
    minimum_order_quantity: Mapped[float] = mapped_column(
        Numeric(15, 4),
        nullable=False,
        server_default=text("0"),
    )
    minimum_order_quantity_unit: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
        server_default=text("'0'"),
    )
    confidence: Mapped[int | None] = mapped_column(Integer)
    matched_ingredient_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("ingredients.id", ondelete="SET NULL"), index=True)
    matched_ingredient_name: Mapped[str | None] = mapped_column(String(255))
    match_score: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(50), default="Pending Review", index=True)
    extracted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    review_notes: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    rules: Mapped[dict] = mapped_column(
        JSONB,
        nullable=False,
        default=dict,
        insert_default=dict,
        server_default=text("'{}'::jsonb"),
    )

    # Relationships
    contract = relationship("Contract", back_populates="extracted_ingredients")
    matched_ingredient = relationship("Ingredient", back_populates="extracted_matches")
    ingredient_line_items = relationship("IngredientLineItem", back_populates="contract_extracted_ingredient")
    manufacturing_line_items = relationship("ManufacturingLineItem", back_populates="contract_extracted_ingredient")
    reviewer = relationship("User", foreign_keys=[reviewed_by])
