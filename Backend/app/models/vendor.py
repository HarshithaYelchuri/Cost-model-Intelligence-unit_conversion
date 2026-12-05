import uuid
from datetime import datetime, timezone
from sqlalchemy import String, Integer, Numeric, Text, DateTime, ForeignKey, JSON, CheckConstraint, Index, Boolean, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class Vendor(Base):
    __tablename__ = "vendors"
    __table_args__ = (
        CheckConstraint("status IN ('Active', 'Inactive', 'Pending')", name="ck_vendors_status"),
        CheckConstraint("risk_score BETWEEN 0 AND 100", name="ck_vendors_risk_score"),
        Index('ix_vendors_category_status', 'category', 'status'),
        Index('ix_vendors_risk_status', 'risk_score', 'status'),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    #The vendor has a unique code.
    code: Mapped[str] = mapped_column(String(50), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    status: Mapped[str] = mapped_column(String(50), nullable=False, default="Active", index=True)
    contact_name: Mapped[str | None] = mapped_column(String(255))
    contact_email: Mapped[str | None] = mapped_column(String(255))
    phone: Mapped[str | None] = mapped_column(String(50))
    address: Mapped[str | None] = mapped_column(Text)
    country: Mapped[str | None] = mapped_column(String(100))
    contract_count: Mapped[int] = mapped_column(Integer, default=0)
    #: Period key (e.g. Apr-2026) -> BOM-aggregated spend; see ``vendor_bom_spend``.
    #monthly intha ani
    total_spend: Mapped[dict[str, float]] = mapped_column(
        JSONB, nullable=False, server_default=text("'{}'::jsonb")
    )
    risk_score: Mapped[int] = mapped_column(Integer, default=0)
    last_activity: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    #A user can create vendors.
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    
    # Soft delete
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    # Relationships
    creator = relationship("User", back_populates="vendors", foreign_keys=[created_by])
    contracts = relationship("Contract", back_populates="vendor")
    product_vendors = relationship("ProductVendor", back_populates="vendor")
    ingredient_vendor_sources = relationship("IngredientVendorSource", back_populates="vendor")
    risk_assessments = relationship("VendorRiskAssessment", back_populates="vendor")
    bom_items = relationship("BOMItem", back_populates="vendor")
    cost_models = relationship("CostModel", back_populates="vendor")


class VendorRiskAssessment(Base):
    __tablename__ = "vendor_risk_assessments"
    __table_args__ = (
        CheckConstraint("risk_level IN ('Critical', 'High', 'Medium', 'Low')", name="ck_vra_risk_level"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    vendor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("vendors.id", ondelete="CASCADE"), index=True)
    vendor_name: Mapped[str | None] = mapped_column(String(255))
    risk_score: Mapped[int] = mapped_column(Integer, default=0)
    cost_variance: Mapped[float | None] = mapped_column(Numeric(5, 2))
    validation_score: Mapped[int | None] = mapped_column(Integer)
    annual_spend: Mapped[float | None] = mapped_column(Numeric(15, 2))
    findings: Mapped[int] = mapped_column(Integer, default=0)
    risk_level: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    risk_factors: Mapped[dict | None] = mapped_column(JSON)
    assessed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    assessed_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    # Relationships
    vendor = relationship("Vendor", back_populates="risk_assessments")
