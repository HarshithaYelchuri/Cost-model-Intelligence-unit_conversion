import uuid
from datetime import datetime, timezone
from sqlalchemy import String, DateTime, JSON, CheckConstraint, ForeignKey
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database import Base


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "role IN ('admin', 'analyst', 'viewer', 'manager', 'finance')",
            name="ck_users_role",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    avatar: Mapped[str | None] = mapped_column(String(10))
    role: Mapped[str] = mapped_column(String(50), nullable=False, default="analyst")
    department: Mapped[str | None] = mapped_column(String(100))
    phone: Mapped[str | None] = mapped_column(String(50))
    timezone: Mapped[str | None] = mapped_column(String(50), default="UTC")
    preferences: Mapped[dict | None] = mapped_column(JSON, default=dict)
    hashed_password: Mapped[str | None] = mapped_column(String(255))
    is_active: Mapped[bool] = mapped_column(default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    last_login: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    # Relationships
    vendors = relationship("Vendor", back_populates="creator", foreign_keys="Vendor.created_by")
    contracts = relationship("Contract", back_populates="uploader", foreign_keys="Contract.uploaded_by")
    products = relationship("Product", back_populates="creator", foreign_keys="Product.created_by")
    ingredients = relationship("Ingredient", back_populates="creator", foreign_keys="Ingredient.created_by")
    activity_logs = relationship("ActivityLog", back_populates="user")
    notifications = relationship("Notification", back_populates="user")
    pending_actions = relationship("PendingAction", back_populates="assignee")
