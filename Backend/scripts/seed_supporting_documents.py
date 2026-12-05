"""
Load the "Supporting Documents" pack (4 vendor contracts + 4 P4-2025 cost model workbooks) into the database.

Runs the same pipeline the app uses after Azure extraction, without Azure:
  vendors -> contracts (Exhibit A terms + price lines) -> approve contract -> products/BOM
  -> cost model Excel extract -> contract validation -> approve clean models.

Exhibit A rows are transcribed from the PDFs (Star and Hayden prices that the text leaves open come from the
"Cost Model" table embedded in the exhibit, P1 2025). Per-gram contract prices stay in $/g so they compare
1:1 with the workbooks' "Unit Cost ($/g)" column.

Usage (from Backend/):
  python scripts/seed_supporting_documents.py "C:/Users/<you>/Downloads/Fw_ Supporting Documents" [--reset]
"""

import argparse
import asyncio
import sys
from datetime import date, datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import delete, func, select

from app.api.routes.contracts_azure import approve_all_contract_terms
from app.api.routes.cost_model_validation import validate_cost_model
from app.api.routes.cost_models import approve_cost_model
from app.api.routes.products import add_bom_item, create_product
from app.database import AsyncSessionLocal
from app.domain.cost_model_status import CM_EXTRACTED, CM_UPLOADED
from app.models.activity import ActivityLog
from app.models.contract import Contract, ContractExtractedIngredient, ContractTerm, normalize_contract_extracted_line_category
from app.models.cost_model import CostModel, IngredientLineItem, ManufacturingLineItem
from app.models.ingredient import Ingredient, IngredientVendorSource
from app.models.product import Product
from app.models.user import User
from app.models.vendor import Vendor
from app.schemas.contract_llm_output import contract_extracted_ingredient_rules_blob
from app.schemas.cost_model import ValidationRunRequest
from app.schemas.product import BOMItemCreate, ProductCreate
from app.services.business_rules import business_rules
from app.services.contract_extracted_actions import DEFAULT_AUTO_CREATE_CATEGORY_FROM_EXTRACTION
from app.services.contract_extracted_ingredient_sync import process_contract_extracted_ingredients_after_extraction
from app.services.contract_extraction_azure import azure_contract_extraction_service
from app.services.cost_model_extraction import extract_and_upsert_cost_model_lines
from app.services.vendor_bom_spend import refresh_vendor_bom_spend
from app.services.vendor_stats import refresh_vendor_contract_metrics

SEED_USER_EMAIL = "demo@costmodel.dev"
COST_MODEL_PERIOD = "Apr-2025"  # workbooks say "Pricing Effective: P4 2025"; Exception Output start date 2025-04-01

MATERIALS = "Materials & ingredients"
PACKAGING = "Packaging & logistics"
MFG = "Manufacturing & conversion costs"

FIXED = "Fixed for Term"


def line(name, category, price, unit, period, pct, notes=None, confidence=95):
    """One Exhibit A price line. pct = allowable % change (0 fixed, 100 = no % cap, only cadence applies)."""
    return {
        "ingredient_name": name,
        "line_category": category,
        "base_price": price,
        "unit": unit,
        "allowable_period": period,
        "allowable_percentage": pct,
        "notes": notes,
        "confidence": confidence,
    }


COMMON_TERMS = [
    ("Pricing per Exhibit A", "Pricing",
     "Prices for the Products are as stated in Exhibit A and may be adjusted only by mutual written agreement of the Parties.",
     "Page 3, Section 8"),
    ("Invoicing and payment", "Payment",
     "Manufacturer invoices the Client for each shipment; Client pays within [number] days of invoice date "
     "(left blank in the contract). Late payments may incur interest of [percentage]% per month or the legal maximum.",
     "Page 3, Section 8"),
    ("Delivery and risk of loss", "Delivery",
     "Products are delivered to the locations and dates in each Order. Risk of loss and title pass to the Client on "
     "delivery unless Exhibit A states otherwise. Shipping costs and arrangements are set in Exhibit A.",
     "Pages 2-3, Section 7"),
    ("Quality assurance and inspection", "Quality",
     "Manufacturer maintains a written QA program (quality checks, lab testing, records). Client may inspect on "
     "reasonable notice and may reject non-conforming Products or require remedy at Manufacturer's expense.",
     "Page 2, Section 5"),
    ("Limitation of liability", "Penalty",
     "No indirect, incidental, consequential or punitive damages. Total liability capped at amounts paid by the "
     "Client in the 12 months before the claim.",
     "Page 4, Section 12"),
]


