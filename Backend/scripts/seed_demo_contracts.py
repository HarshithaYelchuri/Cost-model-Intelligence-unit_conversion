"""
Seed two demo contracts (one active, one archived) with documents, terms, and extracted ingredients.

Run from Backend folder:
  python scripts/seed_demo_contracts.py

Requires DATABASE_URL in .env and existing DB tables.
"""
from __future__ import annotations

import asyncio
import pathlib
import uuid
from datetime import date, datetime, timezone

from sqlalchemy import select

from app.config import settings
from app.database import AsyncSessionLocal
from app.models.contract import Contract, ContractDocument, ContractExtractedIngredient, ContractTerm
from app.models.vendor import Vendor
from app.services.vendor_stats import refresh_vendor_contract_metrics

# Fixed UUIDs for docs / manual testing
DEMO_VENDOR_ID = uuid.UUID("a1111111-1111-1111-1111-111111111111")
CONTRACT_ACTIVE_ID = uuid.UUID("b0000001-0000-0000-0000-000000000001")
CONTRACT_ARCHIVED_ID = uuid.UUID("b0000002-0000-0000-0000-000000000002")

MINIMAL_PDF = b"""%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R>>endobj
xref
0 4
0000000000 65535 f 
0000000010 00000 n 
0000000060 00000 n 
0000000117 00000 n 
trailer<</Size 4/Root 1 0 R>>
startxref
190
%%EOF"""


def _ensure_demo_pdf() -> str:
    base = pathlib.Path(settings.UPLOAD_DIR).resolve() / "demo"
    base.mkdir(parents=True, exist_ok=True)
    path = base / "demo_contract.pdf"
    if not path.is_file():
        try:
            import urllib.request

            urllib.request.urlretrieve(
                "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf",
                path,
            )
        except Exception:
            path.write_bytes(MINIMAL_PDF)
    return str(path)


async def seed() -> None:
    pdf_path = _ensure_demo_pdf()
    now = datetime.now(timezone.utc)
    file_size = pathlib.Path(pdf_path).stat().st_size

    async with AsyncSessionLocal() as db:
        existing = await db.get(Contract, CONTRACT_ACTIVE_ID)
        if existing:
            print("Demo contracts already seeded (active id exists). Delete rows to re-run.")
            return

        vendor = await db.get(Vendor, DEMO_VENDOR_ID)
        if not vendor:
            vendor = Vendor(
                id=DEMO_VENDOR_ID,
                code="DEMO-SEED-01",
                name="Demo Seed Vendor",
                category="Ingredients Supplier",
                status="Active",
            )
            db.add(vendor)
            await db.flush()

        c_active = Contract(
            id=CONTRACT_ACTIVE_ID,
            title="Demo Active Contract (unarchived)",
            vendor_id=DEMO_VENDOR_ID,
            vendor_name="Demo Seed Vendor",
            type="Master Agreement",
            status="Pending Review",
            start_date=date(2026, 1, 1),
            end_date=date(2026, 12, 31),
            total_value=125000.00,
            product_count=4,
            ai_confidence=88,
            extracted_terms=3,
            file_path=pdf_path,
            uploaded_by_name="seed",
            last_modified=now,
            is_archived=False,
        )
        c_arch = Contract(
            id=CONTRACT_ARCHIVED_ID,
            title="Demo Archived Contract",
            vendor_id=DEMO_VENDOR_ID,
            vendor_name="Demo Seed Vendor",
            type="Purchase Order",
            status="Active",
            start_date=date(2025, 6, 1),
            end_date=date(2026, 5, 31),
            total_value=45000.00,
            product_count=2,
            ai_confidence=92,
            extracted_terms=2,
            file_path=pdf_path,
            uploaded_by_name="seed",
            last_modified=now,
            is_archived=True,
            deleted_at=now,
            deleted_by=None,
        )
        db.add_all([c_active, c_arch])
        await db.flush()

        for cid, title in [
            (CONTRACT_ACTIVE_ID, "Demo Active Contract (unarchived)"),
            (CONTRACT_ARCHIVED_ID, "Demo Archived Contract"),
        ]:
            db.add(
                ContractDocument(
                    contract_id=cid,
                    file_name="demo_contract.pdf",
                    file_path=pdf_path,
                    mime_type="application/pdf",
                    file_size=file_size,
                    version="v1.0",
                    uploaded_at=now,
                )
            )

        terms_active = [
            ("Base unit price — soy isolate", "Pricing", "$6.20/kg FOB", 94, "Page 4, Sec 2.1", "Needs Review"),
            ("Minimum quarterly volume", "Volume", "500 MT per quarter", 91, "Page 5, Sec 3.1", "Needs Review"),
            ("Payment terms", "Payment", "Net 45 days", 89, "Page 10, Sec 6.1", "Verified"),
        ]
        for clause, cat, val, conf, pref, st in terms_active:
            db.add(
                ContractTerm(
                    contract_id=CONTRACT_ACTIVE_ID,
                    clause=clause,
                    category=cat,
                    extracted_value=val,
                    confidence=conf,
                    page_ref=pref,
                    status=st,
                )
            )

        terms_arch = [
            ("Corn syrup bulk price", "Pricing", "$1.85/kg", 90, "Page 2", "Needs Review"),
            ("Lead time standard", "Delivery", "14 business days", 87, "Page 6", "Disputed"),
        ]
        for clause, cat, val, conf, pref, st in terms_arch:
            db.add(
                ContractTerm(
                    contract_id=CONTRACT_ARCHIVED_ID,
                    clause=clause,
                    category=cat,
                    extracted_value=val,
                    confidence=conf,
                    page_ref=pref,
                    status=st,
                )
            )

        ing_active = [
            ("Organic Vanilla Extract", "VAN-ORG", 285.0, "kg", 93, "Pending Review"),
            ("Maltodextrin DE 15", "MD-15", 1.72, "kg", 88, "Pending Review"),
        ]
        for name, code, price, unit, conf, st in ing_active:
            db.add(
                ContractExtractedIngredient(
                    contract_id=CONTRACT_ACTIVE_ID,
                    contract_title=c_active.title,
                    vendor_name="Demo Seed Vendor",
                    extracted_name=name,
                    extracted_code=code,
                    extracted_price=price,
                    extracted_unit=unit,
                    confidence=conf,
                    match_score=85,
                    status=st,
                )
            )

        ing_arch = [
            ("High Fructose Corn Syrup", "HFCS-55", 1.15, "kg", 91, "Linked"),
            ("Citric Acid Anhydrous", "CAA-01", 1.45, "kg", 86, "Ignored"),
        ]
        for name, code, price, unit, conf, st in ing_arch:
            db.add(
                ContractExtractedIngredient(
                    contract_id=CONTRACT_ARCHIVED_ID,
                    contract_title=c_arch.title,
                    vendor_name="Demo Seed Vendor",
                    extracted_name=name,
                    extracted_code=code,
                    extracted_price=price,
                    extracted_unit=unit,
                    confidence=conf,
                    match_score=72,
                    status=st,
                )
            )

        await db.commit()
        await refresh_vendor_contract_metrics(db, DEMO_VENDOR_ID)
        await db.commit()

    print("Demo contracts seeded OK.")
    print(f"  Active (unarchived):   {CONTRACT_ACTIVE_ID}")
    print(f"  Archived:             {CONTRACT_ARCHIVED_ID}")
    print(f"  PDF path:             {pdf_path}")


if __name__ == "__main__":
    asyncio.run(seed())
