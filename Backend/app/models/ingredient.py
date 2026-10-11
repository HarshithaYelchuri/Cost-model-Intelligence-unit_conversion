import uuid
from datetime import date, datetime, timezone
from sqlalchemy import String, Integer, Numeric, Boolean, Text, Date, DateTime, ForeignKey, CheckConstraint, Index, UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class Ingredient(Base):
    __tablename__ = "ingredients"
    __table_args__ = (
        CheckConstraint("status IN ('Available', 'Limited', 'Unavailable')", name="ck_ingredients_status"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    category: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    unit: Mapped[str] = mapped_column(String(20), nullable=False)
    current_price: Mapped[float | None] = mapped_column(Numeric(10, 2))
    previous_price: Mapped[float | None] = mapped_column(Numeric(10, 2))
    # Month-year key (e.g. May-2026) -> last ``current_price`` before a publish for that period
    previous_prices_by_period: Mapped[dict | None] = mapped_column(
        JSONB, nullable=True, server_default=text("'{}'::jsonb")
    )
    price_change: Mapped[float | None] = mapped_column(Numeric(5, 2))
    primary_vendor: Mapped[str | None] = mapped_column(String(255))
    origin: Mapped[str | None] = mapped_column(String(100))
    status: Mapped[str] = mapped_column(String(50), default="Available", index=True)
    last_updated: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    # Relationships
    creator = relationship("User", back_populates="ingredients", foreign_keys=[created_by])
    vendor_sources = relationship("IngredientVendorSource", back_populates="ingredient", cascade="all, delete-orphan")
    price_history = relationship("IngredientPriceHistory", back_populates="ingredient", cascade="all, delete-orphan")
    bom_items = relationship("BOMItem", back_populates="ingredient")
    ingredient_line_items = relationship("IngredientLineItem", back_populates="ingredient")
    extracted_matches = relationship("ContractExtractedIngredient", back_populates="matched_ingredient")
    unmapped = relationship("UnmappedIngredient", back_populates="ingredient")


class IngredientVendorSource(Base):
    __tablename__ = "ingredient_vendor_sources"
    __table_args__ = (
        CheckConstraint("status IN ('Active', 'Inactive', 'Pending')", name="ck_ivs_status"),
        Index('ix_ivs_ingredient_primary', 'ingredient_id', 'is_primary'),
        Index('ix_ivs_ingredient_status', 'ingredient_id', 'status'),
        Index('ix_ivs_vendor_status', 'vendor_id', 'status'),
        UniqueConstraint('ingredient_id', 'vendor_id', 'contract_id', name='uq_ivs_ingredient_vendor_contract'),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    ingredient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("ingredients.id", ondelete="CASCADE"), index=True)
    vendor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("vendors.id", ondelete="CASCADE"), index=True)
    vendor_name: Mapped[str | None] = mapped_column(String(255))
    contract_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("contracts.id", ondelete="SET NULL"), index=True)
    contract_ref: Mapped[str | None] = mapped_column(String(255))
    # Month-year -> unit price (e.g. {"Apr-2026": 12.34})
    price: Mapped[dict[str, float]] = mapped_column(JSONB, nullable=False, default=dict)
    unit: Mapped[str] = mapped_column(String(20), nullable=False)
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False)
    lead_time_days: Mapped[int] = mapped_column(Integer, default=0)
    moq: Mapped[float] = mapped_column(Numeric(10, 2), default=0)
    moq_unit: Mapped[str | None] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(50), default="Active", index=True)
    last_negotiated: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    # Relationships
    ingredient = relationship("Ingredient", back_populates="vendor_sources")
    vendor = relationship("Vendor", back_populates="ingredient_vendor_sources")
    contract = relationship("Contract", back_populates="ingredient_vendor_sources")


class IngredientPriceHistory(Base):
    __tablename__ = "ingredient_price_history"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    ingredient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("ingredients.id", ondelete="CASCADE"), index=True)
    vendor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("vendors.id", ondelete="SET NULL"), index=True)
    contract_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("contracts.id", ondelete="SET NULL"), index=True)
    price: Mapped[float] = mapped_column(Numeric(10, 2), nullable=False)
    unit: Mapped[str] = mapped_column(String(20), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), default="USD")
    effective_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    source: Mapped[str | None] = mapped_column(String(100))
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    # Relationships
    ingredient = relationship("Ingredient", back_populates="price_history")

#This suggests the application has a concept of an ingredient that hasn't been cleanly mapped to the master ingredient list yet.
class UnmappedIngredient(Base):
    __tablename__ = "unmapped_ingredients"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    code: Mapped[str | None] = mapped_column(String(50))
    category: Mapped[str | None] = mapped_column(String(100))
    origin: Mapped[str | None] = mapped_column(String(100))
    unit: Mapped[str | None] = mapped_column(String(20))
    current_price: Mapped[float | None] = mapped_column(Numeric(10, 2))
    ingredient_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("ingredients.id", ondelete="SET NULL"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    # Relationships
    ingredient = relationship("Ingredient", back_populates="unmapped")
