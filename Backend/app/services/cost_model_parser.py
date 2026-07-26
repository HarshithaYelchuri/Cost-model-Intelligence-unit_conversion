"""
Cost Model File Parser Service
Parses Excel files containing next month cost model data
"""
import re
import pandas as pd
from io import BytesIO
from typing import Dict, List, Any
from app.core.logging_config import get_logger

log = get_logger(__name__)


class CostModelParserService:
    """Parse and extract cost model data from Excel files"""
    
    def parse_cost_model_file(self, file_content: bytes, filename: str) -> Dict[str, Any]:
        """
        Parse cost model Excel file and extract structured data.
        
        Args:
            file_content: Raw bytes of the Excel file
            filename: Original filename
            
        Returns:
            Dictionary containing parsed cost model data:
            {
                "ingredients": [...],
                "manufacturing": [...],
                "freight": [...],
                "delivered_pricing": [...],
                "metadata": {...}
            }
        """
        log.info(f"Parsing cost model file: {filename}")
        
        try:
            # Read Excel file
            excel_file = BytesIO(file_content)
            
            # Try to read all sheets
            excel_data = pd.read_excel(excel_file, sheet_name=None, engine='openpyxl')
            
            result = {
                "ingredients": [],
                "manufacturing": [],
                "freight": [],
                "delivered_pricing": [],
                "metadata": {
                    "filename": filename,
                    "sheets_found": list(excel_data.keys())
                }
            }
            
            log.info(f"Found sheets: {list(excel_data.keys())}")
            
            # Try to find standard sheet names first
            ingredients_sheet = self._find_sheet(excel_data, ['Ingredients', 'ingredients', 'Ingredient', 'ingredient'])
            manufacturing_sheet = self._find_sheet(excel_data, ['Manufacturing', 'manufacturing', 'Mfg', 'mfg'])
            freight_sheet = self._find_sheet(excel_data, ['Freight', 'freight', 'Shipping', 'shipping'])
            pricing_sheet = self._find_sheet(excel_data, ['Delivered Pricing', 'delivered_pricing', 'Pricing', 'pricing', 'Delivered', 'delivered'])
            
            # If no standard sheets found, parse all sheets as ingredients
            if not any([ingredients_sheet, manufacturing_sheet, freight_sheet, pricing_sheet]):
                log.info("No standard sheet names found, parsing all sheets as ingredients")
                all_ingredients = []
                for sheet_name, df in excel_data.items():
                    log.info(f"Attempting to parse sheet '{sheet_name}' as ingredients")
                    sheet_ingredients = self._parse_ingredients_sheet(df)
                    all_ingredients.extend(sheet_ingredients)
                result["ingredients"] = all_ingredients
            else:
                # Parse Ingredients sheet - try multiple variations
                ingredients_sheet = self._find_sheet(excel_data, ['Ingredients', 'ingredients', 'Ingredient', 'ingredient'])
                if ingredients_sheet:
                    log.info(f"Parsing ingredients from sheet: {ingredients_sheet}")
                    result["ingredients"] = self._parse_ingredients_sheet(excel_data[ingredients_sheet])
                else:
                    log.warning("No ingredients sheet found")
                
                # Parse Manufacturing sheet
                manufacturing_sheet = self._find_sheet(excel_data, ['Manufacturing', 'manufacturing', 'Mfg', 'mfg'])
                if manufacturing_sheet:
                    log.info(f"Parsing manufacturing from sheet: {manufacturing_sheet}")
                    result["manufacturing"] = self._parse_manufacturing_sheet(excel_data[manufacturing_sheet])
                else:
                    log.warning("No manufacturing sheet found")
                
                # Parse Freight sheet
                freight_sheet = self._find_sheet(excel_data, ['Freight', 'freight', 'Shipping', 'shipping'])
                if freight_sheet:
                    log.info(f"Parsing freight from sheet: {freight_sheet}")
                    result["freight"] = self._parse_freight_sheet(excel_data[freight_sheet])
                else:
                    log.warning("No freight sheet found")
                
                # Parse Delivered Pricing sheet
                pricing_sheet = self._find_sheet(excel_data, ['Delivered Pricing', 'delivered_pricing', 'Pricing', 'pricing', 'Delivered', 'delivered'])
                if pricing_sheet:
                    log.info(f"Parsing delivered pricing from sheet: {pricing_sheet}")
                    result["delivered_pricing"] = self._parse_delivered_pricing_sheet(excel_data[pricing_sheet])
                else:
                    log.warning("No delivered pricing sheet found")
            
            log.info(f"Successfully parsed cost model: {len(result['ingredients'])} ingredients, "
                    f"{len(result['manufacturing'])} manufacturing items, "
                    f"{len(result['freight'])} freight items")
            
            return result
            
        except Exception as e:
            log.exception(f"Failed to parse cost model file {filename}: {e}")
            raise ValueError(f"Failed to parse cost model file: {str(e)}")
    
    def _find_sheet(self, excel_data: Dict, possible_names: List[str]) -> str | None:
        """Find sheet by trying multiple possible names"""
        for name in possible_names:
            if name in excel_data:
                return name
        return None
    
    def _parse_ingredients_sheet(self, df: pd.DataFrame) -> List[Dict[str, Any]]:
        """Parse ingredients sheet"""
        ingredients = []
        
        # Clean column names - remove special chars and normalize
        df.columns = df.columns.str.strip().str.lower().str.replace(r'[^\w\s]', '', regex=True).str.replace(r'\s+', '_', regex=True)
        log.info(f"Ingredients sheet columns: {list(df.columns)}")
        log.info(f"Ingredients sheet has {len(df)} rows")
        
        for idx, row in df.iterrows():
            # Try multiple column name variations for ingredient name
            ingredient_name = None
            for col in ['ingredient_name', 'ingredient', 'name', 'item', 'description']:
                if col in df.columns and pd.notna(row.get(col)):
                    ingredient_name = str(row[col]).strip()
                    break
            
            # Skip empty rows
            if not ingredient_name:
                continue
            
            ingredient = {
                "ingredient_name": ingredient_name,
                "quantity": self._safe_float(self._find_column_value(row, df.columns, ['quantity', 'qty', 'amount', 'quantity_g'])),
                "unit_cost": self._safe_float(self._find_column_value(row, df.columns, ['unit_cost', 'cost', 'price', 'unit_price', 'cost_per_unit'])),
                "units_per_case": self._safe_int(self._find_column_value(row, df.columns, ['units_per_case', 'units', 'unitscase', 'units_case'])),
                "total_cost": self._safe_float(self._find_column_value(row, df.columns, ['total_cost', 'total', 'total_price'])),
                "prior_cost": self._safe_float(self._find_column_value(row, df.columns, ['prior_cost', 'previous_cost', 'last_cost', 'prev_cost'])),
                "notes": str(row.get('notes', '')).strip() if pd.notna(row.get('notes')) else None,
                "contract_ref": str(row.get('contract_ref', '')).strip() if pd.notna(row.get('contract_ref')) else None,
            }
            
            # Calculate rate of change if we have both current and prior cost
            if ingredient['unit_cost'] and ingredient['prior_cost'] and ingredient['prior_cost'] != 0:
                ingredient['rate_of_change'] = ((ingredient['unit_cost'] - ingredient['prior_cost']) / ingredient['prior_cost']) * 100
            
            ingredients.append(ingredient)

        if not ingredients:
            log.info("No rows matched standard ingredient schema; applying heuristic parser")
            ingredients = self._parse_ingredients_sheet_heuristic(df)
        
        return ingredients

    def _parse_ingredients_sheet_heuristic(self, df: pd.DataFrame) -> List[Dict[str, Any]]:
        """Heuristic parser for vendor-specific sheets with non-standard headers."""
        parsed: List[Dict[str, Any]] = []
        if df.empty:
            return parsed

        columns = list(df.columns)
        name_col = columns[0]

        numeric_score: Dict[str, int] = {}
        for col in columns[1:]:
            coerced = pd.to_numeric(df[col], errors='coerce')
            numeric_score[col] = int(coerced.notna().sum())

        candidate_value_cols = [c for c, score in numeric_score.items() if score > 0]
        if not candidate_value_cols:
            return parsed

        def col_rank(col: str) -> tuple[int, int]:
            lc = str(col).lower()
            preferred = 0
            if re.search(r"p\d+_\d{4}", lc):
                preferred = 4
            elif any(k in lc for k in ["cost", "price", "amount", "current", "effective"]):
                preferred = 3
            elif "unnamed" in lc:
                preferred = 2
            return (preferred, numeric_score.get(col, 0))

        candidate_value_cols = sorted(candidate_value_cols, key=col_rank, reverse=True)

        for _, row in df.iterrows():
            raw_name = row.get(name_col)
            if pd.isna(raw_name):
                continue

            ingredient_name = str(raw_name).strip()
            if not ingredient_name:
                continue

            lname = ingredient_name.lower()
            if any(skip in lname for skip in [
                "pricing effective", "formula", "market data", "date", "total", "subtotal", "grand total"
            ]):
                continue

            chosen_value = None
            for col in candidate_value_cols:
                value = self._safe_float(row.get(col))
                if value is not None:
                    chosen_value = value
                    break

            if chosen_value is None:
                continue

            parsed.append({
                "ingredient_name": ingredient_name,
                "quantity": None,
                "unit_cost": chosen_value,
                "units_per_case": None,
                "total_cost": chosen_value,
                "prior_cost": None,
                "notes": None,
                "contract_ref": None,
            })

        log.info(f"Heuristic parser extracted {len(parsed)} ingredient rows")
        return parsed
    
    def _parse_manufacturing_sheet(self, df: pd.DataFrame) -> List[Dict[str, Any]]:
        """Parse manufacturing costs sheet"""
        manufacturing = []
        
        df.columns = df.columns.str.strip().str.lower()
        log.info(f"Manufacturing sheet columns: {list(df.columns)}")
        
        for idx, row in df.iterrows():
            if pd.isna(row.get('item', row.get('name', None))):
                continue
            
            mfr_item = {
                "item": str(row.get('item', row.get('name', ''))).strip(),
                "cost": self._safe_float(row.get('cost', row.get('amount', None))),
                "prior_cost": self._safe_float(row.get('prior_cost', row.get('previous_cost', None))),
            }
            
            # Calculate rate of change
            if mfr_item['cost'] and mfr_item['prior_cost'] and mfr_item['prior_cost'] != 0:
                mfr_item['rate_of_change'] = ((mfr_item['cost'] - mfr_item['prior_cost']) / mfr_item['prior_cost']) * 100
            
            manufacturing.append(mfr_item)
        
        return manufacturing
    
    def _parse_freight_sheet(self, df: pd.DataFrame) -> List[Dict[str, Any]]:
        """Parse freight costs sheet"""
        freight = []
        
        df.columns = df.columns.str.strip().str.lower()
        
        for idx, row in df.iterrows():
            if pd.isna(row.get('location', row.get('freight_location', None))):
                continue
            
            freight_item = {
                "freight_location": str(row.get('location', row.get('freight_location', ''))).strip(),
                "less_than_10000": self._safe_float(row.get('less_than_10000', row.get('<10k', None))),
                "twenty_thousand": self._safe_float(row.get('twenty_thousand', row.get('20k', None))),
                "ftl": self._safe_float(row.get('ftl', None)),
                "target_order_bracket": str(row.get('target_order_bracket', '')).strip() if pd.notna(row.get('target_order_bracket')) else None,
                "freight_per_cs": self._safe_float(row.get('freight_per_cs', row.get('per_case', None))),
            }
            
            freight.append(freight_item)
        
        return freight
    
    def _parse_delivered_pricing_sheet(self, df: pd.DataFrame) -> List[Dict[str, Any]]:
        """Parse delivered pricing sheet"""
        pricing = []
        
        df.columns = df.columns.str.strip().str.lower()
        
        for idx, row in df.iterrows():
            if pd.isna(row.get('location', None)):
                continue
            
            pricing_item = {
                "location": str(row.get('location', '')).strip(),
                "delivered_price_per_cs": self._safe_float(row.get('delivered_price_per_cs', row.get('price', None))),
            }
            
            pricing.append(pricing_item)
        
        return pricing
    
    def _find_column_value(self, row, columns, possible_names: List[str]):
        """Find value from row by trying multiple column names"""
        for name in possible_names:
            if name in columns and pd.notna(row.get(name)):
                return row[name]
        return None
    
    def _safe_float(self, value) -> float | None:
        """Safely convert value to float"""
        if pd.isna(value):
            return None
        try:
            return float(value)
        except (ValueError, TypeError):
            return None
    
    def _safe_int(self, value) -> int | None:
        """Safely convert value to int"""
        if pd.isna(value):
            return None
        try:
            return int(float(value))
        except (ValueError, TypeError):
            return None


# Singleton instance
cost_model_parser_service = CostModelParserService()
