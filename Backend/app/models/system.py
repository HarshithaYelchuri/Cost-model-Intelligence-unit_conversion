import uuid
from datetime import datetime, timezone
from sqlalchemy import String, Integer, Numeric, Boolean, Text, DateTime, ForeignKey, JSON, CheckConstraint, Index
from sqlalchemy.orm import Mapped, mapped_column
from app.database import Base


class SystemMetric(Base):
    __tablename__ = "system_metrics"
    __table_args__ = (
        CheckConstraint("status IN ('healthy', 'warning', 'critical')", name="ck_sm_status"),
        Index('ix_system_metrics_name_recorded', 'metric_name', 'recorded_at'),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    metric_name: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    value: Mapped[float] = mapped_column(Numeric(10, 2), nullable=False)
    max_value: Mapped[float | None] = mapped_column(Numeric(10, 2))
    unit: Mapped[str | None] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(20), default="healthy", index=True)
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True)


class SystemAlert(Base):
    __tablename__ = "system_alerts"
    __table_args__ = (
        CheckConstraint("type IN ('error', 'warning', 'info', 'success')", name="ck_sa_type"),
        Index('ix_system_alerts_resolved_created', 'resolved', 'created_at'),
        Index('ix_system_alerts_type_resolved', 'type', 'resolved'),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    type: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    source: Mapped[str | None] = mapped_column(String(100))
    resolved: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    resolved_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))


class JobLog(Base):
    __tablename__ = "job_logs"
    __table_args__ = (
        CheckConstraint(
            "type IN ('extraction', 'validation', 'sync', 'report', 'backup')",
            name="ck_jl_type",
        ),
        CheckConstraint(
            "status IN ('completed', 'running', 'failed', 'queued')",
            name="ck_jl_status",
        ),
        Index('ix_job_logs_type_status', 'type', 'status'),
        Index('ix_job_logs_status_start', 'status', 'start_time'),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    type: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    status: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    start_time: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    end_time: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    duration_seconds: Mapped[int | None] = mapped_column(Integer)
    duration_display: Mapped[str | None] = mapped_column(String(50))
    triggered_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    triggered_by_name: Mapped[str | None] = mapped_column(String(255))
    metadata_: Mapped[dict | None] = mapped_column("metadata", JSON)
    error_message: Mapped[str | None] = mapped_column(Text)
