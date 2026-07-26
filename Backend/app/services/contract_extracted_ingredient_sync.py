"""
Post-extraction sync: map `contract_extracted_ingredients` rows to master `ingredients`
and `ingredient_vendor_sources` for material/ingredient categories only.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.contract import Contract, ContractExtractedIngredient
from app.models.ingredient import Ingredient
from app.services.contract_extracted_actions import DEFAULT_AUTO_CREATE_CATEGORY_FROM_EXTRACTION
from app.services.ingredient_code import generate_unique_ingredient_code
from app.services.ingredient_workflow import (
    append_price_history,
    create_vendor_source_for_new_ingredient_from_extracted,
    ensure_vendor_source_for_extracted_link,
)

logger = logging.getLogger(__name__)


def _normalize_category_for_filter(line_category: str | None) -> str:
    return (line_category or "").strip().lower()


def should_process_contract_extracted_row(line_category: str | None) -> bool:
    """Process only rows whose category mentions material or ingredient."""
    c = _normalize_category_for_filter(line_category)
    return "material" in c or "ingredient" in c


def _normalize_extracted_name_for_match(raw: str | None) -> str:
    return " ".join((raw or "").strip().split())


async def find_ingredient_case_insensitive_exact_name(
    db: AsyncSession, extracted_name: str
) -> Ingredient | None:
    """
    Match master ingredient where lower(trim/normalized name)) equals lower(normalized extracted).
    """
    norm = _normalize_extracted_name_for_match(extracted_name)
    if not norm or norm.lower() == "unknown":
        return None
    db_name_norm = func.regexp_replace(func.trim(Ingredient.name), r"\s+", " ", "g")
    r = await db.execute(
        select(Ingredient)
        .where(func.lower(db_name_norm) == norm.lower())
        .limit(2)
    )
    rows = list(r.scalars().all())
    if not rows:
        return None
    if len(rows) > 1:
        logger.warning(
            "Multiple ingredients share normalized name match for %r; using first id=%s",
            norm,
            rows[0].id,
        )
    return rows[0]


async def process_contract_extracted_ingredients_after_extraction(
    db: AsyncSession,
    contract_id: UUID,
) -> dict[str, Any]:
    """
    For each Pending Review extracted row (material/ingredient category only):
    - Match master by case-insensitive name → Linked + vendor source update
    - Else create ingredient + vendor source → Created New, matched_ingredient_name = \"No Match\"

    Single transaction: caller commits.
    """
    c_row = await db.execute(select(Contract).where(Contract.id == contract_id))
    contract = c_row.scalar_one_or_none()
    if not contract:
        logger.error("process_contract_extracted_ingredients_after_extraction: contract %s not found", contract_id)
        return {"error": "contract_not_found", "processed": 0, "matched": 0, "created": 0, "skipped": 0}

    cei_r = await db.execute(
        select(ContractExtractedIngredient)
        .where(
            ContractExtractedIngredient.contract_id == contract_id,
            ContractExtractedIngredient.status == "Pending Review",
        )
        .order_by(ContractExtractedIngredient.created_at, ContractExtractedIngredient.id)
    )
    rows = list(cei_r.scalars().all())

    stats = {
        "processed": 0,
        "matched": 0,
        "created": 0,
        "skipped": 0,
        "skipped_category": 0,
        "skipped_empty_name": 0,
    }

    for row in rows:
        cat = row.line_category
        if not should_process_contract_extracted_row(cat):
            stats["skipped"] += 1
            stats["skipped_category"] += 1
            logger.debug(
                "Skipping CEI %s: category %r not material/ingredient",
                row.id,
                cat,
            )
            continue

        name = (row.extracted_name or "").strip()
        if not name:
            stats["skipped"] += 1
            stats["skipped_empty_name"] += 1
            logger.debug("Skipping CEI %s: empty ingredient name", row.id)
            continue

        logger.info(
            "Processing contract extracted ingredient %s name=%r category=%r",
            row.id,
            name,
            cat,
        )

        ing = await find_ingredient_case_insensitive_exact_name(db, name)
        if ing is None:
            await db.flush()
            ing = await find_ingredient_case_insensitive_exact_name(db, name)

        if ing is not None:
            logger.info(
                "CEI %s MATCHED master ingredient id=%s name=%r",
                row.id,
                ing.id,
                ing.name,
            )
            await ensure_vendor_source_for_extracted_link(
                db,
                ingredient_id=ing.id,
                contract=contract,
                extracted=row,
            )
            if row.extracted_price is not None:
                await append_price_history(
                    db,
                    ingredient_id=ing.id,
                    price=float(row.extracted_price),
                    unit=row.extracted_unit or ing.unit,
                    vendor_id=contract.vendor_id,
                    contract_id=contract.id,
                    source="extracted_sync_matched",
                )
            row.matched_ingredient_id = ing.id
            row.matched_ingredient_name = ing.name
            row.match_score = 100
            row.status = "Linked"
            row.reviewed_at = datetime.now(timezone.utc)
            stats["matched"] += 1
        else:
            code_val = await generate_unique_ingredient_code(db, name)
            new_ing = Ingredient(
                code=code_val,
                name=name[:255],
                category=DEFAULT_AUTO_CREATE_CATEGORY_FROM_EXTRACTION[:100],
                unit=(row.extracted_unit or "kg")[:20],
                current_price=float(row.extracted_price) if row.extracted_price is not None else None,
                primary_vendor=None,
                status="Available",
                created_by=None,
            )
            db.add(new_ing)
            await db.flush()
            logger.info(
                "CEI %s NO_MATCH: created ingredient id=%s code=%s name=%r",
                row.id,
                new_ing.id,
                code_val,
                name,
            )
            await create_vendor_source_for_new_ingredient_from_extracted(
                db,
                ingredient=new_ing,
                contract=contract,
                extracted=row,
            )
            if row.extracted_price is not None:
                await append_price_history(
                    db,
                    ingredient_id=new_ing.id,
                    price=float(row.extracted_price),
                    unit=new_ing.unit,
                    vendor_id=contract.vendor_id,
                    contract_id=contract.id,
                    source="extracted_sync_created",
                )
            row.matched_ingredient_id = new_ing.id
            row.matched_ingredient_name = "No Match"
            row.match_score = None
            row.status = "Created New"
            row.reviewed_at = datetime.now(timezone.utc)
            stats["created"] += 1

        stats["processed"] += 1
        await db.flush()

    logger.info(
        "contract_extracted_ingredient sync for contract %s: %s",
        contract_id,
        stats,
    )
    return stats
