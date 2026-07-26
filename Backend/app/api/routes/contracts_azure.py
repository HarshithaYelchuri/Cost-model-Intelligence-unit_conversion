"""
Enhanced Contract API Routes with Azure Integration

Complete contract workflow:
1. Upload contract PDF → Azure Blob Storage
2. Extract text/tables → Azure Document Intelligence
3. Parse terms → Azure OpenAI
4. Store structured data → Database
5. HITL review → Side-by-side viewer
"""
import asyncio

from fastapi import APIRouter, Depends, UploadFile, File, Form, HTTPException, Header, BackgroundTasks, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import delete, select
from uuid import UUID
from datetime import datetime, timezone, timedelta, date
import difflib
from pathlib import Path
from typing import Sequence

from app.database import AsyncSessionLocal, get_db
from app.api.deps import get_optional_user
from app.models.contract import (
    Contract,
    ContractTerm,
    ContractExtractedIngredient,
    ContractUploadIdempotency,
)
from app.models.ingredient import Ingredient
from app.models.vendor import Vendor
from app.models.user import User
from app.models.procurement_mock import ProcurementMockProcessedPdf
from app.schemas.contract_azure import (
    ContractUploadResponse,
    ContractPreviewResponse,
    ContractRawExtractResponse,
    ProcurementSyncRequest,
    VerifyTermRequest,
    VerifyTermResponse,
    ReviewIngredientRequest,
    ReviewIngredientResponse,
    CreateIngredientFromExtractedRequest,
    CreateIngredientFromExtractedResponse,
    ApproveAllTermsResponse,
    DocumentUrlResponse,
    ContractAgentStatusResponse,
    ContractAgentResumeRequest,
    ContractAgentResumeAcceptedResponse,
)
from app.services.contract_extraction_azure import (
    azure_contract_extraction_service,
    load_latest_contract_pdf_bytes,
)
from app.services.contract_langgraph import run_contract_agent_pipeline
from app.services.contract_agent_phases import AGENT_PHASE_FAILED, AGENT_PHASE_QUEUED
from app.services.ingredient_code import generate_unique_ingredient_code
from app.services.azure_blob_storage import azure_blob_service
from app.services.procurement_mock_mcp import fetch_next_unprocessed_procurement_pdf
from app.utils.generatehash import generate_file_hash
from app.core.exceptions import NotFoundException, BadRequestException
from app.core.logging_config import get_logger
from app.services.workflow_notifications import (
    notify_contract_extraction_completed,
    notify_contract_extraction_started,
    notify_contract_uploaded,
    notify_contract_verified_active,
)

log = get_logger(__name__)

router = APIRouter(prefix="/contracts", tags=["contracts-azure"])


_SYSTEM_USER_NAME = "System"

# Max PDFs per procurement "Sync now" run (avoids unbounded work if something goes wrong).
_PROCUREMENT_BATCH_MAX_FILES = 100


