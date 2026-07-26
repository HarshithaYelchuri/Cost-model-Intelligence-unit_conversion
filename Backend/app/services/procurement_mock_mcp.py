"""
Mock MCP / connector: returns contract PDF bytes from the repo's data folder.

Skips PDFs whose content was already synced successfully for this connector (tracked in DB by SHA-256).
Processes the first *new* file in lexicographic name order.
"""
from __future__ import annotations

from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging_config import get_logger
from app.models.procurement_mock import ProcurementMockProcessedPdf
from app.utils.generatehash import generate_file_hash

log = get_logger(__name__)

# Backend/ (parent of app/)
_BACKEND_ROOT = Path(__file__).resolve().parent.parent.parent
_PROCUREMENT_ROOT = _BACKEND_ROOT / "data" / "procurement_mock"


def procurement_mock_dir(connector: str) -> Path:
    return _PROCUREMENT_ROOT / connector


async def fetch_next_unprocessed_procurement_pdf(
    db: AsyncSession,
    connector: str,
) -> tuple[bytes, str]:
    """
    Return the first ``*.pdf`` (sorted by name) whose SHA-256 has not been recorded for this connector.

    Raises:
        FileNotFoundError: folder missing, no PDFs, or every PDF in the folder was already synced.
    """
    d = procurement_mock_dir(connector)
    if not d.is_dir():
        raise FileNotFoundError(f"Procurement mock folder does not exist: {d}")
    pdfs = sorted(d.glob("*.pdf"))
    if not pdfs:
        raise FileNotFoundError(f"No PDF files in {d}")

    for path in pdfs:
        content = path.read_bytes()
        file_hash = generate_file_hash(content)
        existing = (
            await db.execute(
                select(ProcurementMockProcessedPdf.id).where(
                    ProcurementMockProcessedPdf.connector == connector,
                    ProcurementMockProcessedPdf.file_hash == file_hash,
                ).limit(1)
            )
        ).scalar_one_or_none()
        if existing is None:
            log.info(
                "Mock procurement MCP selected new file %s (hash=%s…) for %s",
                path.name,
                file_hash[:12],
                connector,
            )
            return content, path.name

    raise FileNotFoundError(
        f"All {len(pdfs)} PDF file(s) in {d} were already synced for connector {connector!r}"
    )


def fetch_next_procurement_pdf(connector: str) -> tuple[bytes, str]:
    """
    Legacy sync helper: first PDF by name only (ignores processed state).

    Prefer :func:`fetch_next_unprocessed_procurement_pdf` for procurement sync.
    """
    d = procurement_mock_dir(connector)
    if not d.is_dir():
        raise FileNotFoundError(f"Procurement mock folder does not exist: {d}")
    pdfs = sorted(d.glob("*.pdf"))
    if not pdfs:
        raise FileNotFoundError(f"No PDF files in {d}")
    path = pdfs[0]
    log.info("Mock procurement MCP fetched %s from %s (no skip list)", path.name, connector)
    return path.read_bytes(), path.name
