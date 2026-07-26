"""Header OCR/LLM vs. persisted contract row — used for agent routing and optional HITL."""

from __future__ import annotations

import difflib
from datetime import date
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.contract import Contract
from app.models.vendor import Vendor
from app.schemas.contract_azure import ContractRawExtractResponse
from app.services.contract_extraction_azure import azure_contract_extraction_service


def _slug_to_api_type(slug: str | None) -> str | None:
    if not slug:
        return None
    key = slug.lower().strip()
    mapping = {
        "master": "Master Agreement",
        "po": "Purchase Order",
        "amendment": "Amendment",
        "renewal": "Renewal",
    }
    return mapping.get(key)


def _vendor_similarity(a: str | None, b: str | None) -> float:
    x = (a or "").strip().lower()
    y = (b or "").strip().lower()
    if not x or not y:
        return 1.0 if not x and not y else 0.0
    return difflib.SequenceMatcher(None, x, y).ratio()


async def run_header_cross_check(
    db: AsyncSession,
    contract_id: UUID,
    pdf_content: bytes,
    filename: str,
) -> dict[str, Any]:
    """
    Compare ``/raw-extract`` style header fields to the catalog-backed contract row.

    Returns ``needs_hitl`` when vendor similarity is very low (and both sides have text),
    so the graph can pause before expensive full extraction if configured.
    """
    header: ContractRawExtractResponse = await azure_contract_extraction_service.extract_contract_header_from_pdf(
        db, pdf_content, filename
    )

    r = await db.execute(select(Contract).where(Contract.id == contract_id))
    contract = r.scalar_one_or_none()
    if not contract:
        return {
            "warnings": ["Contract row not found"],
            "severity": "high",
            "needs_hitl": True,
            "hitl_kind": "contract_missing",
            "header": header.model_dump(mode="json"),
        }

    vr = await db.execute(select(Vendor).where(Vendor.id == contract.vendor_id))
    vendor = vr.scalar_one_or_none()
    catalog_name = (vendor.name if vendor else "") or ""

    warnings: list[str] = []
    doc_vendor = (header.vendor_name or "").strip()
    stored_vendor = (contract.vendor_name or "").strip() or catalog_name

    v_sim = _vendor_similarity(doc_vendor, stored_vendor)
    if doc_vendor and stored_vendor and v_sim < 0.55:
        warnings.append(
            f"Vendor name mismatch: document suggests '{doc_vendor[:120]}' "
            f"vs stored '{stored_vendor[:120]}' (similarity {v_sim:.2f})."
        )

    inferred_type = _slug_to_api_type(header.contract_type_slug)
    if inferred_type and contract.type and inferred_type != contract.type:
        warnings.append(
            f"Contract type differs: document suggests '{inferred_type}' vs stored '{contract.type}'."
        )

    def _dlabel(d: date | None) -> str:
        return d.isoformat() if d else "—"

    if header.start_date and contract.start_date and header.start_date != contract.start_date:
        warnings.append(
            f"Start date differs: document {_dlabel(header.start_date)} vs stored {_dlabel(contract.start_date)}."
        )
    if header.end_date and contract.end_date and header.end_date != contract.end_date:
        warnings.append(
            f"End date differs: document {_dlabel(header.end_date)} vs stored {_dlabel(contract.end_date)}."
        )

    needs_hitl = False
    severity: str = "none"
    if doc_vendor and stored_vendor and v_sim < 0.35 and len(doc_vendor) > 2 and len(stored_vendor) > 2:
        severity = "high"
        needs_hitl = True
    elif len(warnings) >= 3:
        severity = "high"
        needs_hitl = True
    elif warnings:
        severity = "low"

    return {
        "warnings": warnings,
        "severity": severity,
        "needs_hitl": needs_hitl,
        "hitl_kind": "cross_check_vendor" if needs_hitl else None,
        "header": header.model_dump(mode="json"),
        "vendor_similarity": v_sim,
    }
