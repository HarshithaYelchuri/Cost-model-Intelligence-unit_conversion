import uuid
from datetime import date, datetime, timezone
from sqlalchemy import String, Integer, Numeric, Boolean, Text, Date, DateTime, ForeignKey, CheckConstraint, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy import text
from app.database import Base


class CostModel(Base):
    __tablename__ = "cost_models"
    __table_args__ = (
        CheckConstraint(
            "status IN ("
            "'Draft', 'Pending Validation', 'Validated', 'Rejected', 'Approved', "
            "'UPLOADED', 'EXTRACTED', 'VALIDATED', 'PENDING', 'APPROVED'"
            ")",
            name="ck_cost_models_status",
        ),
        Index('ix_cost_models_vendor_status', 'vendor_id', 'status'),
        Index('ix_cost_models_product_status', 'product_id', 'status'),
        Index('ix_cost_models_period_status', 'period', 'status'),
        Index('ix_cost_models_uploaded_at', 'uploaded_at'),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    vendor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("vendors.id", ondelete="CASCADE"), index=True)
    vendor_name: Mapped[str | None] = mapped_column(String(255))
    product_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True)
    product_name: Mapped[str | None] = mapped_column(String(255))
    contract_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("contracts.id", ondelete="SET NULL"), index=True)
    contract_ref: Mapped[str | None] = mapped_column(String(255))
    version: Mapped[str] = mapped_column(String(20), default="v1.0")
    status: Mapped[str] = mapped_column(String(50), default="Draft", index=True)
    total_cost: Mapped[float | None] = mapped_column(Numeric(15, 2))
    variance: Mapped[float | None] = mapped_column(Numeric(5, 2))
    line_items: Mapped[int] = mapped_column(Integer, default=0)
    target_period: Mapped[str | None] = mapped_column(String(50))
    period: Mapped[str | None] = mapped_column(String(50), index=True)
    region: Mapped[str | None] = mapped_column(String(100))
    ingredients_cost: Mapped[float | None] = mapped_column(Numeric(15, 2))
    total_fob_price: Mapped[float | None] = mapped_column(Numeric(15, 2))
    initiated_on: Mapped[date | None] = mapped_column(Date)
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    uploaded_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    uploaded_by_name: Mapped[str | None] = mapped_column(String(255))
    validated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    validated_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    blob_name: Mapped[str | None] = mapped_column(String(500), nullable=True)
    blob_url: Mapped[str | None] = mapped_column(String(1024), nullable=True)

    # Version control
    parent_version_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("cost_models.id", ondelete="SET NULL"), index=True)
    previous_cost_model_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("cost_models.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    is_current_version: Mapped[bool] = mapped_column(Boolean, default=True)
    version_notes: Mapped[str | None] = mapped_column(Text)

    # Approval workflow
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    approved_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    rejected_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rejected_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    rejection_reason: Mapped[str | None] = mapped_column(Text)

    # Currency support
    currency: Mapped[str] = mapped_column(String(3), default="USD")

    # Soft delete
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    # Relationships
    vendor = relationship("Vendor", back_populates="cost_models")
    product = relationship("Product", back_populates="cost_models")
    contract = relationship("Contract", back_populates="cost_models")
    ingredient_line_items = relationship("IngredientLineItem", back_populates="cost_model", cascade="all, delete-orphan")
    manufacturing_line_items = relationship("ManufacturingLineItem", back_populates="cost_model", cascade="all, delete-orphan")
    freight_line_items = relationship("FreightLineItem", back_populates="cost_model", cascade="all, delete-orphan")
    delivered_pricing_items = relationship("DeliveredPricingItem", back_populates="cost_model", cascade="all, delete-orphan")
    cost_model_line_items = relationship("CostModelLineItem", back_populates="cost_model", cascade="all, delete-orphan")
    validation_report = relationship("ValidationReport", back_populates="cost_model", uselist=False, cascade="all, delete-orphan")

    parent_version = relationship("CostModel", remote_side=[id], foreign_keys=[parent_version_id], backref="child_versions")
    previous_cost_model = relationship(
        "CostModel",
        remote_side=[id],
        foreign_keys=[previous_cost_model_id],
        backref="next_versions",
    )


class IngredientLineItem(Base):
    __tablename__ = "ingredient_line_items"
    __table_args__ = (
        CheckConstraint(
            "status IN ('Approved', 'Flagged', 'Pending', 'Rejected')",
            name="ck_ili_status",
        ),
        CheckConstraint(
            "validation_status IS NULL OR validation_status IN ("
            "'PENDING', 'PASSED', 'FLAGGED', 'UNMATCHED'"
            ")",
            name="ck_ili_validation_status",
        ),
        CheckConstraint(
            "review_status IS NULL OR review_status IN ('PENDING', 'APPROVED')",
            name="ck_ili_review_status",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cost_model_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cost_models.id", ondelete="CASCADE"), index=True)
    ingredient_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("ingredients.id", ondelete="SET NULL"), index=True)
    contract_extracted_ingredient_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("contract_extracted_ingredients.id", ondelete="SET NULL"),
        index=True,
    )
    ingredient_name: Mapped[str] = mapped_column(String(255), nullable=False)
    quantity: Mapped[float | None] = mapped_column(Numeric(10, 4))
    # per-unit prices are often per gram (e.g. 0.0074), so keep 6 decimals
    unit_cost: Mapped[float | None] = mapped_column(Numeric(12, 6))
    units_per_case: Mapped[int | None] = mapped_column(Integer)
    total_cost: Mapped[float | None] = mapped_column(Numeric(10, 2))
    unit: Mapped[str | None] = mapped_column(String(50))
    prior_cost: Mapped[float | None] = mapped_column(Numeric(12, 6))
    rate_of_change: Mapped[float | None] = mapped_column(Numeric(5, 2))
    allowable_change_frequency: Mapped[str | None] = mapped_column(String(50))
    within_acceptance: Mapped[bool] = mapped_column(Boolean, default=True)
    notes: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(50), default="Pending", index=True)
    validation_status: Mapped[str | None] = mapped_column(String(32), nullable=True)
    review_status: Mapped[str | None] = mapped_column(String(32), nullable=True)
    violations: Mapped[list] = mapped_column(JSONB, nullable=False, server_default=text("'[]'::jsonb"))
    source_row_key: Mapped[str | None] = mapped_column(String(512), nullable=True)
    agent_summary: Mapped[str | None] = mapped_column(Text)
    contract_ref: Mapped[str | None] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    cost_model = relationship("CostModel", back_populates="ingredient_line_items")
    ingredient = relationship("Ingredient", back_populates="ingredient_line_items")
    contract_extracted_ingredient = relationship("ContractExtractedIngredient", back_populates="ingredient_line_items")
    review_history = relationship(
        "IngredientLineReviewHistory",
        back_populates="ingredient_line_item",
        cascade="all, delete-orphan",
        order_by="IngredientLineReviewHistory.changed_at",
    )


