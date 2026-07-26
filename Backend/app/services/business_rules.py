"""
Business Rules Validation Service

Enforces critical business logic constraints that cannot be handled by database constraints alone.
"""
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, union
from uuid import UUID
from datetime import date, datetime, timezone

from app.models.product import ProductVendor, BOMItem, Product
from app.models.ingredient import IngredientVendorSource
from app.models.contract import Contract
from app.models.vendor import Vendor
from app.models.ingredient import Ingredient
from app.models.cost_model import CostModel
from app.core.exceptions import BadRequestException, ConflictException
from app.core.ingredient_price_limits import clamp_ingredient_price_change_pct


class BusinessRulesValidator:
    """Validates business rules across entities."""

    async def validate_single_primary_vendor_per_product(
        self, 
        db: AsyncSession, 
        product_id: UUID, 
        new_vendor_id: UUID,
        is_primary: bool
    ) -> None:
        """
        Ensure only ONE primary vendor per product.
        
        If setting a new primary vendor, automatically unset the old one.
        """
        if not is_primary:
            return

        # Check if another primary vendor exists
        result = await db.execute(
            select(ProductVendor)
            .where(
                ProductVendor.product_id == product_id,
                ProductVendor.is_primary == True,
                ProductVendor.vendor_id != new_vendor_id
            )
        )
        existing_primary = result.scalar_one_or_none()
        
        if existing_primary:
            # Auto-unset the old primary
            existing_primary.is_primary = False
            await db.flush()

    async def validate_single_primary_ingredient_source(
        self,
        db: AsyncSession,
        ingredient_id: UUID,
        new_vendor_id: UUID,
        is_primary: bool
    ) -> None:
        """
        Ensure only ONE primary vendor source per ingredient.
        
        If setting a new primary source, automatically unset the old one.
        """
        if not is_primary:
            return

        # Check if another primary source exists
        result = await db.execute(
            select(IngredientVendorSource)
            .where(
                IngredientVendorSource.ingredient_id == ingredient_id,
                IngredientVendorSource.is_primary == True,
                IngredientVendorSource.vendor_id != new_vendor_id
            )
        )
        existing_primary = result.scalar_one_or_none()
        
        if existing_primary:
            # Auto-unset the old primary
            existing_primary.is_primary = False
            await db.flush()

    async def validate_bom_percentages(
        self,
        db: AsyncSession,
        product_id: UUID,
        exclude_bom_id: UUID | None = None
    ) -> None:
        """
        Validate that BOM percentages for a product sum to approximately 100%.
        
        Allows 0.1% tolerance for rounding errors.
        """
        query = select(func.sum(BOMItem.percentage)).where(BOMItem.product_id == product_id)
        
        if exclude_bom_id:
            query = query.where(BOMItem.id != exclude_bom_id)
        
        result = await db.execute(query)
        total_percentage = result.scalar() or 0
        
        # Allow 0.1% tolerance
        if total_percentage > 0 and (total_percentage < 99.9 or total_percentage > 100.1):
            raise BadRequestException(
                f"BOM percentages must sum to 100%. Current total: {total_percentage}%"
            )

    async def validate_contract_not_expired(
        self,
        db: AsyncSession,
        contract_id: UUID
    ) -> None:
        """
        Validate that a contract is not expired.
        
        Prevents creating cost models or vendor sources with expired contracts.
        """
        result = await db.execute(select(Contract).where(Contract.id == contract_id))
        contract = result.scalar_one_or_none()
        
        if not contract:
            raise BadRequestException(f"Contract {contract_id} not found")
        
        if contract.end_date < date.today():
            raise BadRequestException(
                f"Contract '{contract.title}' expired on {contract.end_date}. "
                f"Cannot use expired contract."
            )
        
        if contract.status == "Expired":
            raise BadRequestException(
                f"Contract '{contract.title}' is marked as expired. "
                f"Cannot use expired contract."
            )

    async def validate_vendor_active(
        self,
        db: AsyncSession,
        vendor_id: UUID
    ) -> None:
        """
        Validate that a vendor is active.
        
        Warns when using inactive vendors.
        """
        result = await db.execute(select(Vendor).where(Vendor.id == vendor_id))
        vendor = result.scalar_one_or_none()
        
        if not vendor:
            raise BadRequestException(f"Vendor {vendor_id} not found")
        
        if vendor.status == "Inactive":
            raise BadRequestException(
                f"Vendor '{vendor.name}' is inactive. "
                f"Please activate vendor before use."
            )

    async def validate_ingredient_available(
        self,
        db: AsyncSession,
        ingredient_id: UUID,
        warn_only: bool = True
    ) -> dict:
        """
        Validate that an ingredient is available.
        
        Returns warning if ingredient is limited or unavailable.
        """
        result = await db.execute(select(Ingredient).where(Ingredient.id == ingredient_id))
        ingredient = result.scalar_one_or_none()
        
        if not ingredient:
            raise BadRequestException(f"Ingredient {ingredient_id} not found")
        
        if ingredient.status == "Unavailable":
            if warn_only:
                return {
                    "warning": True,
                    "message": f"Ingredient '{ingredient.name}' is currently unavailable. "
                               f"Cost model may not be accurate."
                }
            else:
                raise BadRequestException(
                    f"Ingredient '{ingredient.name}' is unavailable. "
                    f"Cannot create cost model with unavailable ingredients."
                )
        
        if ingredient.status == "Limited":
            return {
                "warning": True,
                "message": f"Ingredient '{ingredient.name}' has limited availability. "
                           f"Consider alternative sources."
            }
        
        return {"warning": False}

    async def validate_no_duplicate_ingredient_vendor_contract(
        self,
        db: AsyncSession,
        ingredient_id: UUID,
        vendor_id: UUID,
        contract_id: UUID | None,
        exclude_source_id: UUID | None = None
    ) -> None:
        """
        Validate no duplicate ingredient-vendor-contract combination.
        
        The unique constraint will catch this at DB level, but we provide
        a better error message here.
        """
        query = select(IngredientVendorSource).where(
            IngredientVendorSource.ingredient_id == ingredient_id,
            IngredientVendorSource.vendor_id == vendor_id,
        )
        
        if contract_id:
            query = query.where(IngredientVendorSource.contract_id == contract_id)
        else:
            query = query.where(IngredientVendorSource.contract_id.is_(None))
        
        if exclude_source_id:
            query = query.where(IngredientVendorSource.id != exclude_source_id)
        
        result = await db.execute(query)
        existing = result.scalar_one_or_none()
        
        if existing:
            raise ConflictException(
                f"Ingredient vendor source already exists for this ingredient-vendor-contract combination"
            )

    async def auto_expire_contracts(self, db: AsyncSession) -> int:
        """
        Background job: Auto-expire contracts past their end_date.
        
        Returns count of contracts expired.
        """
        result = await db.execute(
            select(Contract).where(
                Contract.end_date < date.today(),
                Contract.status.in_(["Active", "Pending Review", "On Hold"])
            )
        )
        contracts = result.scalars().all()
        
        count = 0
        for contract in contracts:
            contract.status = "Expired"
            count += 1
        
        if count > 0:
            await db.flush()
        
        return count

    async def validate_cost_model_version_lineage(
        self,
        db: AsyncSession,
        parent_version_id: UUID | None,
        product_id: UUID,
        vendor_id: UUID
    ) -> None:
        """
        Validate cost model version lineage.
        
        Ensures parent version exists and belongs to same product/vendor.
        """
        if not parent_version_id:
            return
        
        from app.models.cost_model import CostModel
        
        result = await db.execute(select(CostModel).where(CostModel.id == parent_version_id))
        parent = result.scalar_one_or_none()
        
        if not parent:
            raise BadRequestException(f"Parent version {parent_version_id} not found")
        
        if parent.product_id != product_id:
            raise BadRequestException(
                f"Parent version is for a different product. "
                f"Cannot create version across products."
            )
        
        if parent.vendor_id != vendor_id:
            raise BadRequestException(
                f"Parent version is for a different vendor. "
                f"Cannot create version across vendors."
            )

    async def validate_contract_amendment_chain(
        self,
        db: AsyncSession,
        parent_contract_id: UUID | None,
        vendor_id: UUID
    ) -> None:
        """
        Validate contract amendment chain.
        
        Ensures parent contract exists and belongs to same vendor.
        """
        if not parent_contract_id:
            return
        
        result = await db.execute(select(Contract).where(Contract.id == parent_contract_id))
        parent = result.scalar_one_or_none()
        
        if not parent:
            raise BadRequestException(f"Parent contract {parent_contract_id} not found")
        
        if parent.vendor_id != vendor_id:
            raise BadRequestException(
                f"Parent contract is for a different vendor. "
                f"Cannot create amendment across vendors."
            )


    async def auto_update_ingredient_price_history(
        self,
        db: AsyncSession,
        ingredient_id: UUID,
        old_price: float,
        new_price: float,
        vendor_id: UUID | None = None,
        contract_id: UUID | None = None,
        source: str = "Manual Update"
    ) -> None:
        """
        Auto-update ingredient price history when current_price changes.
        
        Creates a new price history record and updates price_change.
        """
        from app.models.ingredient import Ingredient, IngredientPriceHistory
        from datetime import date
        
        # Get ingredient
        result = await db.execute(select(Ingredient).where(Ingredient.id == ingredient_id))
        ingredient = result.scalar_one_or_none()
        
        if not ingredient:
            return
        
        # Update previous_price and price_change
        ingredient.previous_price = old_price
        if old_price and old_price > 0:
            ingredient.price_change = clamp_ingredient_price_change_pct(
                ((new_price - old_price) / old_price) * 100
            )
        else:
            ingredient.price_change = 0
        
        # Create price history record
        price_history = IngredientPriceHistory(
            ingredient_id=ingredient_id,
            vendor_id=vendor_id,
            contract_id=contract_id,
            price=new_price,
            unit=ingredient.unit,
            currency="USD",
            effective_date=date.today(),
            source=source,
        )
        db.add(price_history)
        await db.flush()

    async def recalculate_bom_percentages(
        self,
        db: AsyncSession,
        product_id: UUID
    ) -> None:
        """
        Recalculate BOM percentages for all items in a product.
        
        percentage = (row cost / total BOM cost) × 100
        """
        from app.models.product import BOMItem
        
        # Get all BOM items for this product
        result = await db.execute(
            select(BOMItem).where(BOMItem.product_id == product_id)
        )
        bom_items = result.scalars().all()
        
        if not bom_items:
            return
        
        from app.services.product_bom import _to_float

        # Calculate total cost
        total_cost = sum(_to_float(item.cost) for item in bom_items)

        if total_cost == 0:
            return

        # Update percentages
        for item in bom_items:
            item_cost = _to_float(item.cost)
            item.percentage = (item_cost / total_cost) * 100
        
        await db.flush()

    async def recalculate_cost_model_totals(
        self,
        db: AsyncSession,
        cost_model_id: UUID
    ) -> None:
        """
        Recalculate computed fields on a cost model.
        
        - ingredients_cost = sum of ingredient_line_items.total_cost
        - total_fob_price = ingredients_cost + sum of manufacturing_line_items.cost
        - total_cost = total_fob_price + freight (for target bracket)
        """
        from app.models.cost_model import (
            CostModel,
            IngredientLineItem,
            ManufacturingLineItem,
            FreightLineItem,
            DeliveredPricingItem,
        )
        
        # Get cost model
        result = await db.execute(select(CostModel).where(CostModel.id == cost_model_id))
        cost_model = result.scalar_one_or_none()
        
        if not cost_model:
            return
        
        # Calculate ingredients_cost
        ing_result = await db.execute(
            select(func.sum(IngredientLineItem.total_cost))
            .where(IngredientLineItem.cost_model_id == cost_model_id)
        )
        ingredients_cost = ing_result.scalar() or 0
        
        # Calculate manufacturing cost
        mfg_result = await db.execute(
            select(func.sum(ManufacturingLineItem.cost))
            .where(ManufacturingLineItem.cost_model_id == cost_model_id)
        )
        manufacturing_cost = mfg_result.scalar() or 0
        
        # Calculate total_fob_price
        total_fob_price = ingredients_cost + manufacturing_cost
        
        # Get freight cost (simplified - take first freight line item)
        freight_result = await db.execute(
            select(FreightLineItem)
            .where(FreightLineItem.cost_model_id == cost_model_id)
            .limit(1)
        )
        freight_item = freight_result.scalar_one_or_none()
        
        freight_cost = 0
        if freight_item:
            # Use target_order_bracket to determine which freight cost to use
            if freight_item.target_order_bracket == "<10k":
                freight_cost = freight_item.less_than_10000 or 0
            elif freight_item.target_order_bracket == "20k":
                freight_cost = freight_item.twenty_thousand or 0
            elif freight_item.target_order_bracket == "FTL":
                freight_cost = freight_item.ftl or 0
        
        # Update cost model
        cost_model.ingredients_cost = ingredients_cost
        cost_model.total_fob_price = total_fob_price
        cost_model.total_cost = total_fob_price + freight_cost

        # Align with Excel extract path: total line count across sections
        n_ing = (
            await db.execute(
                select(func.count()).select_from(IngredientLineItem).where(
                    IngredientLineItem.cost_model_id == cost_model_id
                )
            )
        ).scalar_one()
        n_mfg = (
            await db.execute(
                select(func.count()).select_from(ManufacturingLineItem).where(
                    ManufacturingLineItem.cost_model_id == cost_model_id
                )
            )
        ).scalar_one()
        n_fr = (
            await db.execute(
                select(func.count()).select_from(FreightLineItem).where(
                    FreightLineItem.cost_model_id == cost_model_id
                )
            )
        ).scalar_one()
        n_del = (
            await db.execute(
                select(func.count()).select_from(DeliveredPricingItem).where(
                    DeliveredPricingItem.cost_model_id == cost_model_id
                )
            )
        ).scalar_one()
        cost_model.line_items = int(n_ing) + int(n_mfg) + int(n_fr) + int(n_del)
        
        await db.flush()

    async def cascade_vendor_inactive_status(
        self,
        db: AsyncSession,
        vendor_id: UUID
    ) -> int:
        """
        When a vendor is set to inactive, cascade to all ingredient vendor sources.
        
        Returns count of sources updated.
        """
        from app.models.ingredient import IngredientVendorSource
        
        result = await db.execute(
            select(IngredientVendorSource).where(
                IngredientVendorSource.vendor_id == vendor_id,
                IngredientVendorSource.status == "Active"
            )
        )
        sources = result.scalars().all()
        
        count = 0
        for source in sources:
            source.status = "Inactive"
            count += 1
        
        if count > 0:
            await db.flush()
        
        return count

    async def recalculate_contract_ai_confidence(
        self,
        db: AsyncSession,
        contract_id: UUID
    ) -> None:
        """
        Recalculate contract AI confidence from verified term confidence scores.
        
        Average of all verified term confidence scores.
        """
        from app.models.contract import Contract, ContractTerm
        
        # Get all verified terms
        result = await db.execute(
            select(ContractTerm).where(
                ContractTerm.contract_id == contract_id,
                ContractTerm.status == "Verified"
            )
        )
        verified_terms = result.scalars().all()
        
        if not verified_terms:
            return
        
        # Calculate average confidence
        avg_confidence = sum(term.confidence for term in verified_terms) / len(verified_terms)
        
        # Update contract
        contract_result = await db.execute(select(Contract).where(Contract.id == contract_id))
        contract = contract_result.scalar_one_or_none()
        
        if contract:
            contract.ai_confidence = int(avg_confidence)
            await db.flush()

    async def update_product_ingredient_count(
        self,
        db: AsyncSession,
        product_id: UUID
    ) -> None:
        """
        Update product ingredient_count from BOM items.
        """
        from app.models.product import Product, BOMItem
        
        # Count BOM items
        result = await db.execute(
            select(func.count(BOMItem.id)).where(BOMItem.product_id == product_id)
        )
        count = result.scalar() or 0
        
        # Update product
        product_result = await db.execute(select(Product).where(Product.id == product_id))
        product = product_result.scalar_one_or_none()
        
        if product:
            product.ingredient_count = count
            await db.flush()
    
    async def auto_update_contract_product_count(self, db: AsyncSession, contract_id: UUID) -> None:
        """
        Auto-update contract product_count based on linked products.
        
        Products are linked to contracts via cost_models.contract_id.
        """
        count_result = await db.execute(
            select(func.count(func.distinct(CostModel.product_id)))
            .where(CostModel.contract_id == contract_id)
        )
        count = count_result.scalar() or 0
        
        contract_result = await db.execute(select(Contract).where(Contract.id == contract_id))
        contract = contract_result.scalar_one_or_none()
        
        if contract:
            contract.product_count = count
            await db.flush()

    async def count_distinct_products_for_vendor(self, db: AsyncSession, vendor_id: UUID) -> int:
        """
        Distinct products tied to a vendor via primary_vendor_id or product_vendors.
        """
        q_primary = select(Product.id).where(Product.primary_vendor_id == vendor_id)
        q_pv = select(ProductVendor.product_id).where(ProductVendor.vendor_id == vendor_id)
        subq = union(q_primary, q_pv).subquery()
        result = await db.execute(select(func.count()).select_from(subq))
        return int(result.scalar() or 0)


# Singleton instance
business_rules = BusinessRulesValidator()