def term_clause(years: int, start: date) -> tuple:
    return (
        "Term and termination", "Penalty",
        f"Initial term of {years} years starting {start:%B %d, %Y}. Either Party may terminate on 30 days' written "
        "notice; immediate termination if a material breach is not cured within 10 days of notice.",
        "Page 4, Section 13",
    )


VENDORS = [
    {
        "code": "4000005",
        "name": "STAR CORP OF AMERICA",
        "address": "Plant 1001 - Conklin, NY",
        "pdf": "STAR CORP OF AMERICA Contract 2025 (Beef Patty).pdf",
        "xlsx": "Cost Model - Beef Patty.xlsx",
        "product": {"sku": "548350", "name": "Beef Patty", "category": "Meat"},
        "contract": {
            "title": "STAR CORP OF AMERICA - Food Manufacturing Agreement 2025 (Beef Patty)",
            "signed": date(2023, 1, 1),
            "start": date(2025, 1, 1),
            "end": date(2026, 12, 31),
            "years": 2,
        },
        "extra_terms": [
            ("Freight increase cap", "Delivery",
             "Freight can not be increased more than 10% during the life of this contract.", "Page 4, Section 15"),
            ("Shrink", "Pricing", "Shrink 2% (Exhibit A cost model, P1 2025).", "Page 6, Exhibit A"),
        ],
        "lines": [
            line("Ground Beef", MATERIALS, 0.00714, "g", "Monthly", 100,
                 "20% Beef 50s / 80% Beef 90s based on trailing 30 days of USDA market prices. "
                 "Baseline $35.70 per 5,000 g from the Exhibit A cost model (P1 2025).", 90),
            line("Salt", MATERIALS, 0.01, "g", FIXED, 0, "$0.01 per gram"),
            line("Pepper", MATERIALS, 0.02, "g", FIXED, 0, "$0.02 per gram"),
            line("Other Spices", MATERIALS, 0.02, "g", FIXED, 0, "$0.02 per gram"),
            line("Packaging", PACKAGING, 0.01, "g", "Quarterly", 100,
                 "Based on RISI Pulp & Paper Week quoted linerboard (42 lb), unbleached kraft. "
                 "Baseline $0.50 per 50 g from the Exhibit A cost model (P1 2025).", 90),
            line("Mfr Labor per Case", MFG, 2.00, "case", "Annually", 100, "$2.00, adjusted based on CPI, annually Jan 1"),
            line("Mfr Overhead per Case", MFG, 3.00, "case", "Annually", 100, "$3.00, annually Jan 1 upon mutual agreement"),
            line("Mfr Profit per Case", MFG, 3.30, "case", FIXED, 0, "$3.30"),
        ],
    },
    {
        "code": "4000022",
        "name": "FRANCIS BAKERIES",
        "address": "Plant 1002 - Conklin, NY",
        "pdf": "FRANCIS BAKERIES Contract 2025 (Pumpkin Spice Swirl).pdf",
        "xlsx": "Cost Model- Pumpkin Spice Swirl.xlsx",
        "product": {"sku": "750041", "name": "Pumpkin Spice Swirl", "category": "Dairy"},
        "contract": {
            "title": "FRANCIS BAKERIES - Food Manufacturing Agreement 2025 (Pumpkin Spice Swirl)",
            "signed": date(2024, 1, 1),
            "start": date(2024, 1, 1),
            "end": date(2026, 12, 31),
            "years": 3,
        },
        "extra_terms": [
            ("Shrink", "Pricing", "Shrink 2%, fixed for term.", "Page 5, Exhibit A"),
        ],
        "lines": [
            line("Milk", MATERIALS, None, "g", "Monthly", 100, "Based on commodity pricing", 90),
            line("Water", MATERIALS, 0.01, "g", FIXED, 0, "$0.01 per gram"),
            line("Flavor", MATERIALS, 0.02, "g", FIXED, 0, "$0.02 per gram"),
            line("Salt", MATERIALS, 0.02, "g", FIXED, 0, "$0.02 per gram"),
            line("Packaging", PACKAGING, 0.0676, "g", FIXED, 0, "$3.38 per case (50 g at $0.0676/g)"),
            line("Mfr Labor per Case", MFG, 1.00, "case", "Annually", 100, "$1, adjusted based on CPI, annually Jan 1"),
            line("Mfr Overhead per Case", MFG, 2.50, "case", "Annually", 100, "$2.5, annually Jan 1 upon mutual agreement"),
            line("Mfr Profit per Case", MFG, 3.50, "case", FIXED, 0, "$3.50"),
        ],
    },
    {
        "code": "4000033",
        "name": "HAYDEN FOODS INC",
        "address": "Plant 1001 - Conklin, NY",
        "pdf": "Hayden Foods Inc Exhibit (Donut Mix).pdf",
        "xlsx": "Cost Model - Pineapple Donut Mix 25#.xlsx",
        "product": {"sku": "548196", "name": "Pineapple Donut Mix 25#", "category": "Bakery Mix"},
        "contract": {
            "title": "HAYDEN FOODS INC - Food Manufacturing Agreement 2025 (Donut Mix)",
            "signed": date(2025, 1, 1),
            "start": date(2025, 1, 1),
            "end": date(2026, 12, 31),
            "years": 2,
        },
        "extra_terms": [
            ("Flour pricing", "Pricing",
             "Flour is priced and adjusted quarterly in accordance with NDCP directed commodity contracting.", "Page 5, Exhibit A"),
            ("Commodity ingredient pricing", "Pricing",
             "Other commodity-based ingredient pricing may be adjusted semi-annually for the exhibit term.", "Page 5, Exhibit A"),
            ("Minor ingredient pricing", "Pricing", "Minor ingredient pricing may be adjusted quarterly.", "Page 5, Exhibit A"),
            ("Shrink", "Pricing",
             "Fixed shrink percentage (3%) is locked for the exhibit unless NDCP requests or requires formulation or "
             "processing changes.", "Page 5, Exhibit A"),
            ("Manufacturing costs", "Pricing", "Manufacturing costs are fixed for the duration of the Exhibit term.", "Page 5, Exhibit A"),
            ("Packaging costs", "Pricing", "Packaging costs can be adjusted semi-annually with NDCP review and approval.", "Page 5, Exhibit A"),
            ("Adjustment approval notice", "Pricing",
             "Any quarterly pricing or freight adjustment must be approved by NDCP 45 days before implementation.", "Page 5, Exhibit A"),
            ("Freight adjustments", "Delivery", "Freight costs can be adjusted quarterly with NDCP review and approval.", "Page 5, Exhibit A"),
        ],
        # Prices from the Exhibit A cost model image (P1 2025); cadence from the Exhibit A pricing bullets.
        "lines": [
            line("All Purpose Flour", MATERIALS, 0.196, "g", "Quarterly", 100, "Flour: NDCP directed, quarterly. $4.90 per 25 g (P1 2025).", 90),
            line("Cake Flour", MATERIALS, 0.28, "g", "Quarterly", 100, "Flour: NDCP directed, quarterly", 90),
            line("Bread Flour", MATERIALS, 0.45, "g", "Quarterly", 100, "Flour: NDCP directed, quarterly", 90),
            line("Soybean Oil", MATERIALS, 0.50, "g", "Semi-Annually", 100, "Commodity-based ingredient, semi-annual", 80),
            line("Egg", MATERIALS, 5.00, "g", "Semi-Annually", 100, "Commodity-based ingredient, semi-annual", 80),
            line("Sugar", MATERIALS, 0.35, "g", "Semi-Annually", 100, "Commodity-based ingredient, semi-annual", 80),
            line("Pineapple Chunks", MATERIALS, 1.50, "g", "Semi-Annually", 100, "Commodity-based ingredient, semi-annual", 80),
            line("Coconut Oil", MATERIALS, 0.75, "g", "Semi-Annually", 100, "Commodity-based ingredient, semi-annual", 80),
            line("Salt", MATERIALS, 0.05, "g", "Quarterly", 100, "Minor ingredient, quarterly", 80),
            line("Pineapple Flavoring", MATERIALS, 0.65, "g", "Quarterly", 100, "Minor ingredient, quarterly", 80),
            line("Maltodextrin", MATERIALS, 0.40, "g", "Quarterly", 100, "Minor ingredient, quarterly", 80),
            line("Packaging", PACKAGING, 0.01, "g", "Semi-Annually", 100, "Semi-annual with NDCP review and approval", 90),
            line("Mfr Labor per Case", MFG, 2.50, "case", FIXED, 0, "Manufacturing costs fixed for the Exhibit term"),
            line("Mfr Overhead per Case", MFG, 3.35, "case", FIXED, 0, "Manufacturing costs fixed for the Exhibit term"),
            line("Mfr Profit per Case", MFG, 3.00, "case", FIXED, 0, "Manufacturing costs fixed for the Exhibit term"),
        ],
    },
    {
        # Exception Output lists Vendor ID 508999 / Product ID 895012 here, but the workbook tab is
        # "508999 - Bagel Formula" (tab number = product ID for the other three), so 508999 is used as the SKU.
        "code": "508999",
        "name": "HOLEY BREAD CO",
        "address": "Plant 1001 - Conklin, NY",
        "pdf": "Holey Bread Company Contract 2025 (Bagel).pdf",
        "xlsx": "Cost Model- Bagel - Vendor .xlsx",
        "product": {"sku": "508999", "name": "Bagel", "category": "Bakery"},
        "contract": {
            "title": "HOLEY BREAD CO - Food Manufacturing Agreement 2025 (Bagel)",
            "signed": date(2024, 8, 1),
            "start": date(2025, 1, 1),
            "end": date(2027, 12, 31),
            "years": 3,
        },
        "extra_terms": [
            ("Maximum component change", "Pricing", "No component should change more than 5% from prior period.", "Page 3, Section 8"),
            ("Shrink", "Pricing", "Shrink 5%, fixed for term.", "Page 5, Exhibit A"),
        ],
        "lines": [
            line("Flour", MATERIALS, None, "g", "Quarterly", 5, "NDCP directed"),
            line("Sugar", MATERIALS, None, "g", "Quarterly", 5, "NDCP directed"),
            line("Raisins", MATERIALS, None, "g", "Quarterly", 5, "NDCP directed"),
            line("Salt", MATERIALS, 0.02, "g", FIXED, 0, "$0.02 per gram"),
            *[
                line(n, MATERIALS, None, "g", FIXED, 0, "Exhibit A: Minor Ingredients - Various, Fixed for Term", 85)
                for n in ("Water", "Molasses", "Yeast", "Cornmeal", "Mineral Oil", "Soy Oil")
            ],
            line("Packaging", PACKAGING, 0.09, "g", "Semi-Annually", 5, "$4.5 per case (50 g at $0.09/g)"),
            line("Mfr Labor per Case", MFG, 1.00, "case", "Annually", 5, "$1, adjusted based on CPI, annually Jan 1"),
            line("Mfr Overhead per Case", MFG, 2.50, "case", "Annually", 5, "$2.5, annually Jan 1 upon mutual agreement"),
            line("Mfr Profit per Case", MFG, 3.50, "case", FIXED, 0, "$3.50"),
        ],
    },
]


