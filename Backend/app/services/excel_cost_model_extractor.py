"""
Excel Cost Model Extraction Service

Extracts structured cost model data from Excel files using openpyxl.
Handles ingredient line items, manufacturing costs, freight, and delivered pricing.
"""
from __future__ import annotations

import re
from datetime import date
from decimal import Decimal, InvalidOperation
from io import BytesIO
from typing import Any, Dict, List, Tuple

from openpyxl import load_workbook
from openpyxl.worksheet.worksheet import Worksheet

from app.core.logging_config import get_logger

log = get_logger(__name__)


class ExcelExtractionError(Exception):
    """Raised when Excel extraction fails."""
    pass


class CostModelExcelExtractor:
    """Extract cost model data from standardized Excel format."""

    def __init__(self):
        self.pricing_effective: str | None = None
        self.ingredients: List[Dict[str, Any]] = []
        self.manufacturing: List[Dict[str, Any]] = []
        self.freight: List[Dict[str, Any]] = []
        self.delivered_pricing: List[Dict[str, Any]] = []
        self.total_fob_price: float | None = None
        self.shrink_percentage: float | None = None

    def extract_from_bytes(self, file_content: bytes, filename: str) -> Dict[str, Any]:
        """
        Extract cost model data from Excel file bytes.
        
        Returns:
            {
                "pricing_effective": "P4 2025",
                "ingredients": [...],
                "manufacturing": [...],
                "freight": [...],
                "delivered_pricing": [...],
                "total_fob_price": 46.42,
                "shrink_percentage": 2.0,
                "metadata": {...}
            }
        """
        log.info(f"Extracting cost model from {filename}")
        
        # Clear all instance variables to prevent accumulation from previous extractions
        self.pricing_effective = None
        self.ingredients = []
        self.manufacturing = []
        self.freight = []
        self.delivered_pricing = []
        self.total_fob_price = None
        self.shrink_percentage = None
        
        try:
            wb = load_workbook(BytesIO(file_content), data_only=True)
            ws = wb.active
            
            if not ws:
                raise ExcelExtractionError("No active worksheet found")
            
            self._extract_pricing_effective(ws)
            self._extract_ingredients(ws)
            self._extract_manufacturing(ws)
            self._extract_freight(ws)
            self._extract_delivered_pricing(ws)
            
            return {
                "pricing_effective": self.pricing_effective,
                "ingredients": self.ingredients,
                "manufacturing": self.manufacturing,
                "freight": self.freight,
                "delivered_pricing": self.delivered_pricing,
                "total_fob_price": self.total_fob_price,
                "shrink_percentage": self.shrink_percentage,
                "metadata": {
                    "filename": filename,
                    "ingredient_count": len(self.ingredients),
                    "manufacturing_count": len(self.manufacturing),
                    "freight_count": len(self.freight),
                    "delivered_pricing_count": len(self.delivered_pricing),
                }
            }
        except Exception as e:
            log.error(f"Excel extraction failed: {e!s}")
            raise ExcelExtractionError(f"Failed to extract cost model: {e!s}") from e

    def _extract_pricing_effective(self, ws: Worksheet) -> None:
        """Extract pricing effective date from header (e.g., 'P4 2025')."""
        # Look for "Pricing Effective:" in first few rows
        for row_idx in range(1, 6):
            cell_a = ws.cell(row=row_idx, column=1).value
            if cell_a and "pricing effective" in str(cell_a).lower():
                # Value should be in column B
                value = ws.cell(row=row_idx, column=2).value
                if value:
                    self.pricing_effective = str(value).strip()
                    log.info(f"Found pricing effective: {self.pricing_effective}")
                    break

    def _extract_ingredients(self, ws: Worksheet) -> None:
        """
        Extract ingredient line items from the table.
        
        Expected columns: Ingredient | Quantity (g) | Unit Cost ($/g) | Units per Case | Total Cost ($) | Prior FOB Cost | Notes
        """
        # Find the header row with "Ingredient"
        header_row = None
        for row_idx in range(1, 20):
            cell = ws.cell(row=row_idx, column=1).value
            if cell and str(cell).strip().lower() == "ingredient":
                header_row = row_idx
                log.info(f"Found ingredient header at row {header_row}")
                break
        
        if not header_row:
            log.warning("Ingredient header not found")
            return
        
        # Extract column indices
        col_ingredient = 1
        col_quantity = 2
        col_unit_cost = 3
        col_units_per_case = 4
        col_total_cost = 5
        col_prior_fob = 6
        col_notes = 7
        
        # Read rows until we hit "Total Cost" or empty ingredient
        row_idx = header_row + 1
        while row_idx <= ws.max_row:
            ingredient_name = ws.cell(row=row_idx, column=col_ingredient).value
            
            if not ingredient_name:
                break
            
            ingredient_str = str(ingredient_name).strip()
            
            # Stop at "Total Cost" row
            if ingredient_str.lower() in ("total cost", "shrink", "mfr labor per case"):
                break
            
            # Extract values
            quantity = self._parse_number(ws.cell(row=row_idx, column=col_quantity).value)
            unit_cost = self._parse_number(ws.cell(row=row_idx, column=col_unit_cost).value)
            units_per_case = self._parse_number(ws.cell(row=row_idx, column=col_units_per_case).value, as_int=True)
            total_cost = self._parse_number(ws.cell(row=row_idx, column=col_total_cost).value)
            prior_fob = self._parse_number(ws.cell(row=row_idx, column=col_prior_fob).value)
            notes = ws.cell(row=row_idx, column=col_notes).value
            
            self.ingredients.append({
                "ingredient_name": ingredient_str,
                "quantity": quantity,
                "unit_cost": unit_cost,
                "units_per_case": units_per_case,
                "total_cost": total_cost,
                "prior_cost": prior_fob,
                "notes": str(notes).strip() if notes else None,
            })
            
            row_idx += 1
        
        log.info(f"Extracted {len(self.ingredients)} ingredients")

    def _extract_manufacturing(self, ws: Worksheet) -> None:
        """
        Extract manufacturing costs (Labor, Overhead, Profit per case).
        
        Look for rows like:
        - Mfr Labor per Case
        - Mfr Overhead per Case
        - Mfr Profit per Case
        """
        # Also extract shrink percentage
        for row_idx in range(1, ws.max_row + 1):
            cell_a = ws.cell(row=row_idx, column=1).value
            if not cell_a:
                continue
            
            cell_str = str(cell_a).strip().lower()
            
            # Shrink percentage
            if cell_str == "shrink":
                shrink_val = ws.cell(row=row_idx, column=5).value  # Usually in Total Cost column
                if shrink_val:
                    # Remove % sign if present
                    shrink_str = str(shrink_val).replace("%", "").strip()
                    self.shrink_percentage = self._parse_number(shrink_str)
            
            # Manufacturing items — keep the sheet label (e.g. "Mfr Labor") for DB + contract matching
            label = str(cell_a).strip()
            if "mfr labor" in cell_str or "labor per case" in cell_str:
                cost = self._parse_number(ws.cell(row=row_idx, column=5).value)
                self.manufacturing.append({
                    "item": label or "Mfr Labor",
                    "cost": cost,
                })
            elif "mfr overhead" in cell_str or "overhead per case" in cell_str:
                cost = self._parse_number(ws.cell(row=row_idx, column=5).value)
                self.manufacturing.append({
                    "item": label or "Mfr Overhead",
                    "cost": cost,
                })
            elif "mfr profit" in cell_str or "profit per case" in cell_str:
                cost = self._parse_number(ws.cell(row=row_idx, column=5).value)
                self.manufacturing.append({
                    "item": label or "Mfr Profit",
                    "cost": cost,
                })
            elif "total fob price" in cell_str:
                self.total_fob_price = self._parse_number(ws.cell(row=row_idx, column=5).value)
        
        log.info(f"Extracted {len(self.manufacturing)} manufacturing items, shrink: {self.shrink_percentage}%")

    def _extract_freight(self, ws: Worksheet) -> None:
        """
        Extract freight costs by location and order bracket.
        
        Expected format:
        Freight | <10,000 lbs | 20,000 lbs | FTL | Target Order Bracket | Freight per Cs.
        Conklin, NY | 1.75 | 1.25 | 1.00 | <10,000 lbs | 1.75
        """
        # Find "Freight" header row
        header_row = None
        for row_idx in range(1, ws.max_row + 1):
            cell = ws.cell(row=row_idx, column=1).value
            if cell and str(cell).strip().lower() == "freight":
                header_row = row_idx
                log.info(f"Found freight header at row {header_row}")
                break
        
        if not header_row:
            log.warning("Freight header not found")
            return

        # "Freight per Cs." is usually column F, but some vendor sheets put it in G
        col_freight_per_cs = 6
        for col_idx in range(2, ws.max_column + 1):
            header = ws.cell(row=header_row, column=col_idx).value
            if header and "freight per" in str(header).lower():
                col_freight_per_cs = col_idx
                break

        # Read freight rows
        row_idx = header_row + 1
        while row_idx <= ws.max_row:
            location = ws.cell(row=row_idx, column=1).value
            
            if not location:
                break
            
            location_str = str(location).strip()
            
            # Stop at next section (e.g., "Delivered Price")
            if location_str.lower() in ("delivered price", "total", ""):
                break
            
            less_than_10k = self._parse_number(ws.cell(row=row_idx, column=2).value)
            twenty_k = self._parse_number(ws.cell(row=row_idx, column=3).value)
            ftl = self._parse_number(ws.cell(row=row_idx, column=4).value)
            target_bracket = ws.cell(row=row_idx, column=5).value
            freight_per_cs = self._parse_number(ws.cell(row=row_idx, column=col_freight_per_cs).value)
            
            self.freight.append({
                "freight_location": location_str,
                "less_than_10000": less_than_10k,
                "twenty_thousand": twenty_k,
                "ftl": ftl,
                "target_order_bracket": str(target_bracket).strip() if target_bracket else None,
                "freight_per_cs": freight_per_cs,
            })
            
            row_idx += 1
        
        log.info(f"Extracted {len(self.freight)} freight locations")

    def _extract_delivered_pricing(self, ws: Worksheet) -> None:
        """
        Extract delivered pricing by location.
        
        Expected format:
        Delivered Price | per Cs
        Conklin, NY | 48.17
        """
        # Find "Delivered Price" header row
        header_row = None
        for row_idx in range(1, ws.max_row + 1):
            cell = ws.cell(row=row_idx, column=1).value
            if cell and "delivered price" in str(cell).lower():
                header_row = row_idx
                log.info(f"Found delivered price header at row {header_row}")
                break
        
        if not header_row:
            log.warning("Delivered price header not found")
            return
        
        # Read delivered pricing rows
        row_idx = header_row + 1
        while row_idx <= ws.max_row:
            location = ws.cell(row=row_idx, column=1).value
            
            if not location:
                break
            
            location_str = str(location).strip()
            
            if not location_str:
                break
            
            price = self._parse_number(ws.cell(row=row_idx, column=2).value)
            
            if price is not None:
                self.delivered_pricing.append({
                    "location": location_str,
                    "delivered_price_per_cs": price,
                })
            
            row_idx += 1
        
        log.info(f"Extracted {len(self.delivered_pricing)} delivered pricing locations")

    def _parse_number(self, value: Any, as_int: bool = False) -> float | int | None:
        """Parse a cell value as a number, handling $ signs and formatting."""
        if value is None:
            return None
        
        if isinstance(value, (int, float)):
            return int(value) if as_int else float(value)
        
        # String parsing
        value_str = str(value).strip()
        
        # Remove $ and , characters
        value_str = value_str.replace("$", "").replace(",", "").strip()
        
        if not value_str or value_str == "-":
            return None
        
        try:
            num = float(value_str)
            return int(num) if as_int else num
        except (ValueError, InvalidOperation):
            log.warning(f"Could not parse number: {value}")
            return None


# Singleton instance
excel_cost_model_extractor = CostModelExcelExtractor()
