from pydantic import BaseModel
from typing import Optional, List


class ComplianceTrendItem(BaseModel):
    month: str
    compliance: float
    target: float


class VendorPerformanceItem(BaseModel):
    vendor: str
    score: float
    on_time: float
    variance: float


class VarianceHeatmapItem(BaseModel):
    vendor: str
    ingredients: float
    manufacturing: float
    freight: float
    packaging: float
    overhead: float


class MarketPriceItem(BaseModel):
    month: str
    vanilla: Optional[float] = None
    cocoa: Optional[float] = None
    sugar: Optional[float] = None
    citric_acid: Optional[float] = None
    palm_oil: Optional[float] = None


class SpendByCategoryItem(BaseModel):
    category: str
    spend: float


class AnalyticsResponse(BaseModel):
    compliance_trend: List[ComplianceTrendItem] = []
    vendor_performance: List[VendorPerformanceItem] = []
    variance_heatmap: List[VarianceHeatmapItem] = []
    market_prices: List[MarketPriceItem] = []
    spend_by_category: List[SpendByCategoryItem] = []