def log_activity(db, user: User | None, action: str, entity_type: str, entity_id, activity_type: str, meta: dict) -> None:
    db.add(
        ActivityLog(
            user_id=user.id if user else None,
            user_name=user.name if user else None,
            user_avatar=(user.name[:2].upper() if user else "??"),
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            activity_type=activity_type,
            metadata_=meta,
        )
    )


async def reset(db) -> None:
    codes = [v["code"] for v in VENDORS]
    skus = [v["product"]["sku"] for v in VENDORS]
    vendor_ids = list((await db.execute(select(Vendor.id).where(Vendor.code.in_(codes)))).scalars().all())
    await db.execute(delete(Product).where(Product.sku.in_(skus)))
    # contracts, extracted lines, cost models (+ lines, validation reports) and vendor sources cascade from vendors
    await db.execute(delete(CostModel).where(CostModel.vendor_id.in_(vendor_ids)))
    await db.execute(delete(Vendor).where(Vendor.id.in_(vendor_ids)))
    # auto-created master ingredients that no longer have any vendor source
    await db.execute(
        delete(Ingredient).where(
            Ingredient.category == DEFAULT_AUTO_CREATE_CATEGORY_FROM_EXTRACTION,
            ~select(IngredientVendorSource.id).where(IngredientVendorSource.ingredient_id == Ingredient.id).exists(),
        )
    )
    await db.commit()
    print(f"reset: removed {len(vendor_ids)} vendors and their contracts / cost models")


