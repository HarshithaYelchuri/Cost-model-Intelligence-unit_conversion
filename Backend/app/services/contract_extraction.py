"""
Contract extraction orchestration (legacy / alternate entry).

Production uploads use `contract_extraction_azure.azure_contract_extraction_service`.
This module uses the same Azure stack: Document Intelligence for text, **Azure OpenAI only**
(no `llm_service`) for structured parsing.
"""
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from uuid import UUID
from datetime import datetime, timezone, date as date_type

from app.models.contract import (
    Contract,
    ContractTerm,
    ContractDocument,
    ContractExtractedIngredient,
    normalize_contract_extracted_line_category,
)
from app.models.vendor import Vendor
from app.services.contract_extracted_ingredient_sync import (
    process_contract_extracted_ingredients_after_extraction,
)
from app.models.activity import ActivityLog, Notification, PendingAction
from app.schemas.contract_llm_output import (
    ING_MINIMUM_ORDER_QUANTITY,
    ING_MINIMUM_ORDER_QUANTITY_UNIT,
    contract_extracted_ingredient_rules_blob,
    validate_llm_parse,
)
from app.services.azure_blob_storage import azure_blob_service
from app.services.azure_document_intelligence import azure_document_intelligence
from app.services.azure_openai_service import azure_openai_service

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
    return _CATEGORY_ALIASES.get(s.lower(), "Pricing")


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


_MAX_LLM_CHARS = 120_000


class ContractExtractionService:
    """Orchestrates contract document extraction using Azure DI + Azure OpenAI."""

    async def process_contract_upload(
        self,
        db: AsyncSession,
        contract_id: UUID,
        pdf_content: bytes,
        filename: str,
        user_id: UUID,
        user_name: str,
    ) -> dict:
        contract_result = await db.execute(select(Contract).where(Contract.id == contract_id))
        contract = contract_result.scalar_one_or_none()
        if not contract:
            raise ValueError(f"Contract {contract_id} not found")

        vendor_result = await db.execute(select(Vendor).where(Vendor.id == contract.vendor_id))
        vendor = vendor_result.scalar_one_or_none()
        vendor_name = vendor.name if vendor else "Unknown"

        if not azure_document_intelligence.is_configured():
            raise ValueError(
                "Azure Document Intelligence is not configured. Set endpoint and API key."
            )
        if not azure_openai_service.is_configured():
            raise ValueError(
                "Azure OpenAI is not configured. Set AZURE_OPENAI_ENDPOINT and AZURE_OPENAI_API_KEY."
            )

        contract.status = "AI Processing"
        await db.flush()

        try:
            di_result = azure_document_intelligence.extract_contract_content(pdf_content)
            full_text = di_result.get("full_text") or ""
            text_for_llm = full_text[:_MAX_LLM_CHARS] if full_text else ""

            parsed_raw = azure_openai_service.parse_contract_terms(
                contract_text=text_for_llm,
                vendor_name=vendor_name,
                contract_title=contract.title,
            )
            terms_list, ingredients_from_text, metadata = validate_llm_parse(parsed_raw)

            if metadata.get("effective_date"):
                try:
                    contract.start_date = date_type.fromisoformat(str(metadata["effective_date"]))
                except (TypeError, ValueError):
                    pass

            contract.contract_metadata = metadata

            di_conf = float(di_result.get("confidence") or 0.0)
            contract.ai_confidence = int(di_conf * 100) if terms_list else 0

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

            # Persist extracted lines; master match + vendor sync runs in process_contract_extracted_ingredients_after_extraction.
            ingredients_created = 0
            for ing_data in ingredients_from_text:
                lc_norm = normalize_contract_extracted_line_category(
                    ing_data.get("line_category") or ing_data.get("cost_category")
                )
                ename = ing_data.get("ingredient_name") or ing_data.get("name") or ""
                code_val = ing_data.get("code")
                ic = int(ing_data.get("confidence") or 85)
                ic = max(0, min(100, ic))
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
                    extracted_name=(ename[:255] if ename else "Unknown"),
                    line_category=lc_norm,
                    extracted_code=(str(code_val)[:50] if code_val else None),
                    extracted_price=_price_to_decimal(
                        ing_data.get("base_price") if ing_data.get("base_price") is not None else ing_data.get("cost")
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

            if terms_list:
                contract.ai_confidence = max(
                    contract.ai_confidence or 0,
                    sum(int(t.get("confidence") or 0) for t in terms_list) // len(terms_list),
                )

            contract.extracted_terms = terms_created
            contract.status = "Pending Review"
            contract.last_modified = datetime.now(timezone.utc)

            if azure_blob_service.is_configured():
                from io import BytesIO

                blob_url = azure_blob_service.upload_contract(
                    contract_id=contract_id,
                    file_content=BytesIO(pdf_content),
                    filename=filename or "contract.pdf",
                )
                contract.file_path = blob_url
                doc = ContractDocument(
                    contract_id=contract_id,
                    file_name=filename or "contract.pdf",
                    file_path=blob_url,
                    mime_type="application/pdf",
                    file_size=len(pdf_content),
                    uploaded_by=user_id,
                )
                db.add(doc)

            activity = ActivityLog(
                user_id=user_id,
                user_name=user_name,
                user_avatar=(user_name[:2].upper() if user_name else "??"),
                action=f"Uploaded and processed contract '{contract.title}'",
                entity_type="contract",
                entity_id=contract_id,
                activity_type="upload",
                metadata_={
                    "terms_extracted": terms_created,
                    "ingredients_extracted": ingredients_created,
                    "ai_confidence": contract.ai_confidence,
                },
            )
            db.add(activity)

            notification = Notification(
                user_id=user_id,
                type="info",
                title="Contract Processed",
                message=(
                    f"Contract '{contract.title}' has been processed. "
                    f"{terms_created} terms and {ingredients_created} ingredients extracted."
                ),
                entity_type="contract",
                entity_id=contract_id,
                path=f"/contracts/{contract_id}",
            )
            db.add(notification)

            pending_action = PendingAction(
                title=f"Review Contract: {contract.title}",
                type="review",
                priority="high",
                assignee_id=user_id,
                assignee_name=user_name,
                status="pending",
                entity_id=contract_id,
                entity_type="contract",
            )
            db.add(pending_action)

            await db.flush()

            return {
                "success": True,
                "contract_id": str(contract_id),
                "terms_extracted": terms_created,
                "ingredients_extracted": ingredients_created,
                "ai_confidence": contract.ai_confidence,
                "status": contract.status,
            }

        except Exception as e:
            contract.status = "Pending Review"
            await db.flush()
            raise ValueError(f"Contract extraction failed: {e!s}") from e


contract_extraction_service = ContractExtractionService()
