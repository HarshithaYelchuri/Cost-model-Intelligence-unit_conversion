"""On-disk profile photos under ``Backend/data/user_avatars``."""

from pathlib import Path
from uuid import UUID

MAX_AVATAR_BYTES = 2 * 1024 * 1024
ALLOWED_IMAGE_TYPES: dict[str, str] = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
}


def _storage_dir() -> Path:
    base = Path(__file__).resolve().parent.parent / "data" / "user_avatars"
    base.mkdir(parents=True, exist_ok=True)
    return base


def paths_for_user(user_id: UUID) -> list[Path]:
    d = _storage_dir()
    return [d / f"{user_id}{ext}" for ext in ALLOWED_IMAGE_TYPES.values()]


def resolve_stored_avatar(user_id: UUID) -> Path | None:
    for path in paths_for_user(user_id):
        if path.is_file():
            return path
    return None


def delete_stored_avatars(user_id: UUID) -> None:
    for path in paths_for_user(user_id):
        if path.is_file():
            path.unlink()


def save_avatar(user_id: UUID, content_type: str | None, raw: bytes) -> Path:
    if content_type not in ALLOWED_IMAGE_TYPES:
        raise ValueError("Image must be JPEG, PNG, or WebP.")
    if len(raw) > MAX_AVATAR_BYTES:
        raise ValueError(f"Image must be at most {MAX_AVATAR_BYTES // (1024 * 1024)} MB.")
    delete_stored_avatars(user_id)
    ext = ALLOWED_IMAGE_TYPES[content_type]
    path = _storage_dir() / f"{user_id}{ext}"
    path.write_bytes(raw)
    return path
