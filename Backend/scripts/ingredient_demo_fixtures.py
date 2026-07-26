"""
Idempotent demo rows for ingredient management UI (list, detail, contract extracted, unmapped).

Safe to call after scripts.seed_data or on an existing DB with ingredients + contracts.
Used by: python -m scripts.seed_data (end of seed), scripts.check_ingredient_apis --seed.
"""

from __future__ import annotations

import sys
from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

_PH_SOURCE = "ui_seed_demo"


async def ensure_ingredient_demo_data(db: AsyncSession) -> None:
    from app.models.contract import Contract, ContractExtractedIngredient
    from app.models.ingredient import Ingredient, IngredientPriceHistory, IngredientVendorSource, UnmappedIngredient
    from app.models.vendor import Vendor

    now = datetime.now(timezone.utc)
    price_key = now.date().strftime("%b-%Y")

    contracts = list((await db.execute(select(Contract).order_by(Contract.title))).scalars().all())
    ingredients = list((await db.execute(select(Ingredient).order_by(Ingredient.code))).scalars().all())
    if not contracts or not ingredients:
        print(
            "  WARN  Skipping ingredient demo fixtures: need at least one contract and one ingredient.",
            file=sys.stderr,
        )
        return

    c0 = contracts[0]
    c1 = contracts[1] if len(contracts) > 1 else contracts[0]
    c2 = contracts[2] if len(contracts) > 2 else contracts[0]
    i0, i1 = ingredients[0], ingredients[1] if len(ingredients) > 1 else ingredients[0]

    # --- Unmapped tab (assign-vendor flow) ---
    unmapped_specs = [
        ("UI-SEED-UN-1", "UI Seed — Maple Syrup Grade A", "Sweeteners", "L", Decimal("12.50"), None),
        ("UI-SEED-UN-2", "UI Seed — Agave Nectar Organic", "Sweeteners", "kg", Decimal("4.20"), i0.id),
        ("UI-SEED-UN-3", "UI Seed — Rice Malt Syrup", "Sweeteners", "kg", Decimal("3.15"), None),
    ]
    for code, name, cat, unit, price, ing_id in unmapped_specs:
        exists = await db.scalar(
            select(func.count()).select_from(UnmappedIngredient).where(UnmappedIngredient.code == code)
        )
        if exists:
            continue
        db.add(
            UnmappedIngredient(
                name=name,
                code=code,
                category=cat,
                unit=unit,
                current_price=price,
                ingredient_id=ing_id,
                created_at=now,
            )
        )

    # --- Contract extracted tab (all statuses for filters + reconcile) ---
    extracted_specs = [
        {
            "code": "UI-SEED-EX-1",
            "contract": c0,
            "name": "UI Seed — Vanilla Oleoresin Extract",
            "price": Decimal("310.00"),
            "unit": "kg",
            "confidence": 92,
            "match_score": 88,
            "matched_id": i0.id,
            "matched_name": i0.name,
            "status": "Pending Review",
        },
        {
            "code": "UI-SEED-EX-2",
            "contract": c1,
            "name": "UI Seed — Novel Sweetener XYZ-200",
            "price": Decimal("18.00"),
            "unit": "kg",
            "confidence": 96,
            "match_score": None,
            "matched_id": None,
            "matched_name": None,
            "status": "Pending Review",
        },
        {
            "code": "UI-SEED-EX-3",
            "contract": c0,
            "name": "UI Seed — Citric Acid Anhydrous Fine",
            "price": Decimal("2.55"),
            "unit": "kg",
            "confidence": 97,
            "match_score": 95,
            "matched_id": i1.id,
            "matched_name": i1.name,
            "status": "Linked",
            "reviewed_at": now,
        },
        {
            "code": "UI-SEED-EX-4",
            "contract": c2,
            "name": "UI Seed — Cocoa Mass Deodorized",
            "price": Decimal("9.10"),
            "unit": "kg",
            "confidence": 90,
            "match_score": 82,
            "matched_id": i1.id,
            "matched_name": i1.name,
            "status": "Created New",
            "reviewed_at": now,
        },
        {
            "code": "UI-SEED-EX-5",
            "contract": c1,
            "name": "UI Seed — Legacy Flavor Marked Ignore",
            "price": Decimal("44.00"),
            "unit": "kg",
            "confidence": 71,
            "match_score": None,
            "matched_id": None,
            "matched_name": None,
            "status": "Ignored",
            "reviewed_at": now,
        },
    ]

    for spec in extracted_specs:
        exists = await db.scalar(
            select(func.count())
            .select_from(ContractExtractedIngredient)
            .where(ContractExtractedIngredient.extracted_code == spec["code"])
        )
        if exists:
            continue
        ct = spec["contract"]
        db.add(
            ContractExtractedIngredient(
                contract_id=ct.id,
                contract_title=ct.title,
                vendor_name=ct.vendor_name,
                extracted_name=spec["name"],
                extracted_code=spec["code"],
                extracted_price=spec["price"],
                extracted_unit=spec["unit"],
                confidence=spec["confidence"],
                matched_ingredient_id=spec["matched_id"],
                matched_ingredient_name=spec["matched_name"],
                match_score=spec["match_score"],
                status=spec["status"],
                extracted_at=now,
                reviewed_at=spec.get("reviewed_at"),
                created_at=now,
            )
        )

    # --- Third vendor on Vanilla (VAN-001) → strong +2 / multi-vendor badges ---
    vanilla = (await db.execute(select(Ingredient).where(Ingredient.code == "VAN-001"))).scalar_one_or_none()
    ingredion = (await db.execute(select(Vendor).where(Vendor.code == "V004"))).scalar_one_or_none()
    if vanilla and ingredion:
        pair_exists = await db.scalar(
            select(func.count())
            .select_from(IngredientVendorSource)
            .where(
                IngredientVendorSource.ingredient_id == vanilla.id,
                IngredientVendorSource.vendor_id == ingredion.id,
            )
        )
        if not pair_exists:
            db.add(
                IngredientVendorSource(
                    ingredient_id=vanilla.id,
                    vendor_id=ingredion.id,
                    vendor_name=ingredion.name,
                    contract_id=None,
                    contract_ref=None,
                    price={price_key: float(Decimal("288.50"))},
                    unit=vanilla.unit,
                    is_primary=False,
                    status="Active",
                    created_at=now,
                )
            )

    # --- Price history: detail price trend (sync path) for vanilla + citric ---
    async def ensure_ph(ing: Ingredient, older: float, newer: float) -> None:
        ph_exists = await db.scalar(
            select(func.count())
            .select_from(IngredientPriceHistory)
            .where(
                IngredientPriceHistory.ingredient_id == ing.id,
                IngredientPriceHistory.source == _PH_SOURCE,
            )
        )
        if ph_exists:
            return
        db.add(
            IngredientPriceHistory(
                ingredient_id=ing.id,
                vendor_id=None,
                price=Decimal(str(older)),
                unit=ing.unit,
                effective_date=date(2025, 6, 1),
                source=_PH_SOURCE,
                recorded_at=now,
            )
        )
        db.add(
            IngredientPriceHistory(
                ingredient_id=ing.id,
                vendor_id=None,
                price=Decimal(str(newer)),
                unit=ing.unit,
                effective_date=date(2026, 1, 15),
                source=_PH_SOURCE,
                recorded_at=now,
            )
        )

    if vanilla:
        prev = float(vanilla.previous_price or vanilla.current_price or 0)
        cur = float(vanilla.current_price or 0)
        await ensure_ph(vanilla, prev, cur)

    citric = (await db.execute(select(Ingredient).where(Ingredient.code == "CIT-004"))).scalar_one_or_none()
    if citric:
        prev_c = float(citric.previous_price or citric.current_price or 0)
        cur_c = float(citric.current_price or 0)
        await ensure_ph(citric, prev_c, cur_c)

    await db.flush()
