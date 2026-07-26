import uuid
from datetime import datetime, timezone
from sqlalchemy import String, Integer, Numeric, Boolean, DateTime, ForeignKey, CheckConstraint, Index, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class Product(Base):
    __tablename__ = "products"
    __table_args__ = (
        CheckConstraint("status IN ('Active', 'Discontinued', 'Draft')", name="ck_products_status"),
        CheckConstraint(
            "mapping_type IN ('INDEPENDENT', 'VENDOR_MAPPED')",
            name="ck_products_mapping_type",
        ),
        Index('ix_products_category_status', 'category', 'status'),
        Index('ix_products_vendor_status', 'primary_vendor_id', 'status'),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    sku: Mapped[str] = mapped_column(String(100), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    mapping_type: Mapped[str] = mapped_column(String(30), default="INDEPENDENT", index=True)
    primary_vendor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("vendors.id", ondelete="SET NULL"), index=True)
    primary_vendor_name: Mapped[str | None] = mapped_column(String(255))
    status: Mapped[str] = mapped_column(String(50), default="Active", index=True)
    # Month-year -> unit cost (e.g. {"Apr-2026": 10.25})
    unit_cost: Mapped[dict[str, float] | None] = mapped_column(JSONB)
    target_cost: Mapped[float | None] = mapped_column(Numeric(10, 2))
    margin: Mapped[float | None] = mapped_column(Numeric(5, 2))
    ingredient_count: Mapped[int] = mapped_column(Integer, default=0)
    last_updated: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    created_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    # Relationships
    creator = relationship("User", back_populates="products", foreign_keys=[created_by])
    product_vendors = relationship("ProductVendor", back_populates="product", cascade="all, delete-orphan")
    bom_items = relationship("BOMItem", back_populates="product", cascade="all, delete-orphan")
    cost_models = relationship("CostModel", back_populates="product")


class ProductVendor(Base):
    __tablename__ = "product_vendors"
    __table_args__ = (
        Index('ix_product_vendors_product_primary', 'product_id', 'is_primary'),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True)
    vendor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("vendors.id", ondelete="CASCADE"), index=True)
    vendor_name: Mapped[str | None] = mapped_column(String(255))
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    # Relationships
    product = relationship("Product", back_populates="product_vendors")
    vendor = relationship("Vendor", back_populates="product_vendors")


class BOMItem(Base):
    __tablename__ = "bom_items"
    __table_args__ = (
        Index('ix_bom_product_ingredient', 'product_id', 'ingredient_id'),
        UniqueConstraint('product_id', 'ingredient_id', 'vendor_id', name='uq_bom_product_ingredient_vendor'),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    product_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("products.id", ondelete="CASCADE"), index=True)
    product_name: Mapped[str | None] = mapped_column(String(255))
    ingredient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("ingredients.id", ondelete="CASCADE"), index=True)
    ingredient_name: Mapped[str | None] = mapped_column(String(255))
    vendor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("vendors.id", ondelete="SET NULL"), index=True)
    vendor_name: Mapped[str | None] = mapped_column(String(255))
    quantity: Mapped[float] = mapped_column(Numeric(10, 4), nullable=False)
    unit: Mapped[str] = mapped_column(String(20), nullable=False)
    percentage: Mapped[float | None] = mapped_column(Numeric(5, 2))
    # Month-year -> line total cost (e.g. {"Apr-2026": 12.34})
    cost: Mapped[dict[str, float] | None] = mapped_column(JSONB)
    contract_ref: Mapped[str | None] = mapped_column(String(100))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    # Relationships
    product = relationship("Product", back_populates="bom_items")
    ingredient = relationship("Ingredient", back_populates="bom_items")
    vendor = relationship("Vendor", back_populates="bom_items")
