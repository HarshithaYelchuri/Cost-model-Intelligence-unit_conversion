from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from typing import List

from app.database import get_db
from app.models.vendor import Vendor, VendorRiskAssessment
from app.models.validation import ValidationReport
from app.schemas.analytics import (
    AnalyticsResponse, ComplianceTrendItem, VendorPerformanceItem,
    VarianceHeatmapItem, MarketPriceItem, SpendByCategoryItem,
)
from app.api.deps import get_current_user
from app.models.user import User

router = APIRouter(prefix="/analytics", tags=["Analytics"])


@router.get("", response_model=AnalyticsResponse)
async def get_analytics(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Get full analytics dashboard data."""

    # --- Vendor Performance ---
    vendors_result = await db.execute(select(Vendor).where(Vendor.status == "Active").order_by(Vendor.name))
    vendor_performance = []
    for v in vendors_result.scalars().all():
        vendor_performance.append(VendorPerformanceItem(
            vendor=v.name,
            score=max(100 - v.risk_score, 50),
            on_time=round(95 - (v.risk_score * 0.3), 1),
            variance=round(v.risk_score * 0.15, 1),
        ))

    # --- Spend by Category (sum of period values in vendors.total_spend JSON) ---
    vendors_all = (await db.execute(select(Vendor).where(Vendor.status == "Active"))).scalars().all()
    cat_spend: dict[str, float] = {}
    for v in vendors_all:
        ts = v.total_spend if isinstance(v.total_spend, dict) else {}
        s = sum(float(x) for x in ts.values() if x is not None)
        cat = v.category or ""
        cat_spend[cat] = cat_spend.get(cat, 0.0) + s
    spend_by_category = [
        SpendByCategoryItem(category=cat, spend=round(sp, 2))
        for cat, sp in sorted(cat_spend.items(), key=lambda x: x[1], reverse=True)
    ]

    return AnalyticsResponse(
        compliance_trend=[],
        vendor_performance=vendor_performance,
        variance_heatmap=[],
        market_prices=[],
        spend_by_category=spend_by_category,
    )


@router.get("/compliance-trend", response_model=List[ComplianceTrendItem])
async def get_compliance_trend(db: AsyncSession = Depends(get_db)):
    """Get compliance trend data over time."""
    return []


@router.get("/vendor-performance", response_model=List[VendorPerformanceItem])
async def get_vendor_performance(db: AsyncSession = Depends(get_db)):
    """Get vendor performance scores."""
    vendors_result = await db.execute(select(Vendor).where(Vendor.status == "Active").order_by(Vendor.name))
    return [
        VendorPerformanceItem(
            vendor=v.name,
            score=max(100 - v.risk_score, 50),
            on_time=round(95 - (v.risk_score * 0.3), 1),
            variance=round(v.risk_score * 0.15, 1),
        )
        for v in vendors_result.scalars().all()
    ]


@router.get("/variance-heatmap", response_model=List[VarianceHeatmapItem])
async def get_variance_heatmap(db: AsyncSession = Depends(get_db)):
    """Get cost variance heatmap data by vendor and category."""
    return []


@router.get("/market-prices", response_model=List[MarketPriceItem])
async def get_market_prices(db: AsyncSession = Depends(get_db)):
    """Get market price trends for key ingredients."""
    return []


@router.get("/spend-by-category", response_model=List[SpendByCategoryItem])
async def get_spend_by_category(db: AsyncSession = Depends(get_db)):
    """Get total spend broken down by vendor category."""
    vendors_all = (await db.execute(select(Vendor).where(Vendor.status == "Active"))).scalars().all()
    cat_spend: dict[str, float] = {}
    for v in vendors_all:
        ts = v.total_spend if isinstance(v.total_spend, dict) else {}
        s = sum(float(x) for x in ts.values() if x is not None)
        cat = v.category or ""
        cat_spend[cat] = cat_spend.get(cat, 0.0) + s
    return [
        SpendByCategoryItem(category=cat, spend=round(sp, 2))
        for cat, sp in sorted(cat_spend.items(), key=lambda x: x[1], reverse=True)
    ]