async def seed_contract(db, spec: dict, vendor: Vendor, folder: Path, user: User | None) -> Contract:
    c = spec["contract"]
    contract = Contract(
        title=c["title"],
        vendor_id=vendor.id,
        vendor_name=vendor.name,
        type="Master Agreement",
        status="Pending Review",
        start_date=c["start"],
        end_date=c["end"],
        uploaded_by=user.id if user else None,
        uploaded_by_name=user.name if user else None,
        contract_metadata={
            "client": "NDCP",
            "agreement_date": c["signed"].isoformat(),
            "effective_date": c["start"].isoformat(),
            "initial_term_years": c["years"],
            "termination_notice_days": 30,
            "lead_time_days": 0,
            "source": "Supporting Documents (manual transcription of Exhibit A)",
        },
    )
    db.add(contract)
    await db.flush()

    pdf_path = folder / spec["pdf"]
    await azure_contract_extraction_service._persist_contract_file(
        db, contract.id, contract, pdf_path.read_bytes(), pdf_path.name, user.id if user else None
    )

    terms = COMMON_TERMS + [term_clause(c["years"], c["start"])] + spec["extra_terms"]
    for clause, category, value, page in terms:
        db.add(
            ContractTerm(
                contract_id=contract.id,
                clause=clause,
                category=category,
                extracted_value=value,
                confidence=95,
                page_ref=page,
                status="Needs Review",
            )
        )
    contract.extracted_terms = len(terms)

    for row in spec["lines"]:
        db.add(
            ContractExtractedIngredient(
                contract_id=contract.id,
                contract_title=contract.title,
                vendor_name=vendor.name,
                extracted_name=row["ingredient_name"],
                line_category=normalize_contract_extracted_line_category(row["line_category"]),
                extracted_price=row["base_price"],
                extracted_unit=row["unit"],
                minimum_order_quantity=0,
                minimum_order_quantity_unit="0",
                confidence=row["confidence"],
                status="Pending Review",
                review_notes=row["notes"],
                rules=contract_extracted_ingredient_rules_blob(row),
            )
        )
    await db.flush()
    await process_contract_extracted_ingredients_after_extraction(db, contract.id)

    # Same as clicking "Approve all terms" in the review screen -> contract becomes Active
    await approve_all_contract_terms(contract_id=contract.id, db=db, current_user=user)
    log_activity(db, user, f"Imported contract with {len(terms)} terms and {len(spec['lines'])} Exhibit A price lines",
                 "contract", contract.id, "upload", {"filename": pdf_path.name})
    await db.commit()
    await refresh_vendor_contract_metrics(db, vendor.id)
    await db.commit()
    return contract


