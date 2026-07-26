"""Match contract-extracted material lines to master ingredients by exact name only."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ingredient import Ingredient


def _normalize_extracted_name(raw: str) -> str:
    """Trim and collapse internal whitespace for comparison (case handled in SQL)."""
    return " ".join((raw or "").strip().split())


async def suggest_materials_ingredient_match(
    db: AsyncSession,
    extracted_name: str,
) -> tuple[UUID | None, str | None, int | None]:
    """
    Return (ingredient_id, ingredient_name, match_score) only when a master ingredient
    exists with the **exact same name** as the extracted line (case-insensitive; whitespace
    trimmed/collapsed on the extracted side; DB side trimmed).

    If this returns (None, None, None), callers leave matched_* null and (for materials
    lines) create a new master ingredient immediately — only exact matches stay Pending Review
    for user link/create-new in the UI.
    """
    norm = _normalize_extracted_name(extracted_name)
    if not norm or norm.lower() == "unknown":
        return None, None, None

    # Compare normalized names: trim + collapse whitespace (PostgreSQL regexp_replace).
    db_name_norm = func.regexp_replace(func.trim(Ingredient.name), r"\s+", " ", "g")
    r = await db.execute(
        select(Ingredient)
        .where(func.lower(db_name_norm) == norm.lower())
        .limit(2)
    )
    rows = list(r.scalars().all())
    if not rows:
        return None, None, None
    ing = rows[0]
    # Second value is always `Ingredient.name` from DB (canonical master name for the match column).
    return ing.id, ing.name, 100
