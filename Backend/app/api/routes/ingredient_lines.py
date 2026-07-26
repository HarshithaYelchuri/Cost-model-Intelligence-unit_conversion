from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_optional_user
from app.database import get_db
from app.models.cost_model import IngredientLineItem, IngredientLineReviewHistory
from app.models.user import User
from app.schemas.cost_model import IngredientLineItemResponse, IngredientLineItemReviewPatch
from app.core.exceptions import NotFoundException, BadRequestException
from app.services.cost_model_validation import sync_ingredient_line_legacy_status
from app.services.business_rules import business_rules
from app.services.ingredient_allowable_period import ingredient_line_items_to_responses

router = APIRouter(prefix="/ingredient-lines", tags=["Ingredient Lines"])


@router.patch("/{line_id}", response_model=IngredientLineItemResponse)
async def patch_ingredient_line_review(
    line_id: UUID,
    body: IngredientLineItemReviewPatch,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
):
    result = await db.execute(select(IngredientLineItem).where(IngredientLineItem.id == line_id))
    line = result.scalar_one_or_none()
    if not line:
        raise NotFoundException("Ingredient line", str(line_id))

    numeric_changed = False
    qty_or_uc_changed = False
    if body.quantity is not None:
        line.quantity = body.quantity
        numeric_changed = True
        qty_or_uc_changed = True
    if body.unit_cost is not None:
        line.unit_cost = body.unit_cost
        numeric_changed = True
        qty_or_uc_changed = True
    if body.units_per_case is not None:
        line.units_per_case = body.units_per_case
        numeric_changed = True
    if body.total_cost is not None:
        line.total_cost = body.total_cost
        numeric_changed = True
    elif qty_or_uc_changed:
        q = float(line.quantity or 0)
        uc = float(line.unit_cost or 0)
        line.total_cost = q * uc

    if body.review_status is not None:
        new_rs = str(body.review_status).strip()
        if new_rs not in ("PENDING", "APPROVED"):
            raise BadRequestException("review_status must be PENDING or APPROVED")
        prev = line.review_status
        line.review_status = new_rs
        sync_ingredient_line_legacy_status(line)
        db.add(
            IngredientLineReviewHistory(
                ingredient_line_item_id=line.id,
                previous_review_status=prev,
                new_review_status=new_rs,
                changed_by=current_user.id if current_user else None,
                note=body.note,
            )
        )
    elif numeric_changed:
        sync_ingredient_line_legacy_status(line)

    if numeric_changed:
        await db.flush()
        await business_rules.recalculate_cost_model_totals(db, line.cost_model_id)

    await db.commit()
    await db.refresh(line)
    return (await ingredient_line_items_to_responses(db, [line]))[0]