async def _run_contract_extraction_job(
    contract_id: UUID,
    pdf_content: bytes,
    filename: str,
    strict_materials_extraction: bool,
    idempotency_row_id: UUID | None,
    user_id: UUID | None,
    user_name: str,
    procurement_record: tuple[str, str, str] | None,
    upload_source: str | None = None,
) -> bool:
    """Run LangGraph contract agent + extraction in a separate session (poll ``agent_pipeline_phase``).

    Returns True if the DB transaction committed successfully; False on failure (logged).
    """
    async with AsyncSessionLocal() as db:
        try:
            ct_r = await db.execute(select(Contract.title).where(Contract.id == contract_id))
            contract_title = ct_r.scalar_one_or_none() or "Contract"

            await notify_contract_extraction_started(db, user_id, contract_id, contract_title)
            await db.commit()

            connector = procurement_record[0] if procurement_record else None
            agent_out = await run_contract_agent_pipeline(
                db,
                contract_id=contract_id,
                pdf_content=pdf_content,
                filename=filename,
                strict_materials_extraction=strict_materials_extraction,
                user_id=user_id,
                user_name=user_name,
                commit_pipeline_progress=True,
                upload_source=upload_source,
                procurement_connector=connector,
            )
            if agent_out.get("hitl_recorded"):
                log.info(
                    "Contract agent paused for HITL contract_id=%s trace=%s",
                    contract_id,
                    agent_out.get("graph_trace"),
                )
            if procurement_record:
                connector, fh, fn = procurement_record
                db.add(
                    ProcurementMockProcessedPdf(
                        connector=connector,
                        file_hash=fh,
                        filename=fn,
                        contract_id=contract_id,
                    )
                )
                await db.flush()
            if idempotency_row_id:
                r = await db.execute(
                    select(ContractUploadIdempotency).where(
                        ContractUploadIdempotency.id == idempotency_row_id
                    )
                )
                row = r.scalar_one_or_none()
                if row:
                    row.completed_at = datetime.now(timezone.utc)
                    await db.flush()
            await notify_contract_extraction_completed(db, user_id, contract_id, contract_title)
            await db.commit()
            return True
        except Exception as exc:
            log.exception("Background contract extraction failed contract_id=%s", contract_id)
            try:
                await db.rollback()
            except Exception:
                pass
            err_one_line = " ".join(f"{type(exc).__name__}: {exc}".split())
            if len(err_one_line) > 520:
                err_one_line = err_one_line[:517] + "..."
            pipeline_err = f"{contract_id} — {err_one_line}"[:800]
            async with AsyncSessionLocal() as db2:
                if idempotency_row_id:
                    await db2.execute(
                        delete(ContractUploadIdempotency).where(
                            ContractUploadIdempotency.id == idempotency_row_id
                        )
                    )
                try:
                    cr = await db2.execute(select(Contract).where(Contract.id == contract_id))
                    failed_contract = cr.scalar_one_or_none()
                    if failed_contract:
                        em = dict(failed_contract.contract_metadata or {})
                        em["agent_pipeline_phase"] = AGENT_PHASE_FAILED
                        em["agent_pipeline_updated_at"] = datetime.now(timezone.utc).isoformat()
                        em["agent_pipeline_error"] = pipeline_err
                        failed_contract.contract_metadata = em
                        failed_contract.status = "Pending Review"
                        failed_contract.last_modified = datetime.now(timezone.utc)
                except Exception:
                    log.exception(
                        "Failed to persist extraction failure metadata contract_id=%s",
                        contract_id,
                    )
                await db2.commit()
            return False


async def _run_contract_agent_resume_job(
    contract_id: UUID,
    user_id: UUID | None,
    user_name: str,
    strict_materials_extraction: bool,
) -> None:
    """Continue full extraction after HITL; PDF is loaded from stored document path or blob."""
    async with AsyncSessionLocal() as db:
        try:
            pdf_content, filename = await load_latest_contract_pdf_bytes(db, contract_id)
            await azure_contract_extraction_service.process_contract_upload(
                db=db,
                contract_id=contract_id,
                pdf_content=pdf_content,
                filename=filename,
                user_id=user_id,
                user_name=user_name,
                reprocess=False,
                strict_materials_extraction=strict_materials_extraction,
                commit_pipeline_progress=True,
                file_already_persisted=True,
            )
            r = await db.execute(select(Contract).where(Contract.id == contract_id))
            c = r.scalar_one_or_none()
            if c:
                m = dict(c.contract_metadata or {})
                m.pop("agent_hitl", None)
                c.contract_metadata = m
                await db.flush()
            await db.commit()
        except Exception:
            log.exception("Contract agent resume extraction failed contract_id=%s", contract_id)
            try:
                await db.rollback()
            except Exception:
                pass


_VENDOR_MATCH_STOP = frozenset(
    {
        "inc",
        "ltd",
        "llc",
        "co",
        "company",
        "corp",
        "corporation",
        "limited",
        "plc",
        "sarl",
        "gmbh",
        "ag",
        "sa",
        "bv",
        "s.a.",
        "l.p.",
        "lp",
        "holdings",
        "group",
    }
)


def _normalize_vendor_tokens(s: str) -> list[str]:
    return [
        t
        for t in "".join(c if c.isalnum() else " " for c in s.lower()).split()
        if t and t not in _VENDOR_MATCH_STOP
    ]


def _normalize_vendor_compare(s: str) -> str:
    return " ".join((s or "").lower().split())


_LEGAL_SUFFIXES = (
    " inc.",
    " inc",
    " llc",
    " l.l.c.",
    " ltd.",
    " ltd",
    " l.p.",
    " lp",
    " plc",
    " corp.",
    " corp",
    " corporation",
    " company",
    " co.",
    " co",
    " gmbh",
    " s.a.",
    " bv",
    " plc.",
)


def _strip_legal_suffixes(normalized_lower: str) -> str:
    """Drop common legal suffixes for substring / containment checks."""
    t = normalized_lower.strip()
    changed = True
    while changed and t:
        changed = False
        for suf in _LEGAL_SUFFIXES:
            if t.endswith(suf):
                t = t[: -len(suf)].strip()
                changed = True
                break
    return t


