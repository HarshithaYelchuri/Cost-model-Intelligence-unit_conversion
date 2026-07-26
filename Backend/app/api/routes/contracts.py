from fastapi import APIRouter, Depends, Query, UploadFile, File, status, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from typing import Optional, List
from uuid import UUID
from datetime import datetime, timezone
import os

from app.database import get_db
from app.config import settings
from app.models.vendor import Vendor
from app.models.contract import Contract, ContractTerm, ContractDocument, ContractExtractedIngredient
from app.schemas.contract import (
    ContractCreate, ContractUpdate, ContractResponse, ContractSummary,
    ContractTermCreate, ContractTermUpdate, ContractTermResponse,
    ContractDocumentResponse,
    ExtractedIngredientResponse,
)
from app.schemas.common import PaginatedResponse, MessageResponse
from app.core.exceptions import NotFoundException, BadRequestException, ConflictException
from app.core.pagination import PaginationParams, paginate
from app.services.vendor_stats import refresh_vendor_contract_metrics
from app.services.business_rules import business_rules

router = APIRouter(prefix="/contracts", tags=["Contracts"])

_SYSTEM_USER_NAME = "System"


# ─── Contract CRUD ────────────────────────────────────────────────

@router.get("", response_model=PaginatedResponse[ContractResponse])
async def list_contracts(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    status: Optional[str] = None,
    type: Optional[str] = None,
    vendor_id: Optional[UUID] = None,
    search: Optional[str] = None,
    archived: bool = Query(
        False,
        description="If false (default), only active contracts. If true, only archived (soft-deleted) contracts.",
    ),
    sort_by: Optional[str] = "uploaded_at",
    sort_order: Optional[str] = "desc",
    db: AsyncSession = Depends(get_db),
):
    """List contracts with filters and pagination."""
    query = select(Contract)
    query = query.where(Contract.is_archived.is_(archived))
    if status:
        query = query.where(Contract.status == status)
    if type:
        query = query.where(Contract.type == type)
    if vendor_id:
        query = query.where(Contract.vendor_id == vendor_id)
    if search:
        query = query.where(Contract.title.ilike(f"%{search}%") | Contract.vendor_name.ilike(f"%{search}%"))

    result = await paginate(db, query, PaginationParams(page=page, page_size=page_size, sort_by=sort_by, sort_order=sort_order), Contract)
    for c in result["items"]:
        await business_rules.auto_update_contract_product_count(db, c.id)
    result["items"] = [ContractResponse.model_validate(c) for c in result["items"]]
    return result


@router.get("/summary", response_model=List[ContractSummary])
async def list_contract_summaries(db: AsyncSession = Depends(get_db)):
    """Get simplified contract list for dropdowns (active contracts only)."""
    result = await db.execute(
        select(Contract).where(Contract.is_archived.is_(False)).order_by(Contract.title)
    )
    return [ContractSummary.model_validate(c) for c in result.scalars().all()]


@router.get("/{contract_id}", response_model=ContractResponse)
async def get_contract(contract_id: UUID, db: AsyncSession = Depends(get_db)):
    """Get contract by ID."""
    result = await db.execute(select(Contract).where(Contract.id == contract_id))
    contract = result.scalar_one_or_none()
    if not contract:
        raise NotFoundException("Contract", str(contract_id))
    await business_rules.auto_update_contract_product_count(db, contract_id)
    vendor_pc = await business_rules.count_distinct_products_for_vendor(db, contract.vendor_id)
    base = ContractResponse.model_validate(contract)
    return base.model_copy(update={"vendor_product_count": vendor_pc})


@router.post("", response_model=ContractResponse, status_code=201)
async def create_contract(
    body: ContractCreate,
    db: AsyncSession = Depends(get_db),
):
    """Create a new contract."""
    vendor_result = await db.execute(select(Vendor).where(Vendor.id == body.vendor_id))
    vendor = vendor_result.scalar_one_or_none()
    if not vendor:
        raise NotFoundException("Vendor", str(body.vendor_id))

    contract = Contract(
        **body.model_dump(),
        vendor_name=vendor.name,
        uploaded_by=None,
        uploaded_by_name=_SYSTEM_USER_NAME,
    )
    db.add(contract)
    await db.flush()
    await db.refresh(contract)
    await refresh_vendor_contract_metrics(db, body.vendor_id)
    return ContractResponse.model_validate(contract)


