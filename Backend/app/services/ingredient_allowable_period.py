"""
Enrich ingredient line API responses with allowable_change_period_months from ContractExtractedIngredient.rules.
"""
from __future__ import annotations

from typing import Sequence
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.contract import ContractExtractedIngredient
from app.models.cost_model import IngredientLineItem
from app.schemas.cost_model import IngredientLineItemResponse


def allowable_change_period_months_from_rules(rules: dict | None) -> int | None:
    """
    `rules.allowable_change_period`: months cadence from contract extraction (e.g. 1 monthly, 3 quarterly).
    Legacy value 4 (old quarterly code) is normalized to 3.
    """
    if not rules:
        return None
    for key in ("allowable_change_period", "allowable_frequency_period"):
        v = rules.get(key)
        if v is not None and str(v).strip() != "":
            try:
                n = int(float(v))
                if n == 4:
                    n = 3
                if n > 0:
                    return n
            except (TypeError, ValueError):
                pass
    return None


async def ingredient_line_items_to_responses(
    db: AsyncSession,
    lines: Sequence[IngredientLineItem],
) -> list[IngredientLineItemResponse]:
    lines_list = list(lines)
    cei_ids = [li.contract_extracted_ingredient_id for li in lines_list if li.contract_extracted_ingredient_id]
    rules_map: dict[UUID, dict] = {}
    if cei_ids:
        r = await db.execute(
            select(ContractExtractedIngredient.id, ContractExtractedIngredient.rules).where(
                ContractExtractedIngredient.id.in_(cei_ids)
            )
        )
        for row in r.all():
            rid, rules = row[0], row[1]
            rules_map[rid] = rules if isinstance(rules, dict) else {}
    out: list[IngredientLineItemResponse] = []
    for li in lines_list:
        base = IngredientLineItemResponse.model_validate(li)
        cei_id = li.contract_extracted_ingredient_id
        months = allowable_change_period_months_from_rules(rules_map.get(cei_id) if cei_id else None)
        out.append(base.model_copy(update={"allowable_change_period_months": months}))
    return out
