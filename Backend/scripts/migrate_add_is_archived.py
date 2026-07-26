"""
Add missing column contracts.is_archived (fixes: column contracts.is_archived does not exist).

Run from the Backend folder (uses DATABASE_URL from .env or default in app.config):

    cd Backend
    ..\\venv\\Scripts\\python.exe scripts\\migrate_add_is_archived.py

Or with venv activated:

    cd Backend
    python scripts/migrate_add_is_archived.py
"""
from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parent.parent
os.chdir(BACKEND_ROOT)
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.config import settings  # noqa: E402


async def main() -> None:
    url = settings.DATABASE_URL.replace("postgresql+asyncpg://", "postgresql://")
    import asyncpg

    conn = await asyncpg.connect(url)
    try:
        await conn.execute(
            "ALTER TABLE contracts ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT false"
        )
        await conn.execute(
            "CREATE INDEX IF NOT EXISTS ix_contracts_is_archived ON contracts (is_archived)"
        )
        print("Done: column contracts.is_archived and index ix_contracts_is_archived are ready.")
    finally:
        await conn.close()


if __name__ == "__main__":
    asyncio.run(main())