@router.patch("/{contract_id}", response_model=ContractResponse)
async def update_contract(
    contract_id: UUID,
    body: ContractUpdate,
    db: AsyncSession = Depends(get_db),
):
    """Update a contract."""
    result = await db.execute(select(Contract).where(Contract.id == contract_id))
    contract = result.scalar_one_or_none()
    if not contract:
        raise NotFoundException("Contract", str(contract_id))

    if contract.is_archived:
        raise BadRequestException("Archived contracts cannot be updated")

    old_vendor_id = contract.vendor_id
    payload = body.model_dump(exclude_unset=True)
    if payload.get("status") == "Active" and contract.status == "On Hold":
        raise BadRequestException(
            "Cannot activate a contract that is on hold until Materials & ingredients extraction is resolved. "
            "Update extracted lines, re-run extraction, or change status to Pending Review first."
        )
    if "vendor_id" in payload and payload["vendor_id"] is not None:
        vr = await db.execute(select(Vendor).where(Vendor.id == payload["vendor_id"]))
        nv = vr.scalar_one_or_none()
        if not nv:
            raise NotFoundException("Vendor", str(payload["vendor_id"]))
        contract.vendor_name = nv.name

    for field, value in payload.items():
        setattr(contract, field, value)
    contract.last_modified = datetime.now(timezone.utc)

    if contract.end_date <= contract.start_date:
        raise BadRequestException(
            "end_date must be after start_date (database requires end_date > start_date)"
        )

    await db.flush()
    await db.refresh(contract)
    await refresh_vendor_contract_metrics(db, old_vendor_id)
    if contract.vendor_id != old_vendor_id:
        await refresh_vendor_contract_metrics(db, contract.vendor_id)
    return ContractResponse.model_validate(contract)


@router.delete("/{contract_id}", response_model=MessageResponse)
async def delete_contract(
    contract_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """Soft-delete (archive) a contract: keeps the row, sets is_archived and deleted_at."""
    result = await db.execute(select(Contract).where(Contract.id == contract_id))
    contract = result.scalar_one_or_none()
    if not contract:
        raise NotFoundException("Contract", str(contract_id))

    if contract.is_archived:
        return MessageResponse(message=f"Contract '{contract.title}' is already archived")

    vid = contract.vendor_id
    title = contract.title
    now = datetime.now(timezone.utc)
    contract.is_archived = True
    contract.deleted_at = now
    contract.deleted_by = None
    contract.last_modified = now
    await db.flush()
    await refresh_vendor_contract_metrics(db, vid)
    return MessageResponse(message=f"Contract '{title}' archived successfully")


# ─── File Upload ──────────────────────────────────────────────────

@router.post("/{contract_id}/upload", status_code=201)
async def upload_contract_file(
    contract_id: UUID,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
):
    """
    Upload a contract document (PDF, DOCX, etc.) and automatically extract:
    - Contract terms and clauses
    - Start and end dates
    - Ingredients and their prices
    
    Requires Azure Blob Storage, Document Intelligence, and Azure OpenAI to be configured.
    """
    from app.services.contract_extraction_azure import azure_contract_extraction_service

    result = await db.execute(select(Contract).where(Contract.id == contract_id))
    contract = result.scalar_one_or_none()
    if not contract:
        raise NotFoundException("Contract", str(contract_id))

    if contract.is_archived:
        raise BadRequestException("Archived contracts cannot be uploaded or reprocessed")

    upload_dir = os.path.join(settings.UPLOAD_DIR, "contracts", str(contract_id))
    os.makedirs(upload_dir, exist_ok=True)

    file_path = os.path.join(upload_dir, file.filename)
    content = await file.read()

    if len(content) > settings.MAX_FILE_SIZE_MB * 1024 * 1024:
        raise BadRequestException(f"File exceeds {settings.MAX_FILE_SIZE_MB}MB limit")

    with open(file_path, "wb") as f:
        f.write(content)

    doc = ContractDocument(
        contract_id=contract_id,
        file_name=file.filename,
        file_path=file_path,
        mime_type=file.content_type or "application/octet-stream",
        file_size=len(content),
        uploaded_by=None,
    )
    db.add(doc)

    contract.file_path = file_path
    contract.last_modified = datetime.now(timezone.utc)

    await db.flush()

    try:
        extraction_result = await azure_contract_extraction_service.process_contract_upload(
            db=db,
            contract_id=contract_id,
            pdf_content=content,
            filename=file.filename or "contract.pdf",
            user_id=None,
            user_name=_SYSTEM_USER_NAME,
        )

        await db.commit()

        return {
            "message": "Contract uploaded and processed successfully",
            "document": ContractDocumentResponse.model_validate(doc),
            "extraction": extraction_result,
        }
    except ValueError as e:
        await db.rollback()
        msg = str(e)
        if "Azure contract extraction is not fully configured" in msg:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail={"error": "azure_not_configured", "message": msg},
            ) from e
        raise BadRequestException(msg) from e
    except Exception as e:
        await db.rollback()
        raise BadRequestException(f"Contract extraction failed: {e!s}") from e