def _score_vendor_against_extracted(vendor_display_name: str, extracted_vendor_name: str) -> float:
    """
    Score 0..1 for how well a catalog vendor name matches document-extracted text.
    Uses containment (after suffix strip), token overlap, and full-string similarity.
    """
    en = _normalize_vendor_compare(extracted_vendor_name)
    vn = _normalize_vendor_compare(vendor_display_name)
    if not en or not vn:
        return 0.0

    es = _strip_legal_suffixes(en)
    vs = _strip_legal_suffixes(vn)
    # Strong signal: core name contained in the other (handles OCR / extra words)
    if len(es) >= 3 and len(vs) >= 3:
        if es in vn or vn in en or es in vs or vs in en or es in vs or vs in es:
            return 0.94

    extracted_tokens = _normalize_vendor_tokens(extracted_vendor_name)
    vendor_tokens = set(_normalize_vendor_tokens(vendor_display_name))
    tokens = set(extracted_tokens)
    normalized_extracted = " ".join(extracted_tokens)
    score = 0.0
    if vendor_tokens and tokens:
        normalized_vendor = " ".join(sorted(vendor_tokens))
        if normalized_vendor in normalized_extracted or normalized_extracted in normalized_vendor:
            score = 0.88
        else:
            overlap = sum(1 for t in tokens if t in vendor_tokens)
            overlap_score = (overlap / len(tokens)) * 0.65 if tokens else 0.0
            score = max(score, overlap_score)

    ratio = difflib.SequenceMatcher(None, vn, en).ratio()
    score = max(score, ratio * 0.92)
    return min(1.0, score)


def _pick_catalog_vendor_id_for_procurement(
    vendors: Sequence[Vendor], extracted_vendor_name: str | None
) -> UUID:
    """
    Resolve ``vendor_id`` for automated procurement sync.

    When the document supplies a vendor/manufacturer string, pick the **highest-scoring**
    catalog vendor (similarity + containment + difflib), never the first row in arbitrary DB order.

    When extraction is empty, fall back to the first vendor so the FK remains valid.
    """
    if not vendors:
        raise BadRequestException("No vendors in the catalog.")
    extracted = (extracted_vendor_name or "").strip()
    if not extracted:
        return vendors[0].id

    best_score = -1.0
    best_id: UUID | None = None
    for v in vendors:
        name = (v.name or "").strip()
        if not name:
            continue
        s = _score_vendor_against_extracted(name, extracted)
        if s > best_score:
            best_score = s
            best_id = v.id
        elif s == best_score and best_id is not None and s >= 0:
            # Deterministic tie-break (stable across runs)
            if str(v.id) < str(best_id):
                best_id = v.id

    return best_id if best_id is not None else vendors[0].id


def _default_title_from_filename(name: str) -> str:
    stem = Path(name or "contract.pdf").stem
    return stem.replace("_", " ").strip() or "Contract"


def _contract_type_slug_to_api(slug: str | None) -> str:
    if not slug:
        return "Purchase Order"
    key = slug.lower().strip()
    mapping = {
        "master": "Master Agreement",
        "po": "Purchase Order",
        "amendment": "Amendment",
        "renewal": "Renewal",
    }
    return mapping.get(key, "Purchase Order")


async def _create_procurement_contract_row_from_pdf(
    db: AsyncSession,
    connector: str,
    pdf_content: bytes,
    filename: str,
) -> tuple[UUID, str, UUID | None, str]:
    """
    Create a contract row for one procurement PDF (header infer + vendor match).

    Caller must ``commit`` the session before starting background extraction so the new
    contract is visible to the extraction job's session.
    """
    header = await azure_contract_extraction_service.extract_contract_header_from_pdf(
        db, pdf_content, filename
    )

    vendors_result = await db.execute(select(Vendor))
    vendors = list(vendors_result.scalars().all())
    if not vendors:
        raise BadRequestException(
            "No vendors in the catalog. Add at least one vendor before syncing from procurement."
        )

    extracted_vendor_display = (header.vendor_name or "").strip()
    vendor_id = _pick_catalog_vendor_id_for_procurement(vendors, header.vendor_name)

    title = (header.contract_title or "").strip() or _default_title_from_filename(filename)
    contract_type = _contract_type_slug_to_api(header.contract_type_slug)

    sd = header.start_date
    ed = header.end_date
    if sd is None or ed is None:
        today = date.today()
        sd = sd or today
        ed = ed or (today + timedelta(days=365))
    if ed <= sd:
        ed = sd + timedelta(days=365)

    first_user = (
        await db.execute(select(User).order_by(User.created_at.asc()).limit(1))
    ).scalar_one_or_none()
    notify_user_id = first_user.id if first_user else None
    notify_user_name = (
        (first_user.name or first_user.email or _SYSTEM_USER_NAME) if first_user else _SYSTEM_USER_NAME
    )

    vendor_row = await db.execute(select(Vendor).where(Vendor.id == vendor_id))
    vendor = vendor_row.scalar_one_or_none()
    if not vendor:
        raise NotFoundException(f"Vendor {vendor_id} not found")

    contract_display_vendor_name = extracted_vendor_display or (vendor.name or "")

    contract = Contract(
        title=title,
        vendor_id=vendor.id,
        vendor_name=contract_display_vendor_name or None,
        type=contract_type,
        status="AI Processing",
        start_date=sd,
        end_date=ed,
        uploaded_by=None,
        uploaded_by_name=_SYSTEM_USER_NAME,
    )
    db.add(contract)
    await db.flush()

    file_hash = generate_file_hash(pdf_content)
    pmeta = dict(contract.contract_metadata or {})
    pmeta["agent_pipeline_phase"] = AGENT_PHASE_QUEUED
    pmeta["agent_pipeline_updated_at"] = datetime.now(timezone.utc).isoformat()
    pmeta["procurement_connector"] = connector
    contract.contract_metadata = pmeta
    await db.flush()

    return contract.id, file_hash, notify_user_id, notify_user_name


