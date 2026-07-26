"""One-off: recompute vendors.total_spend JSON for all vendors (run after migration)."""

import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import select

from app.database import AsyncSessionLocal
from app.models.vendor import Vendor
from app.services.vendor_bom_spend import refresh_vendor_bom_spend


async def main() -> None:
    async with AsyncSessionLocal() as db:
        r = await db.execute(select(Vendor.id))
        ids = [row[0] for row in r.all()]
        for vid in ids:
            await refresh_vendor_bom_spend(db, vid)
        await db.commit()
        print(f"Updated total_spend for {len(ids)} vendors.")


if __name__ == "__main__":
    asyncio.run(main())