class IngredientLineReviewHistory(Base):
    __tablename__ = "ingredient_line_review_history"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    ingredient_line_item_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("ingredient_line_items.id", ondelete="CASCADE"),
        index=True,
    )
    previous_review_status: Mapped[str | None] = mapped_column(String(32))
    new_review_status: Mapped[str] = mapped_column(String(32), nullable=False)
    changed_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    note: Mapped[str | None] = mapped_column(Text)

    ingredient_line_item = relationship("IngredientLineItem", back_populates="review_history")


class ManufacturingLineItem(Base):
    __tablename__ = "manufacturing_line_items"
    __table_args__ = (
        CheckConstraint("status IN ('Approved', 'Flagged', 'Pending')", name="ck_mli_status"),
        CheckConstraint(
            "validation_status IS NULL OR validation_status IN ("
            "'PENDING', 'PASSED', 'FLAGGED', 'UNMATCHED'"
            ")",
            name="ck_mli_validation_status",
        ),
        CheckConstraint(
            "review_status IS NULL OR review_status IN ('PENDING', 'APPROVED')",
            name="ck_mli_review_status",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cost_model_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cost_models.id", ondelete="CASCADE"), index=True)
    contract_extracted_ingredient_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("contract_extracted_ingredients.id", ondelete="SET NULL"),
        index=True,
    )
    item: Mapped[str] = mapped_column(String(255), nullable=False)
    cost: Mapped[float | None] = mapped_column(Numeric(10, 2))
    prior_cost: Mapped[float | None] = mapped_column(Numeric(10, 2))
    rate_of_change: Mapped[float | None] = mapped_column(Numeric(5, 2))
    allowable_change_frequency: Mapped[str | None] = mapped_column(String(50))
    noted: Mapped[bool] = mapped_column(Boolean, default=False)
    status: Mapped[str] = mapped_column(String(50), default="Pending", index=True)
    validation_status: Mapped[str | None] = mapped_column(String(32), nullable=True)
    review_status: Mapped[str | None] = mapped_column(String(32), nullable=True)
    violations: Mapped[list] = mapped_column(JSONB, nullable=False, server_default=text("'[]'::jsonb"))
    agent_summary: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    cost_model = relationship("CostModel", back_populates="manufacturing_line_items")
    contract_extracted_ingredient = relationship(
        "ContractExtractedIngredient",
        back_populates="manufacturing_line_items",
    )


class FreightLineItem(Base):
    __tablename__ = "freight_line_items"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cost_model_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cost_models.id", ondelete="CASCADE"), index=True)
    freight_location: Mapped[str] = mapped_column(String(255), nullable=False)
    less_than_10000: Mapped[float | None] = mapped_column(Numeric(10, 2))
    twenty_thousand: Mapped[float | None] = mapped_column(Numeric(10, 2))
    ftl: Mapped[float | None] = mapped_column(Numeric(10, 2))
    target_order_bracket: Mapped[str | None] = mapped_column(String(50))
    freight_per_cs: Mapped[float | None] = mapped_column(Numeric(10, 2))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    cost_model = relationship("CostModel", back_populates="freight_line_items")


class DeliveredPricingItem(Base):
    __tablename__ = "delivered_pricing_items"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cost_model_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cost_models.id", ondelete="CASCADE"), index=True)
    location: Mapped[str] = mapped_column(String(255), nullable=False)
    delivered_price_per_cs: Mapped[float] = mapped_column(Numeric(10, 2), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    cost_model = relationship("CostModel", back_populates="delivered_pricing_items")


class CostModelLineItem(Base):
    __tablename__ = "cost_model_line_items"
    __table_args__ = (
        CheckConstraint("status IN ('Match', 'Variance', 'Discrepancy')", name="ck_cmli_status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cost_model_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cost_models.id", ondelete="CASCADE"), index=True)
    component: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[str | None] = mapped_column(String(100))
    vendor_price: Mapped[float | None] = mapped_column(Numeric(10, 2))
    market_price: Mapped[float | None] = mapped_column(Numeric(10, 2))
    variance: Mapped[float | None] = mapped_column(Numeric(10, 2))
    contract_ref: Mapped[str | None] = mapped_column(String(100))
    status: Mapped[str] = mapped_column(String(50), default="Match", index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    cost_model = relationship("CostModel", back_populates="cost_model_line_items")
