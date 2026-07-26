"""Tracks PDFs already ingested via mock procurement sync (per connector + content hash)."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, ForeignKey, Index, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class ProcurementMockProcessedPdf(Base):
    """
    One row per PDF file content synced from ``data/procurement_mock/{connector}/``.

    Same bytes re-synced are skipped; new files or changed content (new hash) are processed.
    """

    __tablename__ = "procurement_mock_processed_pdfs"
    __table_args__ = (
        UniqueConstraint("connector", "file_hash", name="uq_procurement_mock_connector_hash"),
        Index("ix_procurement_mock_connector", "connector"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    connector: Mapped[str] = mapped_column(String(64), nullable=False)
    file_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    filename: Mapped[str] = mapped_column(String(512), nullable=False)
    contract_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("contracts.id", ondelete="SET NULL"), nullable=True, index=True
    )
    processed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), index=True
    )
