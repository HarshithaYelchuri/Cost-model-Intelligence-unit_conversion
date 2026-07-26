from pydantic import BaseModel, Field, model_validator, field_validator
from typing import Optional, List, Literal, Any
from uuid import UUID
from datetime import datetime


# --- Product ingredient line (create payload) ---
class ProductIngredientLine(BaseModel):
    ingredient_id: UUID
    vendor_id: Optional[UUID] = None
    quantity: float
    unit: str


# --- Product ---
class ProductCreate(BaseModel):
    sku: str
    name: str
    category: str
    mapping_type: Literal["INDEPENDENT", "VENDOR_MAPPED"] = "INDEPENDENT"
    primary_vendor_id: Optional[UUID] = None
    status: str = "Active"
    unit_cost: Optional[float] = None
    target_cost: Optional[float] = None
    margin: Optional[float] = None
    ingredients: List[ProductIngredientLine] = Field(default_factory=list)

    @model_validator(mode="after")
    def require_vendor_when_mapped(self):
        if self.mapping_type == "VENDOR_MAPPED":
            for i, line in enumerate(self.ingredients):
                if line.vendor_id is None:
                    raise ValueError(
                        f"ingredients[{i}].vendor_id is required when mapping_type is VENDOR_MAPPED"
                    )
        return self


class ProductUpdate(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None
    mapping_type: Optional[Literal["INDEPENDENT", "VENDOR_MAPPED"]] = None
    primary_vendor_id: Optional[UUID] = None
    status: Optional[str] = None
    unit_cost: Optional[float] = None
    target_cost: Optional[float] = None
    margin: Optional[float] = None


class ProductResponse(BaseModel):
    id: UUID
    sku: str
    name: str
    category: str
    mapping_type: str = "INDEPENDENT"
    primary_vendor_id: Optional[UUID] = None
    primary_vendor_name: Optional[str] = None
    status: str
    unit_cost: Optional[float] = None
    target_cost: Optional[float] = None
    margin: Optional[float] = None
    ingredient_count: int
    last_updated: datetime
    created_at: datetime
    created_by: Optional[UUID] = None

    model_config = {"from_attributes": True}

    @field_validator("unit_cost", mode="before")
    @classmethod
    def _unit_cost_from_json(cls, v: Any) -> Any:
        if v is None:
            return None
        if isinstance(v, dict):
            # Prefer latest month-year key if parseable; otherwise take max numeric value.
            month_map = {
                "jan": 1,
                "feb": 2,
                "mar": 3,
                "apr": 4,
                "may": 5,
                "jun": 6,
                "jul": 7,
                "aug": 8,
                "sep": 9,
                "oct": 10,
                "nov": 11,
                "dec": 12,
            }
            latest_key_date: tuple[int, int] | None = None
            latest_val: float | None = None
            fallback_vals: list[float] = []
            for k, val in v.items():
                try:
                    fv = float(val)
                except (TypeError, ValueError):
                    continue
                s = str(k or "").strip()
                dt: tuple[int, int] | None = None
                if len(s) == 7 and s[4] == "-" and s[:4].isdigit() and s[5:].isdigit():
                    # YYYY-MM
                    dt = (int(s[:4]), int(s[5:]))
                else:
                    # Apr-2026 / April 2026
                    parts = s.replace("-", " ").split()
                    if len(parts) == 2 and parts[1].isdigit():
                        mon_prefix = parts[0].strip().lower()[:3]
                        mon_num = month_map.get(mon_prefix)
                        if mon_num:
                            dt = (int(parts[1]), mon_num)
                if dt is not None:
                    if latest_key_date is None or dt > latest_key_date:
                        latest_key_date = dt
                        latest_val = fv
                else:
                    fallback_vals.append(fv)
            if latest_val is not None:
                return latest_val
            return max(fallback_vals) if fallback_vals else None
        return v


# --- Product full (GET /products/{id}/full) ---
class ProductFullProductBlock(BaseModel):
    id: UUID
    sku: str
    name: str
    category: str
    status: str
    unit_cost: Optional[float] = None
    # Month-year keys (e.g. Apr-2026) -> unit cost for that period
    unit_cost_by_period: Optional[dict[str, float]] = None
    target_cost: Optional[float] = None
    margin: Optional[float] = None
    mapping_type: str
    ingredient_count: int = 0
    last_updated: datetime
    primary_vendor_name: Optional[str] = None

    @field_validator("unit_cost", mode="before")
    @classmethod
    def _unit_cost_from_json(cls, v: Any) -> Any:
        # Reuse the same logic as ProductResponse.
        if v is None:
            return None
        if isinstance(v, dict):
            return ProductResponse._unit_cost_from_json(v)
        return v


class ProductFullIngredientLine(BaseModel):
    ingredient_id: UUID
    name: str
    quantity: float
    unit: str
    """Master unit from ``ingredients.unit`` (catalog / price basis)."""
    catalog_unit: str = ""
    unit_cost: float
    total_cost: float
    unit_cost_by_period: Optional[dict[str, float]] = None
    total_cost_by_period: Optional[dict[str, float]] = None


class ProductFullVendorBlock(BaseModel):
    vendor_id: Optional[UUID] = None
    vendor_name: str
    risk_level: Optional[str] = None
    total_cost: float
    total_cost_by_period: Optional[dict[str, float]] = None
    ingredients: List[ProductFullIngredientLine]


class ProductFullResponse(BaseModel):
    product: ProductFullProductBlock
    vendors: List[ProductFullVendorBlock]


class BomCostModelRef(BaseModel):
    """Cost model linked to a product BOM vendor group via IVS contracts for a given period."""

    id: UUID
    name: str


# --- Product vendors aggregated (GET /products/{id}/vendors) ---
class ProductVendorAggregatedResponse(BaseModel):
    vendor_id: UUID
    vendor_name: Optional[str] = None
    is_primary: bool
    risk_level: Optional[str] = None
    ingredient_count: int
    total_cost: float


# --- Product Vendor (assignments) ---
class ProductVendorCreate(BaseModel):
    vendor_id: UUID
    is_primary: bool = False


class ProductVendorResponse(BaseModel):
    id: UUID
    product_id: UUID
    vendor_id: UUID
    vendor_name: Optional[str] = None
    is_primary: bool
    created_at: datetime

    model_config = {"from_attributes": True}


# --- BOM Item ---
class BOMItemCreate(BaseModel):
    ingredient_id: UUID
    vendor_id: Optional[UUID] = None
    quantity: float
    unit: str
    percentage: Optional[float] = None
    cost: Optional[float] = None
    contract_ref: Optional[str] = None


class BOMItemUpdate(BaseModel):
    quantity: Optional[float] = None
    unit: Optional[str] = None
    percentage: Optional[float] = None
    cost: Optional[float] = None
    vendor_id: Optional[UUID] = None
    contract_ref: Optional[str] = None


class BOMItemResponse(BaseModel):
    id: UUID
    product_id: UUID
    product_name: Optional[str] = None
    ingredient_id: UUID
    ingredient_name: Optional[str] = None
    vendor_id: Optional[UUID] = None
    vendor_name: Optional[str] = None
    quantity: float
    unit: str
    percentage: Optional[float] = None
    cost: Optional[float] = None
    contract_ref: Optional[str] = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}

    @field_validator("cost", mode="before")
    @classmethod
    def _cost_from_json(cls, v: Any) -> Any:
        return ProductResponse._unit_cost_from_json(v)