async def _run_procurement_sequential_batch_job(
    connector: str,
    first_contract_id: UUID,
    first_pdf: bytes,
    first_filename: str,
    first_file_hash: str,
    notify_user_id: UUID | None,
    notify_user_name: str,
) -> None:
    """
    Run extraction for the first queued contract, then each remaining unprocessed PDF
    for this connector in filename order, awaiting each pipeline before starting the next.
    """
    ok = await _run_contract_extraction_job(
        first_contract_id,
        first_pdf,
        first_filename,
        False,
        None,
        notify_user_id,
        notify_user_name,
        (connector, first_file_hash, first_filename),
        None,
    )
    if not ok:
        log.warning(
            "Procurement batch: stopped after first extraction failure connector=%s contract_id=%s",
            connector,
            first_contract_id,
        )
        return

    processed = 1
    for _ in range(_PROCUREMENT_BATCH_MAX_FILES - 1):
        async with AsyncSessionLocal() as db:
            try:
                pdf_content, filename = await fetch_next_unprocessed_procurement_pdf(db, connector)
            except FileNotFoundError:
                log.info(
                    "Procurement batch finished connector=%s processed=%s file(s)",
                    connector,
                    processed,
                )
                return

            if len(pdf_content) > 50 * 1024 * 1024:
                log.error(
                    "Procurement batch: file exceeds 50MB (%s); stopping connector=%s",
                    filename,
                    connector,
                )
                return

            try:
                cid, fh, uid, uname = await _create_procurement_contract_row_from_pdf(
                    db, connector, pdf_content, filename
                )
                await db.commit()
            except Exception:
                log.exception(
                    "Procurement batch: contract create failed connector=%s file=%s",
                    connector,
                    filename,
                )
                await db.rollback()
                return

        ok = await _run_contract_extraction_job(
            cid,
            pdf_content,
            filename,
            False,
            None,
            uid,
            uname,
            (connector, fh, filename),
            None,
        )
        if not ok:
            log.warning(
                "Procurement batch: stopped after extraction failure connector=%s contract_id=%s",
                connector,
                cid,
            )
            return
        processed += 1

    log.warning(
        "Procurement batch: hit max files (%s) for connector=%s; run Sync again for any remaining PDFs",
        _PROCUREMENT_BATCH_MAX_FILES,
        connector,
    )


@router.post("/raw-extract", response_model=ContractRawExtractResponse)
async def raw_extract_contract_header(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
):
    """
    Extract header-level fields (vendor name, contract type, effective dates, title)
    without running the full terms+ingredients extraction.
    """
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise BadRequestException("Only PDF files are supported")

    pdf_content = await file.read()
    if len(pdf_content) > 50 * 1024 * 1024:
        raise BadRequestException("File size exceeds 50MB limit")

    return await azure_contract_extraction_service.extract_contract_header_from_pdf(
        db, pdf_content, file.filename
    )


