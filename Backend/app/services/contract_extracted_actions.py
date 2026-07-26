"""Single implementation for contract-extracted ingredient actions (link / create new / ignore).

Routers should call these instead of duplicating logic.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestException, ConflictException, NotFoundException
from app.models.contract import Contract, ContractExtractedIngredient
from app.models.ingredient import Ingredient
from app.schemas.common import MessageResponse
from app.services.ingredient_code import generate_unique_ingredient_code
from app.services.ingredient_workflow import (
    append_price_history,
    create_vendor_source_for_new_ingredient_from_extracted,
    ensure_vendor_source_for_extracted_link,
)

# Used when contract extraction finds no fuzzy name match — ingredient is created in master automatically.
DEFAULT_AUTO_CREATE_CATEGORY_FROM_EXTRACTION = "General"


async def link_extracted_to_master_ingredient(
    db: AsyncSession,
    *,
    extracted_id: UUID,
    ingredient_id: UUID,
) -> MessageResponse:
    result = await db.execute(
        select(ContractExtractedIngredient).where(ContractExtractedIngredient.id == extracted_id)
    )
    extracted = result.scalar_one_or_none()
    if not extracted:
        raise NotFoundException("Extracted Ingredient", str(extracted_id))
    if extracted.status != "Pending Review":
        raise ConflictException("Only Pending Review extractions can be linked")

    c_row = await db.execute(select(Contract).where(Contract.id == extracted.contract_id))
    contract = c_row.scalar_one_or_none()
    if not contract:
        raise NotFoundException("Contract", str(extracted.contract_id))

    i_row = await db.execute(select(Ingredient).where(Ingredient.id == ingredient_id))
    ing = i_row.scalar_one_or_none()
    if not ing:
        raise NotFoundException("Ingredient", str(ingredient_id))

    await ensure_vendor_source_for_extracted_link(
        db, ingredient_id=ingredient_id, contract=contract, extracted=extracted
    )
    extracted.matched_ingredient_id = ingredient_id
    extracted.matched_ingredient_name = ing.name
    extracted.status = "Linked"
    extracted.reviewed_by = None
    extracted.reviewed_at = datetime.now(timezone.utc)
    if extracted.extracted_price:
        await append_price_history(
            db,
            ingredient_id=ingredient_id,
            price=float(extracted.extracted_price),
            unit=extracted.extracted_unit or ing.unit,
            vendor_id=contract.vendor_id,
            contract_id=contract.id,
            source="extracted_link",
        )
    await db.flush()
    return MessageResponse(message="Extracted ingredient linked successfully")


async def create_new_ingredient_from_extracted_row(
    db: AsyncSession,
    *,
    extracted_id: UUID,
    category: str,
    code: Optional[str] = None,
) -> MessageResponse:
    cat = (category or "").strip()
    if not cat:
        raise BadRequestException("category is required")

    result = await db.execute(
        select(ContractExtractedIngredient).where(ContractExtractedIngredient.id == extracted_id)
    )
    extracted = result.scalar_one_or_none()
    if not extracted:
        raise NotFoundException("Extracted Ingredient", str(extracted_id))
    if extracted.status != "Pending Review":
        raise ConflictException("Only Pending Review extractions can create new ingredient")

    c_row = await db.execute(select(Contract).where(Contract.id == extracted.contract_id))
    contract = c_row.scalar_one_or_none()
    if not contract:
        raise NotFoundException("Contract", str(extracted.contract_id))

    code_val = (code or "").strip() if code else ""
    if not code_val:
        code_val = await generate_unique_ingredient_code(db, extracted.extracted_name)
    existing = await db.execute(select(Ingredient).where(Ingredient.code == code_val))
    if existing.scalar_one_or_none():
        raise ConflictException(f"Ingredient code '{code_val}' already exists")

    ingredient = Ingredient(
        code=code_val,
        name=extracted.extracted_name,
        category=cat[:100],
        unit=extracted.extracted_unit or "kg",
        current_price=float(extracted.extracted_price) if extracted.extracted_price is not None else None,
        primary_vendor=None,
        status="Available",
        created_by=None,
    )
    db.add(ingredient)
    await db.flush()
    await create_vendor_source_for_new_ingredient_from_extracted(
        db, ingredient=ingredient, contract=contract, extracted=extracted
    )
    if extracted.extracted_price:
        await append_price_history(
            db,
            ingredient_id=ingredient.id,
            price=float(extracted.extracted_price),
            unit=ingredient.unit,
            vendor_id=contract.vendor_id,
            contract_id=contract.id,
            source="extracted_create_new",
        )

    extracted.matched_ingredient_id = ingredient.id
    extracted.matched_ingredient_name = ingredient.name
    extracted.status = "Created New"
    extracted.reviewed_by = None
    extracted.reviewed_at = datetime.now(timezone.utc)
    await db.flush()
    return MessageResponse(message=f"New ingredient '{ingredient.name}' created from extraction")


async def ignore_contract_extracted_row(
    db: AsyncSession,
    *,
    extracted_id: UUID,
) -> MessageResponse:
    result = await db.execute(
        select(ContractExtractedIngredient).where(ContractExtractedIngredient.id == extracted_id)
    )
    extracted = result.scalar_one_or_none()
    if not extracted:
        raise NotFoundException("Extracted Ingredient", str(extracted_id))
    if extracted.status != "Pending Review":
        raise ConflictException("Only Pending Review extractions can be ignored")
    extracted.status = "Ignored"
    extracted.reviewed_by = None
    extracted.reviewed_at = datetime.now(timezone.utc)
    await db.flush()
    return MessageResponse(message="Extracted ingredient marked as ignored")