@router.get("/{contract_id}/documents", response_model=List[ContractDocumentResponse])
async def list_contract_documents(contract_id: UUID, db: AsyncSession = Depends(get_db)):
    """List all documents for a contract."""
    result = await db.execute(
        select(ContractDocument).where(ContractDocument.contract_id == contract_id).order_by(ContractDocument.uploaded_at.desc())
    )
    return [ContractDocumentResponse.model_validate(d) for d in result.scalars().all()]


@router.get("/{contract_id}/pdf")
async def get_contract_pdf_file(
    contract_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """
    Stream the latest contract PDF from local disk (uploads). Used by the UI when Azure SAS is not configured.
    """
    c_result = await db.execute(select(Contract).where(Contract.id == contract_id))
    contract = c_result.scalar_one_or_none()
    if not contract:
        raise NotFoundException("Contract", str(contract_id))

    doc_result = await db.execute(
        select(ContractDocument)
        .where(ContractDocument.contract_id == contract_id)
        .order_by(ContractDocument.uploaded_at.desc())
        .limit(1)
    )
    doc = doc_result.scalar_one_or_none()
    if not doc:
        raise BadRequestException("No document uploaded for this contract")

    path = doc.file_path
    if path and os.path.isfile(path):
        return FileResponse(
            path,
            media_type=doc.mime_type or "application/pdf",
            filename=doc.file_name or "contract.pdf",
        )
    raise BadRequestException(
        "Document file is not available on the server (path missing or not found)"
    )


# ─── Contract Terms ───────────────────────────────────────────────

@router.get("/{contract_id}/terms", response_model=List[ContractTermResponse])
async def list_contract_terms(
    contract_id: UUID,
    category: Optional[str] = None,
    status: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
):
    """List extracted terms for a contract."""
    query = select(ContractTerm).where(ContractTerm.contract_id == contract_id)
    if category:
        query = query.where(ContractTerm.category == category)
    if status:
        query = query.where(ContractTerm.status == status)

    result = await db.execute(query.order_by(ContractTerm.category, ContractTerm.clause))
    return [ContractTermResponse.model_validate(t) for t in result.scalars().all()]


@router.post("/{contract_id}/terms", response_model=ContractTermResponse, status_code=201)
async def create_contract_term(
    contract_id: UUID,
    body: ContractTermCreate,
    db: AsyncSession = Depends(get_db),
):
    """Add an extracted term to a contract."""
    if body.contract_id != contract_id:
        raise BadRequestException("contract_id in body must match path")
    c_result = await db.execute(select(Contract).where(Contract.id == contract_id))
    parent = c_result.scalar_one_or_none()
    if not parent:
        raise NotFoundException("Contract", str(contract_id))
    if parent.is_archived:
        raise BadRequestException("Cannot add terms to archived contracts")

    term = ContractTerm(**body.model_dump())
    db.add(term)
    await db.flush()
    await db.refresh(term)
    return ContractTermResponse.model_validate(term)


@router.patch("/terms/{term_id}", response_model=ContractTermResponse)
async def update_contract_term(
    term_id: UUID,
    body: ContractTermUpdate,
    db: AsyncSession = Depends(get_db),
):
    """Update a contract term (verify, dispute, etc.)."""
    result = await db.execute(select(ContractTerm).where(ContractTerm.id == term_id))
    term = result.scalar_one_or_none()
    if not term:
        raise NotFoundException("Contract Term", str(term_id))

    c_result = await db.execute(select(Contract).where(Contract.id == term.contract_id))
    parent = c_result.scalar_one_or_none()
    if parent and parent.is_archived:
        raise BadRequestException("Cannot modify terms on archived contracts")

    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(term, field, value)

    if body.status == "Verified":
        term.verified_by = None
        term.verified_at = datetime.now(timezone.utc)

    await db.flush()
    await db.refresh(term)
    return ContractTermResponse.model_validate(term)


# ─── Extracted Ingredients ────────────────────────────────────────

@router.get("/{contract_id}/extracted-ingredients", response_model=List[ExtractedIngredientResponse])
async def list_extracted_ingredients(
    contract_id: UUID,
    status: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
):
    """List AI-extracted ingredients for a contract."""
    query = select(ContractExtractedIngredient).where(ContractExtractedIngredient.contract_id == contract_id)
    if status:
        query = query.where(ContractExtractedIngredient.status == status)

    result = await db.execute(query.order_by(ContractExtractedIngredient.extracted_at.desc()))
    return [ExtractedIngredientResponse.model_validate(e) for e in result.scalars().all()]


@router.get("/extracted-ingredients/all", response_model=List[ExtractedIngredientResponse])
async def list_all_extracted_unarchived(
    status: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
):
    """List extracted ingredients for non-archived contracts only (all review statuses)."""
    query = (
        select(ContractExtractedIngredient)
        .join(Contract, ContractExtractedIngredient.contract_id == Contract.id)
        .where(Contract.is_archived.is_(False))
    )
    if status:
        query = query.where(ContractExtractedIngredient.status == status)
    result = await db.execute(query.order_by(ContractExtractedIngredient.extracted_at.desc()))
    return [ExtractedIngredientResponse.model_validate(e) for e in result.scalars().all()]


@router.get("/extracted-ingredients/pending", response_model=List[ExtractedIngredientResponse])
async def list_all_pending_extracted(db: AsyncSession = Depends(get_db)):
    """List pending extracted ingredients for non-archived contracts only."""
    result = await db.execute(
        select(ContractExtractedIngredient)
        .join(Contract, ContractExtractedIngredient.contract_id == Contract.id)
        .where(
            ContractExtractedIngredient.status == "Pending Review",
            Contract.is_archived.is_(False),
        )
        .order_by(ContractExtractedIngredient.extracted_at.desc())
    )
    return [ExtractedIngredientResponse.model_validate(e) for e in result.scalars().all()]


@router.post("/{contract_id}/reprocess", status_code=200)
async def reprocess_contract(
    contract_id: UUID,
    db: AsyncSession = Depends(get_db),
):
    """Re-run Azure extraction after removing prior terms and extracted ingredients."""
    from app.services.azure_blob_storage import AzureBlobNotConfiguredError, azure_blob_service
    from app.services.contract_extraction_azure import azure_contract_extraction_service

    result = await db.execute(select(Contract).where(Contract.id == contract_id))
    contract = result.scalar_one_or_none()
    if not contract:
        raise NotFoundException("Contract", str(contract_id))

    if contract.is_archived:
        raise BadRequestException("Archived contracts cannot be reprocessed")

    doc_result = await db.execute(
        select(ContractDocument)
        .where(ContractDocument.contract_id == contract_id)
        .order_by(ContractDocument.uploaded_at.desc())
        .limit(1)
    )
    latest_doc = doc_result.scalar_one_or_none()
    if not latest_doc:
        raise BadRequestException("No uploaded document found for this contract")

    pdf_content: bytes
    filename = latest_doc.file_name or "contract.pdf"
    doc_fp = (latest_doc.file_path or "").strip()
    if doc_fp and os.path.isfile(doc_fp):
        with open(doc_fp, "rb") as f:
            pdf_content = f.read()
    elif doc_fp.lower().startswith("https://") and "blob.core.windows.net" in doc_fp.lower():
        try:
            pdf_content = azure_blob_service.download_blob_from_stored_url(doc_fp)
        except AzureBlobNotConfiguredError as e:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail={"error": "azure_not_configured", "message": str(e)},
            ) from e
        except Exception as e:
            raise BadRequestException(
                f"Could not load contract file from blob URL: {e!s}"
            ) from e
    else:
        try:
            pdf_content = azure_blob_service.download_contract(contract_id, filename)
        except AzureBlobNotConfiguredError as e:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail={"error": "azure_not_configured", "message": str(e)},
            ) from e
        except Exception as e:
            raise BadRequestException(
                f"Could not load contract file from storage: {e!s}"
            ) from e

    try:
        extraction_result = await azure_contract_extraction_service.process_contract_upload(
            db=db,
            contract_id=contract_id,
            pdf_content=pdf_content,
            filename=filename,
            user_id=None,
            user_name=_SYSTEM_USER_NAME,
            reprocess=True,
        )
        return {
            "message": "Contract reprocessed successfully",
            "extraction": extraction_result,
        }
    except ValueError as e:
        msg = str(e)
        if "Azure contract extraction is not fully configured" in msg:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail={"error": "azure_not_configured", "message": msg},
            ) from e
        raise BadRequestException(msg) from e
    except Exception as e:
        raise BadRequestException(f"Contract reprocessing failed: {e!s}") from e
