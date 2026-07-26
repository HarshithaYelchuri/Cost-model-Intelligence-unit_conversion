"""
Seed script — populates the database with initial data matching the frontend mock data.

Run: python -m scripts.seed_data

Note: Re-running on a non-empty database will duplicate SKUs and fail unique constraints.
      Use a fresh database or drop tables before re-seeding.

For an existing database (users already present), add dashboard widgets only:
      python -m scripts.seed_dashboard_demo

Includes idempotent ingredient UI demo data (unmapped + contract-extracted rows, extra vendor
on VAN-001, price history) via scripts.ingredient_demo_fixtures — safe for ingredient screens.
"""
import asyncio
import uuid
from datetime import date, datetime, timedelta, timezone

from dateutil.relativedelta import relativedelta

from app.database import AsyncSessionLocal, engine, Base
from sqlalchemy import select
from app.models.user import User
from app.models.vendor import Vendor, VendorRiskAssessment
from app.models.product import Product, BOMItem
from app.models.ingredient import Ingredient, IngredientVendorSource
from app.models.contract import Contract
from app.models.cost_model import CostModel
from app.models.validation import ValidationReport
from app.models.activity import ActivityLog, PendingAction, Notification
from app.core.security import hash_password
from app.services import product_bom as bom_svc
from scripts.ingredient_demo_fixtures import ensure_ingredient_demo_data


