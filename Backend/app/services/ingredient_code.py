"""Generate unique ingredient codes: two letters from name + numeric suffix (e.g. SA-48291)."""

from __future__ import annotations

import random
from uuid import uuid4

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ingredient import Ingredient


def _two_letter_prefix(name: str) -> str:
    letters = [c.upper() for c in (name or "") if c.isalpha()]
    if len(letters) >= 2:
        return letters[0] + letters[1]
    if len(letters) == 1:
        return letters[0] + "X"
    return "XX"


async def generate_unique_ingredient_code(db: AsyncSession, name: str) -> str:
    """Unused code ``{AA}-{n}`` with *AA* from *name* and *n* a random 4–6 digit integer."""
    prefix = _two_letter_prefix(name)
    for _ in range(300):
        n = random.randint(1000, 999_999)
        candidate = f"{prefix}-{n}"
        if len(candidate) > 50:
            candidate = candidate[:50]
        q = await db.execute(select(Ingredient.id).where(Ingredient.code == candidate).limit(1))
        if q.scalar_one_or_none() is None:
            return candidate
    return f"{prefix}-{uuid4().hex[:8].upper()}"[:50]
