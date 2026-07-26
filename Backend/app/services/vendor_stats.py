"""Keep vendor denormalized contract metrics in sync with contracts table."""
from __future__ import annotations

from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.contract import Contract
from app.models.vendor import Vendor


async def refresh_vendor_contract_metrics(db: AsyncSession, vendor_id: UUID) -> None:
    """Recompute contract_count and last_activity from non-deleted contracts.

    Vendor ``total_spend`` is month-wise BOM aggregates; see ``vendor_bom_spend.refresh_vendor_bom_spend``.
    """
    cnt = (
        await db.execute(
            select(func.count(Contract.id)).where(
                Contract.vendor_id == vendor_id,
                Contract.deleted_at.is_(None),
                Contract.is_archived.is_(False),
            )
        )
    ).scalar_one()
    cnt = int(cnt)

    last_mod = await db.execute(
        select(Contract.last_modified)
        .where(
            Contract.vendor_id == vendor_id,
            Contract.deleted_at.is_(None),
            Contract.is_archived.is_(False),
        )
        .order_by(Contract.last_modified.desc())
        .limit(1)
    )
    last_activity = last_mod.scalar_one_or_none()

    await db.execute(
        update(Vendor)
        .where(Vendor.id == vendor_id)
        .values(
            contract_count=cnt,
            last_activity=last_activity,
        )
    )
