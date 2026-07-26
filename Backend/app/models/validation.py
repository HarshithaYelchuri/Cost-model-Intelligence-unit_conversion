import uuid
from datetime import datetime, timezone
from sqlalchemy import String, Integer, Text, DateTime, ForeignKey, CheckConstraint, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.dialects.postgresql import JSONB
from app.database import Base


class ValidationReport(Base):
    __tablename__ = "validation_reports"
    __table_args__ = (
        CheckConstraint(
            "status IN ('Passed', 'Failed', 'Pending', 'In Progress')",
            name="ck_vr_status",
        ),
        Index('ix_validation_reports_status_score', 'status', 'overall_score'),
        Index('ix_validation_reports_created_at', 'created_at'),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    cost_model_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("cost_models.id", ondelete="CASCADE"), unique=True, index=True)
    cost_model_name: Mapped[str | None] = mapped_column(String(255))
    vendor_name: Mapped[str | None] = mapped_column(String(255))
    status: Mapped[str] = mapped_column(String(50), nullable=False, default="Pending", index=True)
    overall_score: Mapped[int | None] = mapped_column(Integer)
    discrepancies: Mapped[int] = mapped_column(Integer, default=0)
    total_checks: Mapped[int] = mapped_column(Integer, default=0)
    passed_checks: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    summary_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)

    # Relationships
    cost_model = relationship("CostModel", back_populates="validation_report")
    checks = relationship("ValidationCheck", back_populates="report", cascade="all, delete-orphan")


class ValidationCheck(Base):
    __tablename__ = "validation_checks"
    __table_args__ = (
        CheckConstraint("result IN ('Pass', 'Fail', 'Warning')", name="ck_vc_result"),
        Index('ix_validation_checks_report_result', 'report_id', 'result'),
        Index('ix_validation_checks_report_category', 'report_id', 'category'),
        Index('ix_validation_checks_category_result', 'category', 'result'),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    report_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("validation_reports.id", ondelete="CASCADE"), index=True)
    check_name: Mapped[str] = mapped_column(String(255), nullable=False)
    category: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    result: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    expected: Mapped[str | None] = mapped_column(Text)
    actual: Mapped[str | None] = mapped_column(Text)
    variance: Mapped[str | None] = mapped_column(String(50))
    severity: Mapped[str | None] = mapped_column(String(20))
    clause_ref: Mapped[str | None] = mapped_column(String(255))
    explanation: Mapped[str | None] = mapped_column(Text)
    reviewed_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    # Relationships
    report = relationship("ValidationReport", back_populates="checks")