async def seed_cost_model(db, spec: dict, vendor: Vendor, contract: Contract, product: Product, folder: Path, user: User | None):
    xlsx_path = folder / spec["xlsx"]
    cm = CostModel(
        name=f"{product.name} - {vendor.name}",
        vendor_id=vendor.id,
        vendor_name=vendor.name,
        product_id=product.id,
        product_name=product.name,
        contract_id=contract.id,
        contract_ref=contract.title,
        version="v1.0",
        status=CM_UPLOADED,
        period=COST_MODEL_PERIOD,
        region="Conklin, NY",
        uploaded_by=user.id if user else None,
        uploaded_by_name=user.name if user else None,
    )
    db.add(cm)
    await db.flush()
    await extract_and_upsert_cost_model_lines(db, cm.id, xlsx_path.read_bytes(), xlsx_path.name)
    cm.status = CM_EXTRACTED
    await business_rules.auto_update_contract_product_count(db, contract.id)
    log_activity(db, user, f"Uploaded cost model {xlsx_path.name} ({COST_MODEL_PERIOD})", "cost_model", cm.id, "upload",
                 {"filename": xlsx_path.name})
    await db.commit()

    # BOM for the product from the workbook's ingredient rows (only rows that exist in the master catalog)
    ili = (await db.execute(select(IngredientLineItem).where(IngredientLineItem.cost_model_id == cm.id))).scalars().all()
    for li in ili:
        ing = (
            await db.execute(select(Ingredient).where(func.lower(func.trim(Ingredient.name)) == li.ingredient_name.strip().lower()))
        ).scalars().first()
        if ing is None or not li.quantity:
            continue
        await add_bom_item(
            product_id=product.id,
            body=BOMItemCreate(ingredient_id=ing.id, vendor_id=vendor.id, quantity=float(li.quantity), unit="g",
                               contract_ref=contract.title[:100]),
            db=db,
        )

    result = await validate_cost_model(cost_model_id=cm.id, payload=ValidationRunRequest(mode="contract"), db=db, current_user=user)
    log_activity(db, user, f"Validated {cm.name} against contract", "cost_model", cm.id, "validate", {})
    await db.commit()

    ili = (await db.execute(select(IngredientLineItem).where(IngredientLineItem.cost_model_id == cm.id))).scalars().all()
    mli = (await db.execute(select(ManufacturingLineItem).where(ManufacturingLineItem.cost_model_id == cm.id))).scalars().all()
    issues = [(x.ingredient_name, x.validation_status) for x in ili if x.validation_status != "PASSED"]
    issues += [(x.item, x.validation_status) for x in mli if x.validation_status not in ("PASSED", None)]
    if not issues:
        await approve_cost_model(model_id=cm.id, db=db, current_user=user)
        log_activity(db, user, f"Approved {cm.name}", "cost_model", cm.id, "approve", {})
        await db.commit()
    await db.refresh(cm)
    return cm, issues, result