async def seed():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncSessionLocal() as db:
        now = datetime.now(timezone.utc)
        price_key = now.date().strftime("%b-%Y")

        # --- Users ---
        admin = User(
            id=uuid.uuid4(),
            email="admin@costmodel.io",
            name="Jane Doe",
            avatar="JD",
            role="admin",
            department="Engineering",
            hashed_password=hash_password("admin123"),
        )
        analyst = User(
            id=uuid.uuid4(),
            email="analyst@costmodel.io",
            name="John Smith",
            avatar="JS",
            role="analyst",
            department="Finance",
            hashed_password=hash_password("analyst123"),
        )
        db.add_all([admin, analyst])
        await db.flush()

        # --- Vendors ---
        vendor_data = [
            ("V001", "Cargill Inc.", "Raw Materials", "Active", 5, 4500000, 15),
            ("V002", "ADM Global", "Raw Materials", "Active", 3, 3200000, 22),
            ("V003", "Barry Callebaut", "Specialty Ingredients", "Active", 4, 2800000, 18),
            ("V004", "Ingredion", "Specialty Ingredients", "Active", 2, 1500000, 35),
            ("V005", "Kerry Group", "Flavoring", "Pending", 1, 890000, 42),
            ("V006", "Tate & Lyle", "Sweeteners", "Active", 3, 2100000, 12),
            ("V007", "Olam International", "Raw Materials", "Active", 2, 1750000, 28),
            ("V008", "Firmenich", "Flavoring", "Inactive", 1, 670000, 55),
            ("V009", "Givaudan", "Flavoring", "Active", 2, 1200000, 20),
            ("V010", "BASF Food", "Preservatives", "Active", 3, 980000, 30),
        ]
        vendors: list[Vendor] = []
        for code, name, cat, status, cc, spend, risk in vendor_data:
            v = Vendor(
                code=code,
                name=name,
                category=cat,
                status=status,
                contact_name=f"Contact for {name}",
                contact_email=f"contact@{name.lower().replace(' ', '')}.com",
                phone="+1-555-0100",
                address="123 Corporate Blvd",
                country="United States",
                contract_count=cc,
                total_spend={},
                risk_score=risk,
                last_activity=now,
                created_by=admin.id,
            )
            vendors.append(v)
        db.add_all(vendors)
        await db.flush()

        v = vendors  # shorthand

        # --- Products (unit_cost on row; ingredient_count synced from BOM; margin from formula) ---
        product_rows = [
            ("VEP-2024-001", "Vanilla Extract Premium", "Extracts", 0, 46.90, 200.0, "VENDOR_MAPPED"),
            ("CCB-2024-002", "Cocoa Butter Blend", "Chocolate", 1, 90.01, 160.0, "VENDOR_MAPPED"),
            ("NSS-2024-003", "Natural Sugar Syrup", "Sweeteners", 5, 46.30, 40.0, "VENDOR_MAPPED"),
            ("CFL-2024-004", "Citrus Flavor Liquid", "Flavors", 4, 3.35, 100.0, "VENDOR_MAPPED"),
            ("PPO-2024-005", "Palm Oil Refined", "Oils", 0, 24.00, 60.0, "VENDOR_MAPPED"),
            ("IND-2024-001", "Simple Syrup Base", "Sweeteners", None, 9.70, 5.0, "INDEPENDENT"),
        ]
        products: list[Product] = []
        for row in product_rows:
            sku, name, cat, pvi, unit_cost, target, mtype = row
            pv_id = vendors[pvi].id if pvi is not None else None
            pv_name = vendors[pvi].name if pvi is not None else None
            p = Product(
                sku=sku,
                name=name,
                category=cat,
                mapping_type=mtype,
                primary_vendor_id=pv_id,
                primary_vendor_name=pv_name,
                status="Active",
                unit_cost={price_key: float(unit_cost)} if unit_cost is not None else None,
                target_cost=target,
                margin=None,
                ingredient_count=0,
                created_by=admin.id,
            )
            products.append(p)
            db.add(p)
        await db.flush()

        p0, p1, p2, p3, p4, p5 = products

        # --- Ingredients ---
        ingredient_data = [
            ("VAN-001", "Vanilla Beans", "Flavoring", "kg", 285.00, 275.00, 3.6, "Madagascar"),
            ("COC-002", "Cocoa Powder", "Chocolate", "kg", 8.50, 8.20, 3.7, "Ghana"),
            ("SUG-003", "Cane Sugar", "Sweetener", "kg", 0.85, 0.82, 3.7, "Brazil"),
            ("CIT-004", "Citric Acid", "Preservative", "kg", 2.40, 2.35, 2.1, "China"),
            ("PLM-005", "Palm Oil", "Oil", "L", 1.20, 1.15, 4.3, "Malaysia"),
            ("LEC-006", "Soy Lecithin", "Emulsifier", "kg", 3.80, 3.65, 4.1, "Argentina"),
            ("MIL-007", "Milk Powder", "Dairy", "kg", 6.20, 5.90, 5.1, "New Zealand"),
            ("SOR-008", "Sorbitol", "Sweetener", "kg", 1.90, 1.85, 2.7, "France"),
            ("PEC-009", "Pectin", "Thickener", "kg", 22.50, 21.80, 3.2, "Denmark"),
            ("ASC-010", "Ascorbic Acid", "Vitamin", "kg", 12.00, 11.50, 4.3, "China"),
            ("GEL-011", "Gelatin", "Stabilizer", "kg", 15.75, 15.20, 3.6, "Germany"),
            ("XAN-012", "Xanthan Gum", "Thickener", "kg", 18.90, 18.30, 3.3, "USA"),
        ]
        ingredients: list[Ingredient] = []
        for code, name, cat, unit, price, prev, change, origin in ingredient_data:
            status = "Available"
            if code == "SOR-008":
                status = "Limited"
            elif code == "GEL-011":
                status = "Unavailable"
            ing = Ingredient(
                code=code,
                name=name,
                category=cat,
                unit=unit,
                current_price=price,
                previous_price=prev,
                price_change=change,
                primary_vendor=vendors[0].name,
                origin=origin,
                status=status,
                created_by=admin.id,
            )
            ingredients.append(ing)
            db.add(ing)
        await db.flush()

        i = ingredients

        # --- Contracts ---
        contract_data = [
            ("Cargill Raw Materials 2025", 0, "Master Agreement", "Active", 1250000, 92, 24),
            ("ADM Commodity Supply", 1, "Master Agreement", "Active", 980000, 88, 18),
            ("Barry Callebaut Cocoa", 2, "Purchase Order", "AI Processing", 450000, 85, 12),
            ("Kerry Flavoring Agreement", 4, "Master Agreement", "Under Negotiation", 320000, None, 0),
            ("Tate & Lyle Sweeteners", 5, "Renewal", "Active", 680000, 95, 15),
        ]
        contracts: list[Contract] = []
        for title, vi, ctype, status, value, conf, terms in contract_data:
            c = Contract(
                title=title,
                vendor_id=vendors[vi].id,
                vendor_name=vendors[vi].name,
                type=ctype,
                status=status,
                start_date=date(2025, 1, 1),
                end_date=date(2025, 12, 31),
                total_value=value,
                ai_confidence=conf,
                extracted_terms=terms,
                uploaded_by=admin.id,
                uploaded_by_name=admin.name,
            )
            contracts.append(c)
            db.add(c)
        await db.flush()

        # --- Ingredient vendor sources (for VENDOR_MAPPED BOM pricing) ---
        # Tuples: ingredient_idx, vendor_idx, price, unit, is_primary, contract_idx | None
        cargill_contract_id = contracts[0].id
        ivs_specs = [
            (0, 0, 285.00, "kg", True, cargill_contract_id),
            (0, 8, 292.00, "kg", False, None),
            (1, 2, 8.50, "kg", True, None),
            (1, 0, 8.55, "kg", False, None),
            (2, 5, 0.85, "kg", True, None),
            (2, 1, 0.88, "kg", False, None),
            (3, 9, 2.40, "kg", True, None),
            (4, 0, 1.20, "L", True, None),
            (5, 0, 3.80, "kg", True, None),
            (5, 1, 3.75, "kg", False, None),
            (7, 5, 1.90, "kg", True, None),
            (11, 3, 18.90, "kg", True, None),
        ]
        for ii, vi, price, unit, is_primary, contract_id in ivs_specs:
            db.add(
                IngredientVendorSource(
                    ingredient_id=i[ii].id,
                    vendor_id=v[vi].id,
                    vendor_name=v[vi].name,
                    contract_id=contract_id,
                    price={price_key: float(price)},
                    unit=unit,
                    is_primary=is_primary,
                    status="Active",
                    created_at=now,
                )
            )
        await db.flush()

        def add_bom(
            product: Product,
            ing: Ingredient,
            vendor: Vendor | None,
            qty: float,
            unit: str,
            line_cost: float,
        ) -> None:
            db.add(
                BOMItem(
                    product_id=product.id,
                    product_name=product.name,
                    ingredient_id=ing.id,
                    ingredient_name=ing.name,
                    vendor_id=vendor.id if vendor else None,
                    vendor_name=vendor.name if vendor else None,
                    quantity=qty,
                    unit=unit,
                    cost={price_key: round(line_cost, 2)},
                    created_at=now,
                    updated_at=now,
                )
            )

        # Product 0 — Vanilla (multi-vendor)
        add_bom(p0, i[0], v[0], 0.15, "kg", 285.00 * 0.15)
        add_bom(p0, i[5], v[1], 0.5, "kg", 3.75 * 0.5)
        add_bom(p0, i[2], v[5], 2.0, "kg", 0.85 * 2.0)
        add_bom(p0, i[7], v[5], 0.3, "kg", 1.90 * 0.3)

        # Product 1 — Cocoa blend
        add_bom(p1, i[1], v[2], 10.0, "kg", 8.50 * 10.0)
        add_bom(p1, i[5], v[0], 0.2, "kg", 3.80 * 0.2)
        add_bom(p1, i[2], v[5], 5.0, "kg", 0.85 * 5.0)

        # Product 2 — Sugar syrup
        add_bom(p2, i[2], v[5], 50.0, "kg", 0.85 * 50.0)
        add_bom(p2, i[7], v[5], 2.0, "kg", 1.90 * 2.0)

        # Product 3 — Citrus flavor
        add_bom(p3, i[3], v[9], 1.0, "kg", 2.40 * 1.0)
        add_bom(p3, i[11], v[3], 0.05, "kg", 18.90 * 0.05)

        # Product 4 — Palm oil
        add_bom(p4, i[4], v[0], 20.0, "L", 1.20 * 20.0)

        # Product 5 — INDEPENDENT (no vendor_id)
        add_bom(p5, i[2], None, 10.0, "kg", 0.85 * 10.0)
        add_bom(p5, i[3], None, 0.5, "kg", 2.40 * 0.5)

        await db.flush()

        for prod in products:
            await bom_svc.sync_product_vendors(db, prod.id)
            await bom_svc.calculate_product_cost(db, prod.id)

        await db.flush()

        # --- Vendor risk assessments (vendors that appear in BOMs above) ---
        vendor_risk_specs = [
            (0, "Low"),
            (1, "Medium"),
            (2, "Low"),
            (3, "Medium"),
            (5, "Low"),
            (9, "High"),
        ]
        for vi, level in vendor_risk_specs:
            db.add(
                VendorRiskAssessment(
                    vendor_id=v[vi].id,
                    vendor_name=v[vi].name,
                    risk_score=20 + vi * 5,
                    risk_level=level,
                    findings=2,
                    assessed_at=now,
                    assessed_by=admin.id,
                )
            )
        await db.flush()

        # --- Cost Models (timestamps drive dashboard KPIs / sparklines) ---
        cm_data = [
            ("Cargill Q1 2026 Cost Model", 0, "Draft", 24500, -2.3, 23, "Q1 2026", "April 2025", 0),
            ("ADM April Pricing", 1, "Pending Validation", 18200, 3.1, 18, "Q2 2025", "April 2025", 1),
            ("Barry Callebaut Cocoa Model", 2, "Validated", 12800, 1.5, 12, "Q1 2026", "March 2025", 2),
            ("Ingredion Specialty Model", 3, "Approved", 8900, -0.8, 9, "Q2 2025", "March 2025", 1),
            ("Kerry Flavor Pricing", 4, "Rejected", 5600, 8.2, 7, "Q1 2026", "April 2025", 0),
        ]
        cm_data_extra = [
            ("Givaudan Vanilla Q4", 8, "Approved", 15200, 0.5, 15, "Q4 2025", "Dec 2025", 5),
            ("BASF Preservative Rollup", 9, "Approved", 9800, -1.1, 11, "Q1 2026", "Jan 2026", 4),
            ("Tate & Lyle Sweetener Q3", 5, "Pending Validation", 12100, 2.0, 13, "Q3 2025", "Sep 2025", 3),
            ("Olam Cocoa Hedge Model", 6, "Draft", 7600, 4.2, 8, "Q2 2025", "Aug 2025", 2),
            ("Firmenich Pilot Batch", 7, "Approved", 4300, -0.3, 6, "Q1 2026", "Feb 2026", 1),
            ("Cargill Soy Q2", 0, "Validated", 19800, 1.1, 19, "Q2 2025", "Jun 2025", 4),
            ("ADM Winter Wheat", 1, "Rejected", 11200, 6.5, 10, "Q4 2025", "Nov 2025", 5),
            ("Kerry Seasonal Blend", 4, "Pending Validation", 6700, 0.9, 7, "Q1 2026", "Mar 2026", 0),
        ]
        products_ordered = await db.execute(select(Product).order_by(Product.sku))
        products_list = list(products_ordered.scalars().all())

        def add_cost_model(
            name: str,
            vi: int,
            status: str,
            total: float,
            var: float,
            li: int,
            tp: str,
            period: str,
            uploaded_months_ago: int,
            pr_idx: int,
        ) -> None:
            pr = products_list[pr_idx % len(products_list)]
            uploaded_at = now - relativedelta(months=uploaded_months_ago, days=pr_idx % 9)
            approved_at = None
            rejected_at = None
            validated_at = None
            if status == "Approved":
                approved_at = now - timedelta(days=3 + (pr_idx % 5))
            if status == "Rejected":
                rejected_at = now - timedelta(days=8 + (pr_idx % 4))
            if status == "Validated":
                validated_at = now - timedelta(days=12)
            cm = CostModel(
                name=name,
                vendor_id=vendors[vi].id,
                vendor_name=vendors[vi].name,
                product_id=pr.id,
                product_name=pr.name,
                version="v1.0",
                status=status,
                total_cost=total,
                variance=var,
                line_items=li,
                region="North America",
                target_period=tp,
                period=period,
                uploaded_at=uploaded_at,
                uploaded_by=admin.id,
                uploaded_by_name=admin.name,
                approved_at=approved_at,
                approved_by=admin.id if approved_at else None,
                rejected_at=rejected_at,
                rejected_by=analyst.id if rejected_at else None,
                validated_at=validated_at,
                validated_by=admin.id if validated_at else None,
            )
            db.add(cm)

        for idx, row in enumerate(cm_data):
            name, vi, status, total, var, li, tp, period, up_mo = row
            add_cost_model(name, vi, status, total, var, li, tp, period, up_mo, idx)

        for j, row in enumerate(cm_data_extra):
            name, vi, status, total, var, li, tp, period, up_mo = row
            add_cost_model(name, vi, status, total, var, li, tp, period, up_mo, len(cm_data) + j)

        await db.flush()

        # --- Validation reports (one per cost model; created_at powers donut + monthly trend) ---
        cm_rows = (await db.execute(select(CostModel).order_by(CostModel.uploaded_at))).scalars().all()

        def report_status_for_cm(cm: CostModel) -> str:
            m = {
                "Draft": "Pending",
                "Pending Validation": "In Progress",
                "Validated": "Passed",
                "Approved": "Passed",
                "Rejected": "Failed",
            }
            return m.get(cm.status, "Pending")

        for i, cm in enumerate(cm_rows):
            month_back = i % 6
            vr_created = now - relativedelta(months=month_back, days=(i % 12) + 1)
            st = report_status_for_cm(cm)
            completed_at = None
            if st in ("Passed", "Failed"):
                completed_at = vr_created + timedelta(days=2 + (i % 3))
            discrepancies = 4 if st == "Failed" else (1 if i % 7 == 0 else 0)
            overall = 72 if st == "Passed" else (41 if st == "Failed" else None)
            db.add(
                ValidationReport(
                    cost_model_id=cm.id,
                    cost_model_name=cm.name,
                    vendor_name=cm.vendor_name,
                    status=st,
                    overall_score=overall,
                    discrepancies=discrepancies,
                    total_checks=10,
                    passed_checks=8 if st == "Passed" else (3 if st == "Failed" else 0),
                    created_at=vr_created,
                    completed_at=completed_at,
                    reviewed_by=admin.id if completed_at else None,
                )
            )
        await db.flush()

        # --- Activity log (dashboard Recent Activity) ---
        activity_specs = [
            (admin, "Uploaded Cargill Q1 2026 cost model for validation", "upload", "cost_model"),
            (analyst, "Approved Ingredion Specialty Model after review", "approve", "cost_model"),
            (analyst, "Rejected Kerry Flavor Pricing — variance threshold exceeded", "reject", "cost_model"),
            (admin, "Completed validation run for Barry Callebaut Cocoa Model", "validate", "validation_report"),
            (analyst, "Added comment on ADM April Pricing line items", "comment", "cost_model"),
            (admin, "Created vendor profile for Olam International", "create", "vendor"),
            (analyst, "Uploaded Tate & Lyle Sweetener Q3 supporting documents", "upload", "cost_model"),
            (admin, "Validated Givaudan Vanilla Q4 model — minor variances", "validate", "validation_report"),
        ]
        for idx, (u, action, atype, etype) in enumerate(activity_specs):
            ts = now - timedelta(hours=2 + idx * 3)
            db.add(
                ActivityLog(
                    user_id=u.id,
                    user_name=u.name,
                    user_avatar=u.avatar,
                    action=action,
                    entity_type=etype,
                    activity_type=atype,
                    created_at=ts,
                )
            )
        await db.flush()

        # --- Pending actions (dashboard task list) ---
        pending_specs = [
            ("Review ADM April Pricing discrepancies", "review", "high", date.today() + timedelta(days=2), analyst, 65),
            ("Approve Ingredion Specialty follow-up model", "approve", "medium", date.today() + timedelta(days=4), admin, 90),
            ("Upload Q2 cost models for Cargill", "upload", "high", date.today() + timedelta(days=1), analyst, 30),
            ("Validate Barry Callebaut seasonal adjustment", "validate", "medium", date.today() + timedelta(days=5), admin, 50),
            ("Review Kerry contract renewal terms", "review", "low", date.today() + timedelta(days=14), analyst, 10),
        ]
        for title, typ, prio, due, assignee, prog in pending_specs:
            db.add(
                PendingAction(
                    title=title,
                    type=typ,
                    priority=prio,
                    due_date=due,
                    assignee_id=assignee.id,
                    assignee_name=assignee.name,
                    progress=prog,
                    status="pending",
                )
            )
        await db.flush()

        # --- Sample notifications (header / bell) ---
        for ntype, title, msg, path in [
            ("info", "Validation queued", "ADM April Pricing is ready for validation.", "/validation"),
            ("warning", "Contract processing", "Barry Callebaut Cocoa contract is in AI processing.", "/contracts"),
            ("success", "Model approved", "Ingredion Specialty Model was approved.", "/cost-models"),
        ]:
            db.add(
                Notification(
                    user_id=admin.id,
                    type=ntype,
                    title=title,
                    message=msg,
                    path=path,
                    is_read=False,
                )
            )
        await db.flush()

        await ensure_ingredient_demo_data(db)
        await db.commit()
        print("Seed data inserted successfully!")
        print("  - 2 Users (admin@costmodel.io / admin123, analyst@costmodel.io / analyst123)")
        print(f"  - {len(vendors)} Vendors")
        print(f"  - {len(products)} Products (5 VENDOR_MAPPED + 1 INDEPENDENT)")
        print(f"  - {len(ingredients)} Ingredients (SOR-008 Limited, GEL-011 Unavailable for status filters)")
        print("  - Ingredient vendor sources (Cargill vanilla row linked to contract), BOMs, demo UI rows")
        print(f"  - {len(contract_data)} Contracts")
        print(f"  - {len(cm_data) + len(cm_data_extra)} Cost Models + validation reports")
        print("  - Activity logs, pending actions, notifications (dashboard widgets)")


if __name__ == "__main__":
    asyncio.run(seed())