@router.post("/upload", response_model=ContractUploadResponse)
async def upload_contract_with_extraction(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    vendor_id: str = Form(...),
    title: str = Form(...),
    contract_type: str = Form(...),
    start_date: str = Form(...),
    end_date: str = Form(...),
    total_value: float = Form(None),
    upload_source: str | None = Form(None),
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
    idempotency_key: str | None = Header(None, alias="Idempotency-Key"),
):
    """
    Upload contract PDF and trigger automatic extraction.

    Optional header `Idempotency-Key`: replays return the same full payload without re-extracting.
    Optional form field `upload_source`: send `web` from the browser uploader to enable strict Materials &
    ingredients validation (retries and On Hold when extraction stays incomplete).
    """
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise BadRequestException("Only PDF files are supported")

    key = (idempotency_key or "").strip()[:128]
    if key:
        idem_r = await db.execute(
            select(ContractUploadIdempotency).where(ContractUploadIdempotency.idempotency_key == key)
        )
        existing_idem = idem_r.scalar_one_or_none()
        if existing_idem:
            if existing_idem.completed_at:
                replay = await azure_contract_extraction_service.build_idempotent_upload_response(
                    db, existing_idem.contract_id
                )
                return ContractUploadResponse.model_validate(replay)
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Upload already in progress for this Idempotency-Key",
            )

    vendor_result = await db.execute(select(Vendor).where(Vendor.id == UUID(vendor_id)))
    vendor = vendor_result.scalar_one_or_none()
    if not vendor:
        raise NotFoundException(f"Vendor {vendor_id} not found")

    try:
        sd = date.fromisoformat(start_date)
        ed = date.fromisoformat(end_date)
    except ValueError:
        raise BadRequestException("start_date and end_date must be valid ISO dates (YYYY-MM-DD)")
    if ed <= sd:
        raise BadRequestException("end_date must be after start_date")

    pdf_content = await file.read()
    if len(pdf_content) > 50 * 1024 * 1024:
        raise BadRequestException("File size exceeds 50MB limit")

    contract = Contract(
        title=title,
        vendor_id=vendor.id,
        vendor_name=vendor.name,
        type=contract_type,
        status="AI Processing",
        start_date=sd,
        end_date=ed,
        uploaded_by=None,
        uploaded_by_name=_SYSTEM_USER_NAME,
    )
    if total_value is not None:
        contract.total_value = total_value

    db.add(contract)
    await db.flush()

    idem_row: ContractUploadIdempotency | None = None
    if key:
        idem_row = ContractUploadIdempotency(idempotency_key=key, contract_id=contract.id)
        db.add(idem_row)
        await db.flush()

    meta = dict(contract.contract_metadata or {})
    meta["agent_pipeline_phase"] = AGENT_PHASE_QUEUED
    meta["agent_pipeline_updated_at"] = datetime.now(timezone.utc).isoformat()
    us = (upload_source or "").strip().lower()
    if us:
        meta["upload_source"] = us
    contract.contract_metadata = meta
    await db.flush()

    notify_uid = current_user.id if current_user else None
    await notify_contract_uploaded(db, current_user, contract.id, contract.title)

    strict_m = us in ("web", "browser", "frontend")
    background_tasks.add_task(
        _run_contract_extraction_job,
        contract.id,
        pdf_content,
        file.filename or "contract.pdf",
        strict_m,
        idem_row.id if idem_row else None,
        notify_uid,
        current_user.name if current_user else _SYSTEM_USER_NAME,
        None,
        us or None,
    )
    log.info(
        "Contract upload queued for background extraction contract_id=%s vendor_id=%s title=%s",
        contract.id,
        vendor_id,
        title[:80],
    )
    pending = await azure_contract_extraction_service.build_pending_upload_response(db, contract.id)
    return ContractUploadResponse.model_validate(pending)


@router.post("/procurement-sync", response_model=ContractUploadResponse)
async def procurement_sync_contract(
    background_tasks: BackgroundTasks,
    body: ProcurementSyncRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
):
    """
    Mock procurement sync: read PDFs from ``data/procurement_mock/{connector}/`` (filename order).

    Creates the first new contract in this request, then runs a **sequential** background job:
    full extraction for that file, then the next unprocessed PDF, until none remain (or a safety cap).

    The response returns immediately with ``extraction_pending`` for the **first** contract —
    poll GET /contracts/{id} for ``agent_pipeline_phase``; additional contracts appear as the batch runs.
    """
    try:
        pdf_content, filename = await fetch_next_unprocessed_procurement_pdf(db, body.connector)
    except FileNotFoundError as e:
        msg = str(e)
        if "already synced" in msg.lower():
            raise BadRequestException(
                f"No new PDFs to import for this connector: {msg} "
                "Add a file that was not synced before, or replace a file with new content."
            ) from e
        raise BadRequestException(
            "No contract PDF available for this connector. Add one or more .pdf files under "
            f"Backend/data/procurement_mock/{body.connector}/ on the API server. ({e})"
        ) from e

    if len(pdf_content) > 50 * 1024 * 1024:
        raise BadRequestException("File size exceeds 50MB limit")

    contract_id, file_hash, notify_user_id, notify_user_name = await _create_procurement_contract_row_from_pdf(
        db, body.connector, pdf_content, filename
    )

    cr = await db.execute(select(Contract).where(Contract.id == contract_id))
    contract = cr.scalar_one()
    await notify_contract_uploaded(db, current_user, contract.id, contract.title)

    batch_notify_uid = notify_user_id if notify_user_id else (current_user.id if current_user else None)
    batch_notify_name = (current_user.name if current_user else None) or notify_user_name

    background_tasks.add_task(
        _run_procurement_sequential_batch_job,
        body.connector,
        contract_id,
        pdf_content,
        filename,
        file_hash,
        batch_notify_uid,
        batch_notify_name,
    )
    log.info(
        "Procurement sequential batch queued connector=%s first_contract_id=%s",
        body.connector,
        contract_id,
    )
    pending = await azure_contract_extraction_service.build_pending_upload_response(
        db,
        contract_id,
        message=(
            "Procurement import running — processing every new PDF for this connector in order. "
            "Poll this contract for progress; additional contracts are created as each file finishes."
        ),
    )
    return ContractUploadResponse.model_validate(pending)


