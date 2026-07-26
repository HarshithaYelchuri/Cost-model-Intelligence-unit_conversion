"""
Contract Extraction Service with Azure Integration

Orchestrates: persist file → Document Intelligence → raw JSON storage → OpenAI → validated DB rows.
Uses flush() only; request-scoped session commits via get_db.
"""
from __future__ import annotations

import asyncio
import functools
import os
import re
from typing import Any, Callable
from datetime import datetime, timezone, date as date_type
from io import BytesIO
from typing import Any, Dict
from uuid import UUID

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.activity import ActivityLog, Notification, PendingAction
from app.models.contract import (
    CONTRACT_EXTRACTED_INGREDIENT_LINE_CATEGORY,
    Contract,
    ContractDocument,
    ContractExtractedIngredient,
    ContractRawExtraction,
    ContractTerm,
    normalize_contract_extracted_line_category,
)
from app.models.vendor import Vendor
from app.services.contract_extracted_ingredient_sync import (
    process_contract_extracted_ingredients_after_extraction,
)
from app.schemas.contract import ContractDocumentResponse, ContractResponse
from app.schemas.contract_azure import ContractRawExtractResponse
from app.schemas.contract_llm_output import (
    ING_ALLOWABLE_CHANGE_FREQUENCY,
    ING_ALLOWABLE_CHANGE_FREQUENCY_PERIOD,
    ING_ALLOWABLE_FREQUENCY_PERIOD,
    ING_MINIMUM_ORDER_QUANTITY,
    ING_MINIMUM_ORDER_QUANTITY_UNIT,
    contract_extracted_ingredient_rules_blob,
    validate_ingredient_table_list,
    validate_llm_parse,
)
from app.services.azure_blob_storage import AzureBlobNotConfiguredError, azure_blob_service
from app.services.azure_document_intelligence import azure_document_intelligence
from app.services.azure_openai_service import azure_openai_service
from app.services.vendor_stats import refresh_vendor_contract_metrics
from app.core.logging_config import get_logger
from app.utils.generatehash import generate_file_hash
from app.services.contract_agent_phases import (
    AGENT_PHASE_COMPLETE,
    AGENT_PHASE_EXTRACTION_RUNNING,
    AGENT_PHASE_FAILED,
    AGENT_PHASE_REEVALUATING,
    AGENT_PHASE_SAVING_INGREDIENTS,
    AGENT_PHASE_SAVING_TERMS,
    AGENT_PHASE_UPLOADED,
    merge_llm_contract_metadata,
    set_agent_pipeline_phase,
)

log = get_logger(__name__)


async def _run_blocking_call(fn: Callable[..., Any], /, *args: Any, **kwargs: Any) -> Any:
    """Run sync/blocking work (Azure SDK, disk I/O) in a thread pool so the event loop stays responsive."""
    if kwargs:
        return await asyncio.to_thread(functools.partial(fn, *args, **kwargs))
    return await asyncio.to_thread(fn, *args)


_MAX_RAW_TABLE_ROWS = 80


_ALLOWED_TERM_CATEGORIES = frozenset(
    {"Pricing", "Volume", "Delivery", "Quality", "Payment", "Penalty"}
)
_CATEGORY_ALIASES = {
    "legal": "Payment",
    "compliance": "Quality",
    "general": "Pricing",
    "order terms": "Volume",
}


def _normalize_term_category(raw: str | None) -> str:
    if not raw:
        return "Pricing"
    s = raw.strip()
    if s in _ALLOWED_TERM_CATEGORIES:
        return s
    key = s.lower()
    return _CATEGORY_ALIASES.get(key, "Pricing")


def _price_to_decimal(value: object) -> float | None:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    s = str(value).strip()
    if not s:
        return None
    for ch in "$€£,":
        s = s.replace(ch, "")
    try:
        return float(s.split()[0]) if s else None
    except ValueError:
        return None


def _rules_int(rules: object, key: str) -> int | None:
    if not isinstance(rules, dict):
        return None
    v = rules.get(key)
    if v is None:
        return None
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def _rules_float(rules: object, key: str) -> float | None:
    if not isinstance(rules, dict):
        return None
    v = rules.get(key)
    if v is None:
        return None
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def _norm_ingredient_match_key(name: object) -> str:
    return " ".join(str(name or "").lower().split())


