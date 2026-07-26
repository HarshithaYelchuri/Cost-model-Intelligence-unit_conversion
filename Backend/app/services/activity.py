from sqlalchemy.ext.asyncio import AsyncSession
from uuid import UUID
from datetime import datetime, timezone
from app.models.activity import ActivityLog, Notification


async def log_activity(
    db: AsyncSession,
    user_id: UUID,
    user_name: str,
    user_avatar: str,
    action: str,
    entity_type: str,
    entity_id: UUID,
    activity_type: str,
    metadata: dict | None = None,
) -> ActivityLog:
    """Create an activity log entry."""
    log = ActivityLog(
        user_id=user_id,
        user_name=user_name,
        user_avatar=user_avatar,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        activity_type=activity_type,
        metadata_=metadata,
    )
    db.add(log)
    await db.flush()
    return log


async def create_notification(
    db: AsyncSession,
    user_id: UUID,
    type: str,
    title: str,
    message: str,
    entity_type: str | None = None,
    entity_id: UUID | None = None,
    path: str | None = None,
) -> Notification:
    """Create a notification for a user."""
    notif = Notification(
        user_id=user_id,
        type=type,
        title=title,
        message=message,
        entity_type=entity_type,
        entity_id=entity_id,
        path=path,
    )
    db.add(notif)
    await db.flush()
    return notif
