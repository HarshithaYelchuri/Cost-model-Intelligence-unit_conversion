"""User-facing notifications for cost model and contract workflows (stores rows in ``notifications``)."""

from __future__ import annotations

from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User
from app.services.activity import create_notification


def _label(name: str | None, fallback: str = "Untitled", max_len: int = 72) -> str:
    s = (name or "").strip() or fallback
    if len(s) <= max_len:
        return s
    return s[: max_len - 1] + "…"


async def _recipient_id(
    db: AsyncSession,
    *,
    current_user: User | None = None,
    acting_user_id: UUID | None = None,
) -> UUID | None:
    if current_user is not None:
        return current_user.id
    if acting_user_id is not None:
        return acting_user_id
    r = await db.execute(
        select(User.id)
        .where(User.deleted_at.is_(None))
        .order_by(User.created_at.asc())
        .limit(1)
    )
    return r.scalar_one_or_none()


# --- Cost models ---


async def notify_cost_model_uploaded(
    db: AsyncSession,
    current_user: User | None,
    cost_model_id: UUID,
    name: str | None,
) -> None:
    uid = await _recipient_id(db, current_user=current_user)
    if not uid:
        return
    lab = _label(name, "Cost model")
    await create_notification(
        db,
        uid,
        "info",
        "Cost model uploaded",
        f"Cost model '{lab}' uploaded. Extraction is in progress...",
        entity_type="cost_model",
        entity_id=cost_model_id,
        path=f"/cost-models/{cost_model_id}",
    )


async def notify_cost_model_validation_started(
    db: AsyncSession,
    current_user: User | None,
    cost_model_id: UUID,
    name: str | None,
) -> None:
    uid = await _recipient_id(db, current_user=current_user)
    if not uid:
        return
    lab = _label(name, "Cost model")
    await create_notification(
        db,
        uid,
        "info",
        "Validation started",
        f"Validation started for '{lab}'. Checking rules and pricing...",
        entity_type="cost_model",
        entity_id=cost_model_id,
        path=f"/cost-models/{cost_model_id}",
    )


async def notify_cost_model_validation_completed(
    db: AsyncSession,
    current_user: User | None,
    cost_model_id: UUID,
    name: str | None,
    status: str | None,
) -> None:
    uid = await _recipient_id(db, current_user=current_user)
    if not uid:
        return
    lab = _label(name, "Cost model")
    st = (status or "").strip().lower()
    notif_type = "success" if st == "passed" else "warning"
    await create_notification(
        db,
        uid,
        notif_type,
        "Validation completed",
        f"Validation completed for '{lab}'. Review results now.",
        entity_type="cost_model",
        entity_id=cost_model_id,
        path=f"/cost-models/{cost_model_id}",
    )


async def notify_cost_model_approved_published(
    db: AsyncSession,
    current_user: User | None,
    cost_model_id: UUID,
    name: str | None,
) -> None:
    uid = await _recipient_id(db, current_user=current_user)
    if not uid:
        return
    lab = _label(name, "Cost model")
    await create_notification(
        db,
        uid,
        "success",
        "Cost model approved",
        f"'{lab}' has been approved and published successfully.",
        entity_type="cost_model",
        entity_id=cost_model_id,
        path=f"/cost-models/{cost_model_id}",
    )


# --- Contracts ---


async def notify_contract_uploaded(
    db: AsyncSession,
    current_user: User | None,
    contract_id: UUID,
    title: str | None,
) -> None:
    uid = await _recipient_id(db, current_user=current_user)
    if not uid:
        return
    lab = _label(title, "Contract")
    await create_notification(
        db,
        uid,
        "success",
        "Contract uploaded",
        f"Contract '{lab}' uploaded successfully.",
        entity_type="contract",
        entity_id=contract_id,
        path=f"/contracts/{contract_id}",
    )


async def notify_contract_extraction_started(
    db: AsyncSession,
    acting_user_id: UUID | None,
    contract_id: UUID,
    title: str | None,
) -> None:
    uid = await _recipient_id(db, acting_user_id=acting_user_id)
    if not uid:
        return
    lab = _label(title, "Contract")
    await create_notification(
        db,
        uid,
        "info",
        "Extraction in progress",
        f"Extracting details from '{lab}' (vendor, dates, terms)...",
        entity_type="contract",
        entity_id=contract_id,
        path=f"/contracts/{contract_id}",
    )


async def notify_contract_extraction_completed(
    db: AsyncSession,
    acting_user_id: UUID | None,
    contract_id: UUID,
    title: str | None,
) -> None:
    uid = await _recipient_id(db, acting_user_id=acting_user_id)
    if not uid:
        return
    lab = _label(title, "Contract")
    await create_notification(
        db,
        uid,
        "success",
        "Extraction complete",
        f"Extraction completed for '{lab}'. Review ingredients and terms.",
        entity_type="contract",
        entity_id=contract_id,
        path=f"/contracts/{contract_id}",
    )


async def notify_contract_verified_active(
    db: AsyncSession,
    current_user: User | None,
    contract_id: UUID,
    title: str | None,
) -> None:
    uid = await _recipient_id(db, current_user=current_user)
    if not uid:
        return
    lab = _label(title, "Contract")
    await create_notification(
        db,
        uid,
        "success",
        "Contract verified",
        f"'{lab}' is verified and now active.",
        entity_type="contract",
        entity_id=contract_id,
        path=f"/contracts/{contract_id}",
    )
