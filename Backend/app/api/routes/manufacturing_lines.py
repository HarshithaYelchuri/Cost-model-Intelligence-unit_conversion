from uuid import UUID

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_optional_user
from app.database import get_db
from app.models.cost_model import ManufacturingLineItem
from app.models.user import User
from app.schemas.cost_model import ManufacturingLineItemResponse, ManufacturingLineItemReviewPatch
from app.core.exceptions import NotFoundException, BadRequestException
from app.services.cost_model_validation import sync_manufacturing_line_legacy_status

router = APIRouter(prefix="/manufacturing-lines", tags=["Manufacturing Lines"])


@router.patch("/{line_id}", response_model=ManufacturingLineItemResponse)
async def patch_manufacturing_line_review(
    line_id: UUID,
    body: ManufacturingLineItemReviewPatch,
    db: AsyncSession = Depends(get_db),
    current_user: User | None = Depends(get_optional_user),
):
    """Update review status on a manufacturing line (Approve / Keep pending from UI)."""
    result = await db.execute(select(ManufacturingLineItem).where(ManufacturingLineItem.id == line_id))
    line = result.scalar_one_or_none()
    if not line:
        raise NotFoundException("Manufacturing line", str(line_id))

    new_rs = str(body.review_status).strip()
    if new_rs not in ("PENDING", "APPROVED"):
        raise BadRequestException("review_status must be PENDING or APPROVED")
    line.review_status = new_rs
    sync_manufacturing_line_legacy_status(line)

    await db.commit()
    await db.refresh(line)
    return ManufacturingLineItemResponse.model_validate(line)