def _merge_di_table_allowable_into_llm_rows(
    di_rows: list[dict[str, Any]] | None,
    llm_rows: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """
    DI table rows include per-line allowable_change_frequency (OCR). The LLM often overwrites
    these with guesses from narrative clauses. Drop LLM numeric codes and inject DI text into
    notes so normalize_ingredient_row_dict derives period/frequency from the table (see
    contract_llm_output._normalize_ingredient_change_codes).
    """
    if not di_rows or not llm_rows:
        return llm_rows
    di_by_key: dict[str, dict[str, Any]] = {}
    for d in di_rows:
        k = _norm_ingredient_match_key(d.get("ingredient") or d.get("ingredient_name"))
        if k:
            di_by_key[k] = d
    out: list[dict[str, Any]] = []
    for i, row in enumerate(llm_rows):
        r = dict(row)
        di: dict[str, Any] | None = None
        if i < len(di_rows):
            di = di_rows[i]
        if di is None:
            lk = _norm_ingredient_match_key(r.get("ingredient_name") or r.get("name"))
            if lk and lk in di_by_key:
                di = di_by_key[lk]
        if not di:
            out.append(r)
            continue
        ap_di = di.get("allowable_percentage")
        if ap_di is not None and str(ap_di).strip():
            r["allowable_percentage"] = str(ap_di).strip()
        per_di = di.get("allowable_period")
        if per_di is not None and str(per_di).strip():
            r["allowable_period"] = str(per_di).strip()

        acf = di.get("allowable_change_frequency")
        acf_s = str(acf).strip() if acf is not None else ""
        if not acf_s:
            pct = di.get("allowable_percentage")
            per = di.get("allowable_period")
            parts: list[str] = []
            if pct is not None and str(pct).strip():
                parts.append(f"allowable percentage (OCR): {str(pct).strip()}")
            if per is not None and str(per).strip():
                parts.append(f"allowable period (OCR): {str(per).strip()}")
            if parts:
                acf_s = " | ".join(parts)
        if not acf_s:
            out.append(r)
            continue
        r[ING_ALLOWABLE_CHANGE_FREQUENCY] = None
        r[ING_ALLOWABLE_FREQUENCY_PERIOD] = None
        r.pop(ING_ALLOWABLE_CHANGE_FREQUENCY_PERIOD, None)
        prefix = f"Source table OCR — allowable change / % / period: {acf_s}"
        ct = di.get("contract_terms")
        if ct and str(ct).strip():
            prefix += f". Table OCR — contract terms: {str(ct).strip()}"
        notes = (r.get("notes") or "").strip()
        r["notes"] = f"{prefix}. {notes}" if notes else prefix
        out.append(r)
    return out


def _merge_table_and_text_ingredient_rows(
    table_rows: list[dict[str, Any]],
    text_rows: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """
    Build `contract_extracted_ingredients` from table-backed rows **and** full-text LLM rows.

    When Document Intelligence finds a schedule table, we still persist ingredient lines that appear only in
    narrative (schedules in body text, letters, or exhibits) and are not duplicate rows by normalized name.
    """
    seen: set[str] = set()
    out: list[dict[str, Any]] = []
    for row in table_rows:
        k = _norm_ingredient_match_key(row.get("ingredient_name") or row.get("name"))
        if k:
            seen.add(k)
        out.append(row)
    for row in text_rows:
        k = _norm_ingredient_match_key(row.get("ingredient_name") or row.get("name"))
        if k and k in seen:
            continue
        if k:
            seen.add(k)
        out.append(row)
    return out


def _safe_filename(name: str | None) -> str:
    base = os.path.basename(name or "") or "contract.pdf"
    return base if base.lower().endswith(".pdf") else f"{base}.pdf"


def _di_payload_for_storage(extraction_result: dict[str, Any]) -> dict[str, Any]:
    tables = extraction_result.get("tables") or []
    if isinstance(tables, list) and len(tables) > _MAX_RAW_TABLE_ROWS:
        tables = tables[:_MAX_RAW_TABLE_ROWS]
    kv_pairs = extraction_result.get("key_value_pairs") or []
    if isinstance(kv_pairs, list) and len(kv_pairs) > 500:
        kv_pairs = kv_pairs[:500]
    return {
        "full_text": (extraction_result.get("full_text") or "")[:500_000],
        "tables": tables,
        "key_value_pairs": kv_pairs,
        "page_count": extraction_result.get("page_count", 0),
        "confidence": extraction_result.get("confidence", 0.0),
        "source": "azure_document_intelligence",
    }


async def clear_contract_extraction_results(db: AsyncSession, contract_id: UUID) -> None:
    await db.execute(delete(ContractTerm).where(ContractTerm.contract_id == contract_id))
    await db.execute(
        delete(ContractExtractedIngredient).where(
            ContractExtractedIngredient.contract_id == contract_id
        )
    )
    await db.execute(
        delete(ContractRawExtraction).where(ContractRawExtraction.contract_id == contract_id)
    )
    await db.flush()


async def clear_contract_terms_and_extracted_ingredients(
    db: AsyncSession, contract_id: UUID
) -> None:
    """Remove parsed terms and ingredient rows; keep ``ContractRawExtraction`` for retry attempts."""
    await db.execute(delete(ContractTerm).where(ContractTerm.contract_id == contract_id))
    await db.execute(
        delete(ContractExtractedIngredient).where(
            ContractExtractedIngredient.contract_id == contract_id
        )
    )
    await db.flush()


EXTRACTION_HOLD_REASON_MATERIALS = (
    "Required Materials & ingredients fields (unit price, unit, and MOQ details when MOQ applies) "
    "were still missing after multiple extraction attempts. Review or correct line items, or re-run extraction."
)


def _materials_rows_missing_critical_fields(ingredient_rows: list[dict[str, Any]]) -> bool:
    """
    True when any row classified as Materials & ingredients lacks price, unit, or MOQ unit (when MOQ > 0).
    """
    for row in ingredient_rows:
        lc = normalize_contract_extracted_line_category(row.get("line_category") or row.get("cost_category"))
        if lc != CONTRACT_EXTRACTED_INGREDIENT_LINE_CATEGORY:
            continue
        price = row.get("base_price")
        if price is None:
            price = row.get("cost")
        if price is None:
            return True
        try:
            pf = float(price)
        except (TypeError, ValueError):
            return True
        if pf < 0:
            return True
        unit = row.get("unit")
        if unit is None or not str(unit).strip():
            return True
        moq_raw = row.get(ING_MINIMUM_ORDER_QUANTITY) or row.get("moq") or 0
        try:
            moq_val = float(moq_raw)
        except (TypeError, ValueError):
            moq_val = 0.0
        if moq_val > 0:
            moq_u = row.get(ING_MINIMUM_ORDER_QUANTITY_UNIT) or row.get("moq_units")
            if moq_u is None or str(moq_u).strip() in ("", "0"):
                return True
    return False


def _materials_extraction_incomplete_for_hold(
    ingredient_rows: list[dict[str, Any]],
    *,
    strict_materials_extraction: bool,
) -> bool:
    """Whether to treat extraction as failed for web uploads (hold / retries)."""
    if not strict_materials_extraction:
        return False
    if len(ingredient_rows) == 0:
        return True
    return _materials_rows_missing_critical_fields(ingredient_rows)


def _require_di_and_openai() -> None:
    missing: list[str] = []
    if not azure_document_intelligence.is_configured():
        missing.append(
            "AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT and "
            "AZURE_DOCUMENT_INTELLIGENCE_API_KEY (or AZURE_DOCUMENT_INTELLIGENCE_KEY)"
        )
    if not azure_openai_service.is_configured():
        missing.append(
            "AZURE_OPENAI_ENDPOINT (or AZURE_OPENAI_API_BASE) and AZURE_OPENAI_API_KEY"
        )
    if missing:
        raise ValueError(
            "Azure contract extraction is not fully configured. Set: " + "; ".join(missing)
        )


def _require_openai_only() -> None:
    if not azure_openai_service.is_configured():
        raise ValueError(
            "Azure contract extraction is not fully configured. Set: "
            "AZURE_OPENAI_ENDPOINT (or AZURE_OPENAI_API_BASE) and AZURE_OPENAI_API_KEY"
        )


async def load_latest_contract_pdf_bytes(db: AsyncSession, contract_id: UUID) -> tuple[bytes, str]:
    """
    Load the newest ``ContractDocument`` bytes for reprocessing or agent resume (local path or Azure blob).
    """
    doc_result = await db.execute(
        select(ContractDocument)
        .where(ContractDocument.contract_id == contract_id)
        .order_by(ContractDocument.uploaded_at.desc())
        .limit(1)
    )
    latest_doc = doc_result.scalar_one_or_none()
    if not latest_doc:
        raise ValueError("No uploaded document found for this contract")
    filename = latest_doc.file_name or "contract.pdf"
    doc_fp = (latest_doc.file_path or "").strip()
    if doc_fp and os.path.isfile(doc_fp):

        def _read_local() -> tuple[bytes, str]:
            with open(doc_fp, "rb") as f:
                return f.read(), filename

        return await _run_blocking_call(_read_local)
    if doc_fp.lower().startswith("https://") and "blob.core.windows.net" in doc_fp.lower():
        try:
            data = await _run_blocking_call(azure_blob_service.download_blob_from_stored_url, doc_fp)
            return data, filename
        except AzureBlobNotConfiguredError as e:
            raise ValueError(f"Could not download contract from blob: {e}") from e
        except Exception as e:
            raise ValueError(f"Could not load contract file from blob URL: {e!s}") from e
    try:
        blob_bytes = await _run_blocking_call(azure_blob_service.download_contract, contract_id, filename)
        return blob_bytes, filename
    except AzureBlobNotConfiguredError as e:
        raise ValueError(f"Could not download contract from storage: {e}") from e
    except Exception as e:
        raise ValueError(f"Could not load contract file from storage: {e!s}") from e


class AzureContractExtractionService:
    """Orchestrates contract extraction using Azure services."""

    async def _persist_contract_file(
        self,
        db: AsyncSession,
        contract_id: UUID,
        contract: Contract,
        pdf_content: bytes,
        filename: str,
        user_id: UUID | None,
    ) -> str:
        """Upload to blob if configured; otherwise save under UPLOAD_DIR. Returns stored URL or path."""
        fn = _safe_filename(filename)
        mime = "application/pdf"
        size = len(pdf_content)

        if azure_blob_service.is_configured():
            blob_url = await _run_blocking_call(
                azure_blob_service.upload_contract,
                contract_id,
                BytesIO(pdf_content),
                fn,
                content_type=mime,
            )
            contract.file_path = blob_url
            doc = ContractDocument(
                contract_id=contract_id,
                file_name=fn,
                file_path=blob_url,
                mime_type=mime,
                file_size=size,
                uploaded_by=user_id,
            )
            db.add(doc)
            await db.flush()
            return blob_url

        upload_dir = os.path.join(settings.UPLOAD_DIR, "contracts", str(contract_id))
        local_path = os.path.join(upload_dir, fn)

        def _write_local_upload() -> str:
            os.makedirs(upload_dir, exist_ok=True)
            with open(local_path, "wb") as f:
                f.write(pdf_content)
            return local_path

        local_path_res = await _run_blocking_call(_write_local_upload)
        contract.file_path = local_path_res
        doc = ContractDocument(
            contract_id=contract_id,
            file_name=fn,
            file_path=local_path_res,
            mime_type=mime,
            file_size=size,
            uploaded_by=user_id,
        )
        db.add(doc)
        await db.flush()
        return local_path_res

    async def _resolve_document_url(self, contract: Contract, contract_id: UUID) -> str:
        if not contract.file_path:
            return ""
        fp = contract.file_path
        if not fp.startswith("http"):
            return ""
        if not azure_blob_service.is_configured():
            return ""
        try:
            return await _run_blocking_call(
                azure_blob_service.get_read_sas_url_for_stored_blob_url,
                fp,
                expiry_hours=24,
            )
        except (RuntimeError, AzureBlobNotConfiguredError, ValueError, Exception) as e:
            log.debug("SAS URL not available: %s", e)
            return ""

    async def get_contract_preview_data(
        self,
        db: AsyncSession,
        contract_id: UUID,
    ) -> Dict[str, Any]:
        contract_result = await db.execute(select(Contract).where(Contract.id == contract_id))
        contract = contract_result.scalar_one_or_none()
        if not contract:
            raise ValueError(f"Contract {contract_id} not found")

        document_url = await self._resolve_document_url(contract, contract_id)

        terms_result = await db.execute(
            select(ContractTerm).where(ContractTerm.contract_id == contract_id)
        )
        terms = terms_result.scalars().all()

        ingredients_result = await db.execute(
            select(ContractExtractedIngredient).where(
                ContractExtractedIngredient.contract_id == contract_id
            )
        )
        extracted_ingredients = ingredients_result.scalars().all()

        total_terms = len(terms)
        verified_terms = sum(1 for t in terms if t.status == "Verified")
        needs_review_terms = sum(1 for t in terms if t.status == "Needs Review")

        total_ingredients = len(extracted_ingredients)
        linked_ingredients = sum(1 for i in extracted_ingredients if i.status == "Linked")
        pending_ingredients = sum(1 for i in extracted_ingredients if i.status == "Pending Review")

        doc_url: str | None = document_url if document_url else None

        return {
            "contract": {
                "id": contract.id,
                "title": contract.title,
                "vendor_name": contract.vendor_name,
                "status": contract.status,
                "ai_confidence": contract.ai_confidence,
                "start_date": contract.start_date,
                "end_date": contract.end_date,
                "total_value": float(contract.total_value) if contract.total_value is not None else None,
                "contract_metadata": contract.contract_metadata or {},
            },
            "document_url": doc_url or None,
            "terms": [
                {
                    "id": t.id,
                    "contract_id": t.contract_id,
                    "clause": t.clause,
                    "category": t.category,
                    "extracted_value": t.extracted_value,
                    "confidence": t.confidence,
                    "page_ref": t.page_ref,
                    "status": t.status,
                    "extracted_at": t.created_at,
                    "verified_by": t.verified_by,
                    "verified_at": t.verified_at,
                }
                for t in terms
            ],
            "extracted_ingredients": [
                {
                    "id": i.id,
                    "extracted_name": i.extracted_name,
                    "line_category": i.line_category,
                    "extracted_code": i.extracted_code,
                    "extracted_price": float(i.extracted_price) if i.extracted_price else None,
                    "extracted_unit": i.extracted_unit,
                    "minimum_order_quantity": float(i.minimum_order_quantity),
                    "minimum_order_quantity_unit": i.minimum_order_quantity_unit,
                    "allowable_change_frequency": _rules_float(i.rules, "allowable_change_frequency"),
                    "allowable_frequency_period": _rules_int(i.rules, "allowable_change_period")
                    or _rules_int(i.rules, "allowable_frequency_period"),
                    "confidence": i.confidence,
                    "matched_ingredient_id": i.matched_ingredient_id,
                    "matched_ingredient_name": i.matched_ingredient_name,
                    "match_score": i.match_score,
                    "status": i.status,
                    "reviewed_by": i.reviewed_by,
                    "reviewed_at": i.reviewed_at,
                    "review_notes": i.review_notes,
                }
                for i in extracted_ingredients
            ],
            "review_stats": {
                "total_terms": total_terms,
                "verified_terms": verified_terms,
                "needs_review_terms": needs_review_terms,
                "total_ingredients": total_ingredients,
                "linked_ingredients": linked_ingredients,
                "pending_ingredients": pending_ingredients,
                "completion_percentage": int(
                    (verified_terms + linked_ingredients)
                    / (total_terms + total_ingredients)
                    * 100
                )
                if (total_terms + total_ingredients) > 0
                else 0,
            },
        }

    async def build_idempotent_upload_response(self, db: AsyncSession, contract_id: UUID) -> dict[str, Any]:
        """Rebuild the full upload JSON for a completed idempotent replay."""
        contract = (
            await db.execute(select(Contract).where(Contract.id == contract_id))
        ).scalar_one_or_none()
        if not contract:
            raise ValueError(f"Contract {contract_id} not found")
        tcount = int(
            await db.scalar(
                select(func.count())
                .select_from(ContractTerm)
                .where(ContractTerm.contract_id == contract_id)
            )
            or 0
        )
        icount = int(
            await db.scalar(
                select(func.count())
                .select_from(ContractExtractedIngredient)
                .where(ContractExtractedIngredient.contract_id == contract_id)
            )
            or 0
        )
        raw = (
            await db.execute(
                select(ContractRawExtraction)
                .where(ContractRawExtraction.contract_id == contract_id)
                .order_by(ContractRawExtraction.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        page_count = 0
        di_confidence = 0.0
        if raw and isinstance(raw.payload, dict):
            page_count = int(raw.payload.get("page_count") or 0)
            try:
                di_confidence = float(raw.payload.get("confidence") or 0.0)
            except (TypeError, ValueError):
                di_confidence = 0.0
        fp = contract.file_path or ""
        blob_url = fp if fp.startswith("http") else None
        summary = {
            "terms_extracted": tcount,
            "ingredients_extracted": icount,
            "confidence": di_confidence if tcount or icount else (contract.ai_confidence or 0) / 100.0,
            "page_count": page_count,
        }
        return await self.build_full_upload_response(
            db,
            contract_id,
            blob_url=blob_url,
            extraction_summary=summary,
            pending_reviews=tcount + icount,
            status="success",
            message="Previously processed upload (idempotent replay).",
        )

    async def extract_contract_header_from_pdf(
        self,
        db: AsyncSession,
        pdf_content: bytes,
        filename: str | None,
    ) -> ContractRawExtractResponse:
        """
        Header-level extraction (same logic as POST /contracts/raw-extract).
        Shared by manual raw-extract and procurement mock sync.
        """
        fn = filename or "contract.pdf"
        file_hash = generate_file_hash(pdf_content)

        cached_raw_row = (
            await db.execute(
                select(ContractRawExtraction)
                .where(ContractRawExtraction.file_hash == file_hash)
                .order_by(ContractRawExtraction.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()

        cached_payload: dict | None = None
        if cached_raw_row and isinstance(cached_raw_row.payload, dict):
            if str(cached_raw_row.payload.get("full_text") or "").strip():
                cached_payload = cached_raw_row.payload

        def _norm(s: str) -> str:
            return " ".join((s or "").lower().replace("\n", " ").split())

        def _strip_label(val: str) -> str:
            v = (val or "").strip()
            for prefix in ("vendor", "manufacturer", "supplier", "seller", "contractor", "from", "to"):
                p = f"{prefix}:"
                if v.lower().startswith(p):
                    return v[len(p) :].strip()
            return v

        def _first_best_kv(kvs: list[dict], keys: list[str]) -> str | None:
            for kw in keys:
                kw_n = _norm(kw)
                for row in kvs:
                    k = _norm(str(row.get("key") or ""))
                    if not k:
                        continue
                    if kw_n in k:
                        val = _strip_label(str(row.get("value") or ""))
                        if val:
                            return val
            return None

        def _infer_vendor_from_kv(kvs: list[dict]) -> str | None:
            if not kvs:
                return None
            preferred_keys = [
                "vendor",
                "counterparty",
                "manufacturer",
                "supplier",
                "seller",
                "contractor",
                "pricing by",
                "issued by",
                "agreement by",
            ]
            vendor = _first_best_kv(kvs, preferred_keys)
            if vendor:
                return vendor
            vendor_from = _first_best_kv(kvs, ["from"])
            if vendor_from:
                return vendor_from
            return _first_best_kv(kvs, ["to"]) or None

        try:
            if cached_payload is not None:
                log.info("DI cache used for header extract file_hash=%s", file_hash)
                extraction_result: dict = cached_payload
            else:
                if not azure_document_intelligence.is_configured():
                    return ContractRawExtractResponse(
                        message="Azure Document Intelligence is not configured. Returning empty header fields."
                    )

                log.info("DI executed for header extract file_hash=%s", file_hash)
                extraction_result = await _run_blocking_call(
                    azure_document_intelligence.extract_contract_content,
                    pdf_content,
                )

                raw_row = ContractRawExtraction(
                    contract_id=None,
                    payload=_di_payload_for_storage(extraction_result),
                    file_hash=file_hash,
                )
                db.add(raw_row)
                await db.flush()

            contract_text = extraction_result.get("full_text") or ""
            if not str(contract_text).strip():
                return ContractRawExtractResponse(message="No OCR text found in the PDF.")

            kv_pairs = extraction_result.get("key_value_pairs") or []
            vendor_kv = _infer_vendor_from_kv(kv_pairs)

            inferred: dict[str, object] | None = None
            if azure_openai_service.is_configured():
                log.info("OpenAI header inference executed for header extract file_hash=%s", file_hash)
                inferred = await _run_blocking_call(
                    azure_openai_service.infer_contract_header_metadata,
                    contract_text=str(contract_text),
                    filename_hint=fn,
                )
            else:
                log.info("OpenAI header inference skipped (not configured) file_hash=%s", file_hash)

            allowed_type_slugs = {"master", "po", "amendment", "renewal"}
            vendor_name = None
            contract_type_slug = None
            raw_start = None
            raw_end = None
            contract_title = None

            if inferred and isinstance(inferred, dict):
                vendor_name = inferred.get("vendor_name") or None
                contract_type_slug = inferred.get("contract_type_slug") or None
                raw_start = inferred.get("start_date") or None
                raw_end = inferred.get("end_date") or None
                contract_title = inferred.get("contract_title") or None

            if not vendor_name and vendor_kv:
                vendor_name = vendor_kv

            if not vendor_name:
                # Prefer flexible patterns (OCR often omits line breaks before labels).
                head_text = str(contract_text)[:25000]
                direct_patterns = [
                    r"(?i)manufacturer\s*name\s*[:]\s*(?P<val>[^\r\n|]{2,200})",
                    r"(?i)manufacturer\s*[:]\s*(?P<val>[^\r\n|]{2,200})",
                    r"(?i)mfg\.?\s*[:]\s*(?P<val>[^\r\n|]{2,200})",
                    r"(?i)supplier\s*[:]\s*(?P<val>[^\r\n|]{2,200})",
                    r"(?:^|\n)\s*manufacturer\s*:\s*(?P<val>[^\r\n]{2,200})",
                    r"(?:^|\n)\s*supplier\s*:\s*(?P<val>[^\r\n]{2,200})",
                    r"(?:^|\n)\s*vendor\s*:\s*(?P<val>[^\r\n]{2,200})",
                    r"(?:^|\n)\s*counterparty\s*:\s*(?P<val>[^\r\n]{2,200})",
                    r"(?:^|\n)\s*contractor\s*:\s*(?P<val>[^\r\n]{2,200})",
                    r"(?:^|\n)\s*from\s*:\s*(?P<val>[^\r\n]{2,200})",
                    r"(?:^|\n)\s*to\s*:\s*(?P<val>[^\r\n]{2,200})",
                ]
                for pat in direct_patterns:
                    m = re.search(pat, head_text)
                    if not m:
                        continue
                    val = (m.group("val") or "").strip()
                    if val:
                        vendor_name = val.split("  ")[0].strip()
                        for noise in ("|", "•"):
                            if noise in vendor_name:
                                vendor_name = vendor_name.split(noise)[0].strip()
                        break

            if not contract_title:
                contract_title = _first_best_kv(kv_pairs, ["title", "contract title", "subject"])

            if contract_type_slug not in allowed_type_slugs:
                contract_type_slug = None

            start_date = None
            end_date = None
            try:
                if raw_start:
                    start_date = date_type.fromisoformat(str(raw_start))
            except ValueError:
                start_date = None
            try:
                if raw_end:
                    end_date = date_type.fromisoformat(str(raw_end))
            except ValueError:
                end_date = None

            return ContractRawExtractResponse(
                vendor_name=vendor_name,
                contract_type_slug=contract_type_slug,
                start_date=start_date,
                end_date=end_date,
                contract_title=contract_title,
            )
        except Exception as e:
            return ContractRawExtractResponse(message=f"Raw header extraction failed: {e!s}")

    async def build_full_upload_response(
        self,
        db: AsyncSession,
        contract_id: UUID,
        *,
        blob_url: str | None,
        extraction_summary: dict[str, Any],
        pending_reviews: int,
        status: str,
        message: str,
    ) -> dict[str, Any]:
        c_result = await db.execute(select(Contract).where(Contract.id == contract_id))
        contract = c_result.scalar_one_or_none()
        if not contract:
            raise ValueError(f"Contract {contract_id} not found")

        doc_result = await db.execute(
            select(ContractDocument)
            .where(ContractDocument.contract_id == contract_id)
            .order_by(ContractDocument.uploaded_at.desc())
            .limit(1)
        )
        latest_doc = doc_result.scalar_one_or_none()

        preview = await self.get_contract_preview_data(db, contract_id)

        cm = contract.contract_metadata if isinstance(contract.contract_metadata, dict) else {}
        return {
            "contract_id": contract_id,
            "status": status,
            "blob_url": blob_url,
            "extraction_summary": extraction_summary,
            "pending_reviews": pending_reviews,
            "message": message,
            "extraction_pending": False,
            "extraction_hold": contract.status == "On Hold",
            "extraction_hold_message": cm.get("extraction_hold_reason")
            if contract.status == "On Hold"
            else None,
            "contract": ContractResponse.model_validate(contract).model_dump(mode="json"),
            "document": ContractDocumentResponse.model_validate(latest_doc).model_dump(mode="json")
            if latest_doc
            else None,
            "document_url": preview["document_url"] or None,
            "terms": preview["terms"],
            "extracted_ingredients": preview["extracted_ingredients"],
            "review_stats": preview["review_stats"],
        }

    async def build_pending_upload_response(
        self,
        db: AsyncSession,
        contract_id: UUID,
        *,
        message: str = "Extraction is running — status updates as each pipeline stage completes.",
    ) -> dict[str, Any]:
        """Minimal upload payload while background extraction is in progress (client polls GET /contracts/{id})."""
        c_result = await db.execute(select(Contract).where(Contract.id == contract_id))
        contract = c_result.scalar_one_or_none()
        if not contract:
            raise ValueError(f"Contract {contract_id} not found")
        empty_stats = {
            "total_terms": 0,
            "verified_terms": 0,
            "needs_review_terms": 0,
            "total_ingredients": 0,
            "linked_ingredients": 0,
            "pending_ingredients": 0,
            "completion_percentage": 0,
        }
        return {
            "contract_id": contract_id,
            "status": "processing",
            "blob_url": None,
            "extraction_summary": {
                "terms_extracted": 0,
                "ingredients_extracted": 0,
                "confidence": 0.0,
                "page_count": 0,
            },
            "pending_reviews": 0,
            "message": message,
            "extraction_pending": True,
            "extraction_hold": False,
            "extraction_hold_message": None,
            "contract": ContractResponse.model_validate(contract).model_dump(mode="json"),
            "document": None,
            "document_url": None,
            "terms": [],
            "extracted_ingredients": [],
            "review_stats": empty_stats,
        }

    async def persist_contract_pdf_only(
        self,
        db: AsyncSession,
        contract_id: UUID,
        pdf_content: bytes,
        filename: str,
        user_id: UUID | None = None,
        *,
        commit_pipeline_progress: bool = False,
    ) -> str:
        """
        Store the PDF (blob or local) and attach ``ContractDocument`` without running DI/LLM.

        Used by the LangGraph agent when pausing for cross-check HITL before full extraction.
        """
        contract_result = await db.execute(select(Contract).where(Contract.id == contract_id))
        contract = contract_result.scalar_one_or_none()
        if not contract:
            raise ValueError(f"Contract {contract_id} not found")
        contract.status = "AI Processing"
        await db.flush()
        stored_ref = await self._persist_contract_file(
            db, contract_id, contract, pdf_content, filename, user_id
        )
        await set_agent_pipeline_phase(
            db, contract, AGENT_PHASE_UPLOADED, commit=commit_pipeline_progress
        )
        await db.flush()
        return stored_ref

    async def process_contract_upload(
        self,
        db: AsyncSession,
        contract_id: UUID,
        pdf_content: bytes,
        filename: str,
        user_id: UUID | None = None,
        user_name: str = "",
        *,
        reprocess: bool = False,
        strict_materials_extraction: bool = False,
        commit_pipeline_progress: bool = False,
        file_already_persisted: bool = False,
    ) -> Dict[str, Any]:
        log.info(
            "Extraction pipeline start contract_id=%s reprocess=%s strict_materials=%s commit_phases=%s file_persisted=%s filename=%s bytes=%s",
            contract_id,
            reprocess,
            strict_materials_extraction,
            commit_pipeline_progress,
            file_already_persisted,
            (filename or "")[:120],
            len(pdf_content),
        )
        cp = commit_pipeline_progress

        if reprocess:
            await clear_contract_extraction_results(db, contract_id)

        contract_result = await db.execute(select(Contract).where(Contract.id == contract_id))
        contract = contract_result.scalar_one_or_none()
        if not contract:
            raise ValueError(f"Contract {contract_id} not found")

        vendor_result = await db.execute(select(Vendor).where(Vendor.id == contract.vendor_id))
        vendor = vendor_result.scalar_one_or_none()
        # Prefer name as stored on the contract (e.g. document/OCR) over catalog row for extraction context
        vendor_name = (contract.vendor_name or "").strip() or (
            vendor.name if vendor else ""
        ) or "Unknown Vendor"

        if reprocess:
            contract.status = "AI Processing"
            await db.flush()

        # Shared DI cache: we compute a deterministic file_hash so `/raw-extract` and
        # `/upload` can reuse the same Document Intelligence extraction payload.
        file_hash = generate_file_hash(pdf_content)
        cached_raw_row = (
            await db.execute(
                select(ContractRawExtraction)
                .where(ContractRawExtraction.file_hash == file_hash)
                .order_by(ContractRawExtraction.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        cached_payload: dict[str, Any] | None = None
        if cached_raw_row and isinstance(cached_raw_row.payload, dict):
            # Guard against older/incomplete cached rows.
            if str(cached_raw_row.payload.get("full_text") or "").strip():
                cached_payload = cached_raw_row.payload

        if cached_payload is None and not azure_document_intelligence.is_configured():
            log.warning("Azure Document Intelligence not configured - skipping AI extraction")
            contract.status = "AI Processing"
            await db.flush()
            stored_path = await self._persist_contract_file(
                db, contract_id, contract, pdf_content, filename, user_id
            )
            contract.status = "Pending Review"
            contract.ai_confidence = 0
            contract.extracted_terms = 0
            contract.last_modified = datetime.now(timezone.utc)
            await db.flush()
            await refresh_vendor_contract_metrics(db, contract.vendor_id)
            summary = {
                "terms_extracted": 0,
                "ingredients_extracted": 0,
                "confidence": 0.0,
                "page_count": 0,
            }
            return await self.build_full_upload_response(
                db,
                contract_id,
                blob_url=stored_path if stored_path.startswith("http") else None,
                extraction_summary=summary,
                pending_reviews=0,
                status="uploaded",
                message=(
                    "Contract file stored. Azure Document Intelligence is not configured — "
                    "set endpoint and API key to enable automatic extraction."
                ),
            )

        # OpenAI parsing is always required for full extraction.
        _require_openai_only()
        # DI execution is only required on cache miss.
        if cached_payload is None:
            _require_di_and_openai()

        try:
            if not reprocess:
                contract.status = "AI Processing"
                await db.flush()
                if file_already_persisted and (contract.file_path or "").strip():
                    stored_ref = contract.file_path or ""
                    await set_agent_pipeline_phase(db, contract, AGENT_PHASE_UPLOADED, commit=cp)
                else:
                    stored_ref = await self._persist_contract_file(
                        db, contract_id, contract, pdf_content, filename, user_id
                    )
                    await set_agent_pipeline_phase(db, contract, AGENT_PHASE_UPLOADED, commit=cp)
            else:
                stored_ref = contract.file_path or ""

            if cached_payload is not None:
                extraction_payload = cached_payload
                full_text = extraction_payload.get("full_text", "")
                confidence = float(extraction_payload.get("confidence") or 0.0)
                page_count = int(extraction_payload.get("page_count") or 0)
                log.info(
                    "DI cache used contract_id=%s file_hash=%s raw_extraction_id=%s",
                    contract_id,
                    file_hash,
                    getattr(cached_raw_row, "id", None),
                )
            else:
                extraction_result = await _run_blocking_call(
                    azure_document_intelligence.extract_contract_content,
                    pdf_content,
                )
                full_text = extraction_result.get("full_text", "")
                confidence = float(extraction_result.get("confidence") or 0.0)
                page_count = int(extraction_result.get("page_count") or 0)
                extraction_payload = _di_payload_for_storage(extraction_result)
                log.info("DI executed contract_id=%s file_hash=%s", contract_id, file_hash)

            raw_row = ContractRawExtraction(
                contract_id=contract_id,
                payload=extraction_payload,
                file_hash=file_hash,
            )
            db.add(raw_row)
            await db.flush()
            await set_agent_pipeline_phase(db, contract, AGENT_PHASE_EXTRACTION_RUNNING, commit=cp)

            max_attempts = 3 if strict_materials_extraction else 1
            terms_created = 0
            ingredients_created = 0
            enhanced_ingredients: list[dict[str, Any]] = []

            for attempt in range(max_attempts):
                if attempt > 0:
                    await clear_contract_terms_and_extracted_ingredients(db, contract_id)

                await set_agent_pipeline_phase(
                    db, contract, AGENT_PHASE_REEVALUATING, attempt=attempt + 1, commit=cp
                )

                parsed_raw = await _run_blocking_call(
                    azure_openai_service.parse_contract_terms,
                    full_text,
                    vendor_name,
                    contract.title,
                )
                terms_list, ingredients_from_text, metadata = validate_llm_parse(parsed_raw)

                ingredient_pricing = await _run_blocking_call(
                    azure_document_intelligence.parse_ingredient_pricing_table_from_tables,
                    extraction_payload.get("tables") or [],
                )
                if ingredient_pricing:
                    parsed_table = await _run_blocking_call(
                        azure_openai_service.parse_ingredient_pricing_from_table,
                        ingredient_pricing,
                        full_text,
                    )
                    merged_table = _merge_di_table_allowable_into_llm_rows(
                        ingredient_pricing,
                        parsed_table,
                    )
                    table_validated = validate_ingredient_table_list(merged_table)
                    enhanced_ingredients = _merge_table_and_text_ingredient_rows(
                        table_validated,
                        ingredients_from_text,
                    )
                else:
                    enhanced_ingredients = ingredients_from_text

                if metadata.get("effective_date"):
                    try:
                        contract.start_date = date_type.fromisoformat(str(metadata["effective_date"]))
                    except (TypeError, ValueError):
                        pass

                merge_llm_contract_metadata(contract, metadata if isinstance(metadata, dict) else {})

                contract.ai_confidence = int(confidence * 100)

                await set_agent_pipeline_phase(db, contract, AGENT_PHASE_SAVING_TERMS, commit=cp)

                terms_created = 0
                for idx, term_data in enumerate(terms_list):
                    conf = int(term_data.get("confidence") or 0)
                    conf = max(0, min(100, conf))
                    term = ContractTerm(
                        contract_id=contract_id,
                        clause=(term_data.get("clause") or f"Clause {idx + 1}")[:255],
                        category=_normalize_term_category(term_data.get("category")),
                        extracted_value=term_data.get("extracted_value") or "",
                        confidence=conf,
                        page_ref=(term_data.get("page_ref") or "")[:100] or None,
                        status="Needs Review",
                    )
                    db.add(term)
                    terms_created += 1
                await db.flush()

                contract.extracted_terms = terms_created

                await set_agent_pipeline_phase(db, contract, AGENT_PHASE_SAVING_INGREDIENTS, commit=cp)

                ingredients_created = 0
                for ing_data in enhanced_ingredients:
                    ing_name = ing_data.get("ingredient_name") or ing_data.get("name") or ""

                    ic = int(ing_data.get("confidence") or 85)
                    ic = max(0, min(100, ic))
                    code_val = ing_data.get("code")
                    lc_src = ing_data.get("line_category") or ing_data.get("cost_category")
                    lc_norm = normalize_contract_extracted_line_category(lc_src)
                    moq_raw = ing_data.get(ING_MINIMUM_ORDER_QUANTITY, 0)
                    try:
                        moq_val = float(moq_raw)
                    except (TypeError, ValueError):
                        moq_val = 0.0
                    if moq_val < 0:
                        moq_val = 0.0
                    moq_unit = ing_data.get(ING_MINIMUM_ORDER_QUANTITY_UNIT)
                    moq_unit_s = "0" if moq_unit is None else (str(moq_unit).strip()[:100] or "0")
                    extracted_ing = ContractExtractedIngredient(
                        contract_id=contract_id,
                        contract_title=contract.title,
                        vendor_name=vendor_name,
                        extracted_name=(ing_name[:255] if ing_name else "Unknown"),
                        line_category=lc_norm,
                        extracted_code=(str(code_val)[:50] if code_val else None),
                        extracted_price=_price_to_decimal(
                            ing_data.get("base_price")
                            if ing_data.get("base_price") is not None
                            else ing_data.get("cost")
                        ),
                        extracted_unit=(str(ing_data.get("unit") or "")[:20] or None),
                        minimum_order_quantity=moq_val,
                        minimum_order_quantity_unit=moq_unit_s,
                        confidence=ic,
                        matched_ingredient_id=None,
                        matched_ingredient_name=None,
                        match_score=None,
                        status="Pending Review",
                        rules=contract_extracted_ingredient_rules_blob(ing_data),
                    )
                    db.add(extracted_ing)
                    await db.flush()
                    ingredients_created += 1

                await process_contract_extracted_ingredients_after_extraction(db, contract_id)

                await db.flush()

                if not _materials_extraction_incomplete_for_hold(
                    enhanced_ingredients,
                    strict_materials_extraction=strict_materials_extraction,
                ):
                    break
                log.warning(
                    "Materials extraction incomplete contract_id=%s attempt %s/%s",
                    contract_id,
                    attempt + 1,
                    max_attempts,
                )

            incomplete_final = _materials_extraction_incomplete_for_hold(
                enhanced_ingredients,
                strict_materials_extraction=strict_materials_extraction,
            )
            if strict_materials_extraction and incomplete_final:
                contract.status = "On Hold"
                hm = dict(contract.contract_metadata or {})
                hm["materials_extraction_incomplete"] = True
                hm["extraction_hold_reason"] = EXTRACTION_HOLD_REASON_MATERIALS
                contract.contract_metadata = hm
                final_message = (
                    f"Extraction ran {max_attempts} time(s), but required Materials & ingredients fields "
                    "(price, unit, MOQ where applicable) are still incomplete. "
                    "The contract is On Hold until line items are corrected or extraction succeeds — "
                    "approval is disabled."
                )
            else:
                contract.status = "Pending Review"
                hm = dict(contract.contract_metadata or {})
                hm.pop("extraction_hold_reason", None)
                hm.pop("materials_extraction_incomplete", None)
                contract.contract_metadata = hm
                final_message = "Contract uploaded and extraction completed"

            contract.last_modified = datetime.now(timezone.utc)
            await set_agent_pipeline_phase(db, contract, AGENT_PHASE_COMPLETE, commit=cp)

            log_action = f"AI extracted {terms_created} terms and {ingredients_created} ingredients"
            if contract.status == "On Hold":
                log_action += "; contract On Hold (materials extraction incomplete)"

            db.add(
                ActivityLog(
                    user_id=user_id,
                    user_name=user_name or None,
                    user_avatar=((user_name[:2].upper() if user_name else None) or "??"),
                    action=log_action,
                    entity_type="contract",
                    entity_id=contract_id,
                    activity_type="upload",
                    metadata_={
                        "filename": filename,
                        "terms": terms_created,
                        "ingredients": ingredients_created,
                        "extraction_hold": contract.status == "On Hold",
                    },
                )
            )
            if user_id is not None:
                if contract.status == "On Hold":
                    db.add(
                        Notification(
                            user_id=user_id,
                            type="warning",
                            title="Contract on hold — materials extraction incomplete",
                            message=(
                                f"Contract '{contract.title}': required Materials & ingredients pricing fields "
                                f"are still missing after {max_attempts} extraction attempt(s). "
                                "Review line items or re-run extraction."
                            ),
                            entity_type="contract",
                            entity_id=contract_id,
                            path=f"/contracts/{contract_id}/review",
                        )
                    )
                else:
                    db.add(
                        Notification(
                            user_id=user_id,
                            type="info",
                            title="Contract extraction complete",
                            message=(
                                f"Contract '{contract.title}' processed. "
                                f"{terms_created} terms and {ingredients_created} ingredients to review."
                            ),
                            entity_type="contract",
                            entity_id=contract_id,
                            path=f"/contracts/{contract_id}/review",
                        )
                    )
            db.add(
                PendingAction(
                    title=f"Review contract: {contract.title}",
                    type="review",
                    priority="high",
                    assignee_id=user_id,
                    assignee_name=user_name or None,
                    status="pending",
                    entity_id=contract_id,
                    entity_type="contract",
                )
            )
            await db.flush()

            await refresh_vendor_contract_metrics(db, contract.vendor_id)

            summary = {
                "terms_extracted": terms_created,
                "ingredients_extracted": ingredients_created,
                "confidence": confidence,
                "page_count": page_count,
            }
            blob_url = stored_ref if str(stored_ref).startswith("http") else None
            return await self.build_full_upload_response(
                db,
                contract_id,
                blob_url=blob_url,
                extraction_summary=summary,
                pending_reviews=terms_created + ingredients_created,
                status="success",
                message=final_message,
            )

        except Exception as e:
            contract.status = "Pending Review"
            contract.last_modified = datetime.now(timezone.utc)
            meta = dict(contract.contract_metadata or {})
            meta["agent_pipeline_phase"] = AGENT_PHASE_FAILED
            meta["agent_pipeline_updated_at"] = datetime.now(timezone.utc).isoformat()
            meta["agent_pipeline_error"] = str(e)[:800]
            contract.contract_metadata = meta
            await db.flush()
            if cp:
                await db.commit()
            await refresh_vendor_contract_metrics(db, contract.vendor_id)
            raise RuntimeError(f"Contract extraction failed: {e!s}") from e


azure_contract_extraction_service = AzureContractExtractionService()