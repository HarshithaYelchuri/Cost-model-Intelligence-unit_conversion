"""One-off: replace missing revision id in alembic_version so Alembic can run again."""
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import asyncpg  # noqa: E402

from app.config import settings  # noqa: E402

GHOST = "20260408_mfg_validation"
STAMP_TO = "20260407_on_hold"


async def main() -> None:
    url = settings.DATABASE_URL.replace("postgresql+asyncpg://", "postgresql://")
    conn = await asyncpg.connect(url)
    try:
        row = await conn.fetchrow("SELECT version_num FROM alembic_version")
        before = row["version_num"] if row else None
        print(f"Before: {before!r}")
        if before == GHOST:
            await conn.execute(
                "UPDATE alembic_version SET version_num = $1 WHERE version_num = $2",
                STAMP_TO,
                GHOST,
            )
        elif before is None:
            await conn.execute(
                "INSERT INTO alembic_version (version_num) VALUES ($1)",
                STAMP_TO,
            )
        after = await conn.fetchval("SELECT version_num FROM alembic_version")
        print(f"After: {after!r}")
    finally:
        await conn.close()


if __name__ == "__main__":
    asyncio.run(main())