async def main(folder: Path, do_reset: bool) -> None:
    missing = [f for v in VENDORS for f in (v["pdf"], v["xlsx"]) if not (folder / f).is_file()]
    if missing:
        raise SystemExit(f"Missing files in {folder}: {missing}")

    async with AsyncSessionLocal() as db:
        if do_reset:
            await reset(db)
        existing = (await db.execute(select(Vendor.code).where(Vendor.code.in_([v["code"] for v in VENDORS])))).scalars().all()
        if existing:
            raise SystemExit(f"Vendors {existing} already exist. Re-run with --reset to replace them.")

        user = (await db.execute(select(User).where(User.email == SEED_USER_EMAIL))).scalar_one_or_none()

        for spec in VENDORS:
            vendor = Vendor(code=spec["code"], name=spec["name"], category="Food Manufacturing", status="Active",
                            address=spec["address"], country="USA", created_by=user.id if user else None)
            db.add(vendor)
            await db.commit()

            contract = await seed_contract(db, spec, vendor, folder, user)

            p = spec["product"]
            product_resp = await create_product(
                body=ProductCreate(sku=p["sku"], name=p["name"], category=p["category"], mapping_type="VENDOR_MAPPED",
                                   primary_vendor_id=vendor.id),
                db=db,
            )
            product = (await db.execute(select(Product).where(Product.id == product_resp.id))).scalar_one()

            cm, issues, result = await seed_cost_model(db, spec, vendor, contract, product, folder, user)
            await refresh_vendor_bom_spend(db, vendor.id)
            await db.commit()

            print(f"\n{vendor.name} | contract {contract.status} | cost model {cm.name} -> {cm.status}")
            if issues:
                for name, st in issues:
                    print(f"   {st:9} {name}")
            else:
                print("   all lines PASSED, cost model approved")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("folder", type=Path, help="Folder containing the supporting documents")
    parser.add_argument("--reset", action="store_true", help="Delete previously seeded vendors/products first")
    args = parser.parse_args()
    asyncio.run(main(args.folder, args.reset))
