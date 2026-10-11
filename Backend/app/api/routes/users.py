import mimetypes

from fastapi import APIRouter, Depends, Query, HTTPException, status, UploadFile, File
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from typing import Optional
from uuid import UUID

from app.database import get_db
from app.models.user import User
from app.schemas.user import UserResponse, UserUpdate
from app.schemas.common import PaginatedResponse, MessageResponse
from app.core.exceptions import NotFoundException
from app.core.pagination import PaginationParams, paginate
from app.core.security import hash_password
from app.api.deps import get_current_user
from app.services.user_avatar import (
    resolve_stored_avatar,
    save_avatar,
    delete_stored_avatars,
    MAX_AVATAR_BYTES,
)

router = APIRouter(prefix="/users", tags=["Users"])


@router.get("", response_model=PaginatedResponse[UserResponse])
async def list_users(
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    role: Optional[str] = None,
    search: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """List all users with optional filters."""
    query = select(User)
    if role:
        query = query.where(User.role == role)
    if search:
        query = query.where(User.name.ilike(f"%{search}%") | User.email.ilike(f"%{search}%"))

    result = await paginate(db, query, PaginationParams(page=page, page_size=page_size), User)
    result["items"] = [UserResponse.model_validate(u) for u in result["items"]]
    return result


@router.get("/{user_id}/avatar")
async def get_user_avatar(user_id: UUID, current_user: User = Depends(get_current_user)):
    """Return the user's profile photo if one was uploaded (requires auth)."""
    #You can access your own avatar, OR an admin can access someone else's avatar.
    if user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not allowed to view this avatar")
    #finds the stored image.
    path = resolve_stored_avatar(user_id)
    if path is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No profile photo")
    media = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    #sends the actual image back.
    return FileResponse(path, media_type=media)


@router.post("/{user_id}/avatar", status_code=status.HTTP_204_NO_CONTENT)
async def upload_user_avatar(
    user_id: UUID,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Upload a profile photo (JPEG, PNG, or WebP; max 2 MB)."""
    if user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not allowed to update this avatar")

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise NotFoundException("User", str(user_id))

    raw = await file.read()
    #checks size of uploaded avatar
    if len(raw) > MAX_AVATAR_BYTES:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Image too large (max 2 MB)")
    try:
        #stores avatar
        save_avatar(user_id, file.content_type, raw)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

    return None


@router.delete("/{user_id}/avatar", status_code=status.HTTP_204_NO_CONTENT)
async def delete_user_avatar(
    user_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Remove the stored profile photo."""
    if user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not allowed")

    result = await db.execute(select(User).where(User.id == user_id))
    target = result.scalar_one_or_none()
    if not target:
        raise NotFoundException("User", str(user_id))

    delete_stored_avatars(user_id)
    return None

#get specific user by user id
@router.get("/{user_id}", response_model=UserResponse)
async def get_user(user_id: UUID, db: AsyncSession = Depends(get_db)):
    """Get user by ID."""
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise NotFoundException("User", str(user_id))
    return UserResponse.model_validate(user)


@router.patch("/{user_id}", response_model=UserResponse)
async def update_user(
    user_id: UUID,
    body: UserUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Update user profile."""
    if user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not allowed to update this user")

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise NotFoundException("User", str(user_id))

    update_data = body.model_dump(exclude_unset=True)
    new_password = update_data.pop("password", None)
    if new_password:
        user.hashed_password = hash_password(new_password)
    #It also prevents a normal user from changing their own role
    if "role" in update_data and current_user.role != "admin":
        update_data.pop("role")

    new_email = update_data.get("email")
    if new_email is not None and new_email != user.email:
        existing = await db.execute(select(User).where(User.email == new_email))
        if existing.scalar_one_or_none():
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already in use")

    for field, value in update_data.items():
        setattr(user, field, value)

    if "name" in update_data:
        nm = (user.name or "").strip()
        if nm:
            parts = nm.split()
            if len(parts) >= 2:
                user.avatar = (parts[0][0] + parts[-1][0]).upper()
            else:
                user.avatar = (nm[:2] or "??").upper()

    await db.flush()
    await db.refresh(user)
    await db.commit()
    return UserResponse.model_validate(user)


@router.delete("/{user_id}", response_model=MessageResponse)
async def delete_user(
    user_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Delete a user."""
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise NotFoundException("User", str(user_id))

    delete_stored_avatars(user_id)
    await db.delete(user)
    return MessageResponse(message="User deleted successfully")