@router.get("/{contract_id}/agent/status", response_model=ContractAgentStatusResponse)
async def get_contract_agent_status(
    contract_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """Poll LangGraph agent phase, optional HITL payload, and cross-check warnings."""
    r = await db.execute(select(Contract).where(Contract.id == contract_id))
    c = r.scalar_one_or_none()
    if not c:
        raise NotFoundException(f"Contract {contract_id} not found")
    meta = c.contract_metadata if isinstance(c.contract_metadata, dict) else {}
    return ContractAgentStatusResponse(
        contract_id=contract_id,
        agent_pipeline_phase=meta.get("agent_pipeline_phase"),
        agent_hitl=meta.get("agent_hitl"),
        agent_cross_check_warnings=list(meta.get("agent_cross_check_warnings") or []),
        agent_cross_check_severity=meta.get("agent_cross_check_severity"),
        agent_graph_trace=list(meta.get("agent_graph_trace") or []),
        agent_llm_policy=meta.get("agent_llm_policy"),
        contract_status=c.status,
    )


@router.post("/{contract_id}/agent/resume", response_model=ContractAgentResumeAcceptedResponse)
async def resume_contract_agent_after_hitl(
    contract_id: UUID,
    body: ContractAgentResumeRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
):
    """
    After a cross-check pause (``CONTRACT_AGENT_PAUSE_ON_CROSS_CHECK_HITL``), apply optional corrections
    and run the same full extraction as ``POST /contracts/upload`` using the stored PDF.
    """
    r = await db.execute(select(Contract).where(Contract.id == contract_id))
    contract = r.scalar_one_or_none()
    if not contract:
        raise NotFoundException(f"Contract {contract_id} not found")
    meta = dict(contract.contract_metadata or {})
    if not meta.get("agent_hitl"):
        raise BadRequestException(
            "This contract is not waiting on agent human review. Nothing to resume."
        )
    if body.vendor_id is not None:
        vr = await db.execute(select(Vendor).where(Vendor.id == body.vendor_id))
        v = vr.scalar_one_or_none()
        if not v:
            raise NotFoundException(f"Vendor {body.vendor_id} not found")
        contract.vendor_id = body.vendor_id
        contract.vendor_name = v.name
    if body.title is not None:
        contract.title = body.title.strip()[:500]
    if body.start_date is not None:
        contract.start_date = body.start_date
    if body.end_date is not None:
        contract.end_date = body.end_date
    if contract.end_date <= contract.start_date:
        raise BadRequestException("end_date must be after start_date")

    strict = body.strict_materials_extraction
    if strict is None:
        us = (meta.get("upload_source") or "").strip().lower()
        strict = us in ("web", "browser", "frontend")

    contract.status = "AI Processing"
    await db.flush()
    await db.commit()

    background_tasks.add_task(
        _run_contract_agent_resume_job,
        contract_id,
        None,
        _SYSTEM_USER_NAME,
        bool(strict),
    )
    return ContractAgentResumeAcceptedResponse(
        contract_id=contract_id,
        message="Extraction resumed — poll GET /contracts/{id} or GET /contracts/{id}/agent/status.",
        extraction_pending=True,
    )


@router.get("/{contract_id}/preview", response_model=ContractPreviewResponse)
async def get_contract_preview(
    contract_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """
    Get contract preview data for side-by-side viewer.
    
    Returns:
    - Contract metadata
    - SAS URL for PDF viewing (24-hour expiry)
    - All extracted terms with verification status
    - All extracted ingredients with matching status
    - Review statistics
    """
    try:
        preview_data = await azure_contract_extraction_service.get_contract_preview_data(
            db=db,
            contract_id=contract_id
        )
        
        return ContractPreviewResponse.model_validate(preview_data)
        
    except ValueError as e:
        raise NotFoundException(str(e))
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to get contract preview: {str(e)}"
        )


@router.patch("/{contract_id}/terms/{term_id}/verify", response_model=VerifyTermResponse)
async def verify_contract_term(
    contract_id: UUID,
    term_id: UUID,
    request: VerifyTermRequest,
    db: AsyncSession = Depends(get_db),
):
    """
    Verify or reject a contract term during HITL review.
    
    Updates term status and tracks who verified it.
    """
    # Get term
    result = await db.execute(
        select(ContractTerm).where(
            ContractTerm.id == term_id,
            ContractTerm.contract_id == contract_id
        )
    )
    term = result.scalar_one_or_none()
    
    if not term:
        raise NotFoundException(f"Contract term {term_id} not found")

    new_status = request.status.strip()
    if new_status == "Rejected":
        new_status = "Disputed"
    allowed = {"Verified", "Needs Review", "Disputed"}
    if new_status not in allowed:
        raise BadRequestException(f"status must be one of: {', '.join(sorted(allowed))} (or Rejected → Disputed)")

    term.status = new_status
    term.verified_by = None
    term.verified_at = datetime.now(timezone.utc)

    await db.flush()
    await db.refresh(term)
    
    return VerifyTermResponse(
        id=term.id,
        status=term.status,
        verified_by=term.verified_by,
        verified_at=term.verified_at
    )


@router.patch(
    "/{contract_id}/extracted-ingredients/{ingredient_id}/review",
    response_model=ReviewIngredientResponse
)
async def review_extracted_ingredient(
    contract_id: UUID,
    ingredient_id: UUID,
    request: ReviewIngredientRequest,
    db: AsyncSession = Depends(get_db),
):
    """
    Review extracted ingredient during HITL workflow.
    
    Actions:
    - Link to existing ingredient
    - Reject extraction
    - Mark for new ingredient creation
    """
    # Get extracted ingredient
    result = await db.execute(
        select(ContractExtractedIngredient).where(
            ContractExtractedIngredient.id == ingredient_id,
            ContractExtractedIngredient.contract_id == contract_id
        )
    )
    extracted_ing = result.scalar_one_or_none()
    
    if not extracted_ing:
        raise NotFoundException(f"Extracted ingredient {ingredient_id} not found")
    
    # Update status
    extracted_ing.status = request.status
    extracted_ing.reviewed_by = None
    extracted_ing.reviewed_at = datetime.now(timezone.utc)
    extracted_ing.review_notes = request.review_notes
    
    # If linking to existing ingredient
    if request.matched_ingredient_id:
        # Verify ingredient exists
        ing_result = await db.execute(
            select(Ingredient).where(Ingredient.id == request.matched_ingredient_id)
        )
        ingredient = ing_result.scalar_one_or_none()
        
        if not ingredient:
            raise NotFoundException(f"Ingredient {request.matched_ingredient_id} not found")
        
        extracted_ing.matched_ingredient_id = ingredient.id
        extracted_ing.matched_ingredient_name = ingredient.name
        extracted_ing.match_score = 100  # Manual match
    
    await db.flush()
    await db.refresh(extracted_ing)
    
    return ReviewIngredientResponse(
        id=extracted_ing.id,
        status=extracted_ing.status,
        matched_ingredient_id=extracted_ing.matched_ingredient_id,
        reviewed_by=extracted_ing.reviewed_by,
        reviewed_at=extracted_ing.reviewed_at
    )


@router.post(
    "/{contract_id}/extracted-ingredients/{ingredient_id}/create-ingredient",
    response_model=CreateIngredientFromExtractedResponse
)
async def create_ingredient_from_extracted(
    contract_id: UUID,
    ingredient_id: UUID,
    request: CreateIngredientFromExtractedRequest,
    db: AsyncSession = Depends(get_db),
):
    """
    Create new ingredient from extracted contract data.
    
    Links the extracted ingredient to the newly created ingredient.
    """
    # Get extracted ingredient
    result = await db.execute(
        select(ContractExtractedIngredient).where(
            ContractExtractedIngredient.id == ingredient_id,
            ContractExtractedIngredient.contract_id == contract_id
        )
    )
    extracted_ing = result.scalar_one_or_none()
    
    if not extracted_ing:
        raise NotFoundException(f"Extracted ingredient {ingredient_id} not found")

    code = (request.code or "").strip() if request.code else ""
    if not code:
        code = await generate_unique_ingredient_code(db, request.name)
    dup = await db.execute(select(Ingredient.id).where(Ingredient.code == code).limit(1))
    if dup.scalar_one_or_none():
        raise BadRequestException(f"Ingredient code '{code}' already exists")

    # Create new ingredient
    new_ingredient = Ingredient(
        code=code,
        name=request.name,
        category=request.category,
        unit=request.unit,
        current_price=request.current_price,
        origin=request.origin,
        status="Available",
        created_by=None,
    )
    
    db.add(new_ingredient)
    await db.flush()
    
    # Link extracted ingredient
    extracted_ing.matched_ingredient_id = new_ingredient.id
    extracted_ing.matched_ingredient_name = new_ingredient.name
    extracted_ing.match_score = 100
    extracted_ing.status = "Linked"
    extracted_ing.reviewed_by = None
    extracted_ing.reviewed_at = datetime.now(timezone.utc)
    
    await db.flush()

    return CreateIngredientFromExtractedResponse(
        ingredient_id=new_ingredient.id,
        extracted_ingredient_updated=True,
        status="Linked"
    )


@router.post("/{contract_id}/approve-all-terms", response_model=ApproveAllTermsResponse)
async def approve_all_contract_terms(
    contract_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
):
    """
    Approve all contract terms at once.
    
    Updates contract status to Active and recalculates AI confidence.
    """
    # Get contract
    contract_result = await db.execute(select(Contract).where(Contract.id == contract_id))
    contract = contract_result.scalar_one_or_none()
    
    if not contract:
        raise NotFoundException(f"Contract {contract_id} not found")

    if contract.is_archived:
        raise BadRequestException("Cannot approve terms on archived contracts")

    if contract.status == "Active":
        return ApproveAllTermsResponse(
            terms_approved=0,
            contract_status=contract.status,
            ai_confidence_updated=contract.ai_confidence or 0,
        )

    if contract.status == "On Hold":
        raise BadRequestException(
            "This contract is on hold because Materials & ingredients pricing could not be extracted reliably. "
            "Correct the extracted lines, re-run extraction from the contract page, or clear the hold by updating "
            "the contract status before approving."
        )

    # Get all terms
    terms_result = await db.execute(
        select(ContractTerm).where(ContractTerm.contract_id == contract_id)
    )
    terms = terms_result.scalars().all()
    
    # Approve all terms
    approved_count = 0
    for term in terms:
        if term.status != "Verified":
            term.status = "Verified"
            term.verified_by = None
            term.verified_at = datetime.now(timezone.utc)
            approved_count += 1
    
    # Recalculate AI confidence (average of all term confidences)
    if terms:
        avg_confidence = sum(t.confidence for t in terms) / len(terms)
        contract.ai_confidence = int(avg_confidence)
    
    # Update contract status
    contract.status = "Active"
    contract.last_modified = datetime.now(timezone.utc)

    await db.flush()

    await notify_contract_verified_active(db, current_user, contract.id, contract.title)

    return ApproveAllTermsResponse(
        terms_approved=approved_count,
        contract_status=contract.status,
        ai_confidence_updated=contract.ai_confidence or 0
    )


@router.get("/{contract_id}/document-url", response_model=DocumentUrlResponse)
async def get_contract_document_url(
    contract_id: UUID,
    expiry_hours: int = 24,
    db: AsyncSession = Depends(get_db),
):
    """
    Get temporary SAS URL for viewing contract PDF.
    
    Default expiry: 24 hours
    """
    # Get contract
    contract_result = await db.execute(select(Contract).where(Contract.id == contract_id))
    contract = contract_result.scalar_one_or_none()
    
    if not contract:
        raise NotFoundException(f"Contract {contract_id} not found")
    
    if not contract.file_path:
        raise BadRequestException("Contract has no uploaded document")
    
    fp = contract.file_path.strip()
    try:
        if fp.lower().startswith("https://") and "blob.core.windows.net" in fp.lower():
            sas_url = await asyncio.to_thread(
                azure_blob_service.get_read_sas_url_for_stored_blob_url,
                fp,
                expiry_hours=expiry_hours,
            )
        else:
            filename = fp.split("/")[-1] or "contract.pdf"
            sas_url = await asyncio.to_thread(
                azure_blob_service.get_contract_sas_url,
                contract_id,
                filename,
                expiry_hours,
            )
        
        expires_at = datetime.now(timezone.utc) + timedelta(hours=expiry_hours)
        
        return DocumentUrlResponse(
            url=sas_url,
            expires_at=expires_at
        )
        
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate document URL: {str(e)}"
        )

