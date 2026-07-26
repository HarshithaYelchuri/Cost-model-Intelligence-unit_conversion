from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select

from app.database import get_db
from app.models.vendor import Vendor
from app.models.product import Product
from app.models.ingredient import Ingredient
from app.models.contract import Contract
from app.models.cost_model import CostModel
from app.models.validation import ValidationReport
from app.schemas.system import FederatedSearchResponse, SearchResultItem

router = APIRouter(prefix="/search", tags=["Search"])


@router.get("", response_model=FederatedSearchResponse)
async def federated_search(
    q: str = Query(..., min_length=1, description="Search query"),
    db: AsyncSession = Depends(get_db),
):
    """Search across all entities: vendors, products, ingredients, contracts, cost models, validations."""
    results: list[SearchResultItem] = []
    pattern = f"%{q}%"

    # Vendors
    vendor_result = await db.execute(
        select(Vendor).where(Vendor.name.ilike(pattern) | Vendor.code.ilike(pattern)).limit(5)
    )
    for v in vendor_result.scalars().all():
        results.append(SearchResultItem(
            type="vendor", id=v.id, name=v.name,
            subtitle=f"{v.code} · {v.category}", status=v.status,
            path=f"/vendors/{v.id}",
        ))

    # Products
    product_result = await db.execute(
        select(Product).where(Product.name.ilike(pattern) | Product.sku.ilike(pattern)).limit(5)
    )
    for p in product_result.scalars().all():
        results.append(SearchResultItem(
            type="product", id=p.id, name=p.name,
            subtitle=f"{p.sku} · {p.category}", status=p.status,
            path=f"/products/{p.id}",
        ))

    # Ingredients
    ingredient_result = await db.execute(
        select(Ingredient).where(Ingredient.name.ilike(pattern) | Ingredient.code.ilike(pattern)).limit(5)
    )
    for i in ingredient_result.scalars().all():
        results.append(SearchResultItem(
            type="ingredient", id=i.id, name=i.name,
            subtitle=f"{i.code} · {i.category}", status=i.status,
            path=f"/ingredients/{i.id}",
        ))

    # Contracts
    contract_result = await db.execute(
        select(Contract).where(Contract.title.ilike(pattern) | Contract.vendor_name.ilike(pattern)).limit(5)
    )
    for c in contract_result.scalars().all():
        results.append(SearchResultItem(
            type="contract", id=c.id, name=c.title,
            subtitle=f"{c.vendor_name} · {c.type}", status=c.status,
            path=f"/contracts/{c.id}",
        ))

    # Cost Models
    cm_result = await db.execute(
        select(CostModel).where(CostModel.name.ilike(pattern) | CostModel.vendor_name.ilike(pattern)).limit(5)
    )
    for cm in cm_result.scalars().all():
        results.append(SearchResultItem(
            type="cost_model", id=cm.id, name=cm.name,
            subtitle=f"{cm.vendor_name} · {cm.period or cm.target_period or ''}", status=cm.status,
            path=f"/cost-models/{cm.id}",
        ))

    # Validation Reports
    vr_result = await db.execute(
        select(ValidationReport).where(
            ValidationReport.cost_model_name.ilike(pattern) | ValidationReport.vendor_name.ilike(pattern)
        ).limit(5)
    )
    for vr in vr_result.scalars().all():
        results.append(SearchResultItem(
            type="validation", id=vr.id, name=vr.cost_model_name or "Validation Report",
            subtitle=f"{vr.vendor_name} · Score: {vr.overall_score}%", status=vr.status,
            path=f"/validation/{vr.id}",
        ))

    return FederatedSearchResponse(query=q, results=results, total=len(results))
