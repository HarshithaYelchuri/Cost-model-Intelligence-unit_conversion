"""
LLM-based Cost Model Validation Service
Uses Azure OpenAI to validate cost models against contract terms
"""
from typing import Dict, List, Any, Optional
from uuid import UUID
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
import json

from app.models.cost_model import (
    CostModel, IngredientLineItem, ManufacturingLineItem, 
    FreightLineItem, DeliveredPricingItem
)
from app.models.contract import Contract, ContractTerm
from app.services.azure_openai_service import azure_openai_service
from app.core.logging_config import get_logger

log = get_logger(__name__)


class CostModelValidationLLMService:
    """LLM-based validation of cost models against contract terms"""
    
    async def validate_cost_model_against_contract(
        self,
        db: AsyncSession,
        current_cost_model_id: UUID,
        next_month_data: Dict[str, Any],
        previous_cost_model_id: Optional[UUID] = None
    ) -> Dict[str, Any]:
        """
        Validate next month cost model data against contract terms using LLM.
        
        Args:
            db: Database session
            current_cost_model_id: ID of the current cost model
            next_month_data: Parsed data from next month cost model file
            previous_cost_model_id: Optional ID of previous month's cost model
            
        Returns:
            Validation results with deviations and contract violations
        """
        log.info(f"Starting LLM validation for cost model {current_cost_model_id}")
        
        # 1. Fetch current cost model
        current_model = await self._fetch_cost_model_with_details(db, current_cost_model_id)
        if not current_model:
            raise ValueError(f"Cost model {current_cost_model_id} not found")
        
        # 2. Fetch contract terms
        contract_terms = await self._fetch_contract_terms(db, current_model.get('contract_id'))
        
        # 3. Fetch previous month data if available
        previous_model = None
        if previous_cost_model_id:
            previous_model = await self._fetch_cost_model_with_details(db, previous_cost_model_id)
        
        # 4. Prepare structured data for LLM
        validation_payload = self._prepare_validation_payload(
            current_model=current_model,
            next_month_data=next_month_data,
            previous_model=previous_model,
            contract_terms=contract_terms
        )
        
        # 5. Send to LLM for validation
        llm_response = await self._call_llm_for_validation(validation_payload)
        
        # 6. Parse and structure the response
        validation_results = self._parse_llm_response(llm_response)
        
        log.info(f"Validation complete: {len(validation_results.get('deviations', []))} deviations found")
        
        return validation_results
    
    async def _fetch_cost_model_with_details(
        self, 
        db: AsyncSession, 
        cost_model_id: UUID
    ) -> Optional[Dict[str, Any]]:
        """Fetch cost model with all line items"""
        result = await db.execute(
            select(CostModel).where(CostModel.id == cost_model_id)
        )
        cost_model = result.scalar_one_or_none()
        
        if not cost_model:
            return None
        
        # Fetch ingredient line items
        ingredients_result = await db.execute(
            select(IngredientLineItem).where(
                IngredientLineItem.cost_model_id == cost_model_id
            )
        )
        ingredients = ingredients_result.scalars().all()
        
        # Fetch manufacturing line items
        mfr_result = await db.execute(
            select(ManufacturingLineItem).where(
                ManufacturingLineItem.cost_model_id == cost_model_id
            )
        )
        manufacturing = mfr_result.scalars().all()
        
        # Fetch freight line items
        freight_result = await db.execute(
            select(FreightLineItem).where(
                FreightLineItem.cost_model_id == cost_model_id
            )
        )
        freight = freight_result.scalars().all()
        
        return {
            "id": str(cost_model.id),
            "name": cost_model.name,
            "vendor_name": cost_model.vendor_name,
            "product_name": cost_model.product_name,
            "contract_id": cost_model.contract_id,
            "period": cost_model.period,
            "total_cost": float(cost_model.total_cost) if cost_model.total_cost else None,
            "ingredients": [
                {
                    "name": ing.ingredient_name,
                    "quantity": float(ing.quantity) if ing.quantity else None,
                    "unit_cost": float(ing.unit_cost) if ing.unit_cost else None,
                    "total_cost": float(ing.total_cost) if ing.total_cost else None,
                    "prior_cost": float(ing.prior_cost) if ing.prior_cost else None,
                    "rate_of_change": float(ing.rate_of_change) if ing.rate_of_change else None,
                    "contract_ref": ing.contract_ref,
                }
                for ing in ingredients
            ],
            "manufacturing": [
                {
                    "item": mfr.item,
                    "cost": float(mfr.cost) if mfr.cost else None,
                    "prior_cost": float(mfr.prior_cost) if mfr.prior_cost else None,
                    "rate_of_change": float(mfr.rate_of_change) if mfr.rate_of_change else None,
                }
                for mfr in manufacturing
            ],
            "freight": [
                {
                    "location": frt.freight_location,
                    "less_than_10000": float(frt.less_than_10000) if frt.less_than_10000 else None,
                    "twenty_thousand": float(frt.twenty_thousand) if frt.twenty_thousand else None,
                    "ftl": float(frt.ftl) if frt.ftl else None,
                    "freight_per_cs": float(frt.freight_per_cs) if frt.freight_per_cs else None,
                }
                for frt in freight
            ]
        }
    
    async def _fetch_contract_terms(
        self, 
        db: AsyncSession, 
        contract_id: Optional[UUID]
    ) -> List[Dict[str, Any]]:
        """Fetch contract terms"""
        if not contract_id:
            log.warning("No contract associated with cost model")
            return []
        
        result = await db.execute(
            select(ContractTerm).where(ContractTerm.contract_id == contract_id)
        )
        terms = result.scalars().all()
        
        return [
            {
                "clause": term.clause,
                "category": term.category,
                "extracted_value": term.extracted_value,
                "page_ref": term.page_ref,
            }
            for term in terms
        ]
    
    def _prepare_validation_payload(
        self,
        current_model: Dict[str, Any],
        next_month_data: Dict[str, Any],
        previous_model: Optional[Dict[str, Any]],
        contract_terms: List[Dict[str, Any]]
    ) -> Dict[str, Any]:
        """Prepare structured payload for LLM validation"""
        return {
            "current_cost_model": {
                "period": current_model.get("period"),
                "vendor": current_model.get("vendor_name"),
                "product": current_model.get("product_name"),
                "ingredients": current_model.get("ingredients", []),
                "manufacturing": current_model.get("manufacturing", []),
                "freight": current_model.get("freight", []),
            },
            "next_month_data": {
                "ingredients": next_month_data.get("ingredients", []),
                "manufacturing": next_month_data.get("manufacturing", []),
                "freight": next_month_data.get("freight", []),
            },
            "previous_month_data": {
                "period": previous_model.get("period") if previous_model else None,
                "ingredients": previous_model.get("ingredients", []) if previous_model else [],
                "manufacturing": previous_model.get("manufacturing", []) if previous_model else [],
                "freight": previous_model.get("freight", []) if previous_model else [],
            } if previous_model else None,
            "contract_terms": contract_terms
        }
    
    async def _call_llm_for_validation(self, payload: Dict[str, Any]) -> str:
        """Call Azure OpenAI LLM for validation"""
        
        system_prompt = """You are a contract compliance and cost model validation expert. 
Your task is to analyze cost model data and identify any deviations from contract terms.

You will receive:
1. Current cost model details (ingredients, manufacturing costs, freight)
2. Next month's proposed cost model data
3. Previous month's data (if available)
4. Contract terms and clauses

Your responsibilities:
- Compare next month's costs against contract terms
- Identify price deviations and contract violations
- Calculate deviation magnitude (absolute value and percentage)
- Reference specific contract clauses that are violated
- Consider historical data when contract terms reference "% change from previous month"
- Provide clear, actionable insights

Return your analysis as a JSON object with this structure:
{
  "deviations": [
    {
      "item_name": "string",
      "item_type": "ingredient|manufacturing|freight",
      "current_value": number,
      "next_month_value": number,
      "deviation_amount": number,
      "deviation_percentage": number,
      "contract_clause_violated": "string",
      "severity": "critical|high|medium|low",
      "explanation": "string",
      "recommendation": "string"
    }
  ],
  "summary": {
    "total_deviations": number,
    "critical_count": number,
    "high_count": number,
    "medium_count": number,
    "low_count": number,
    "overall_compliance": "compliant|non-compliant|needs_review"
  }
}"""
        
        user_prompt = f"""Please validate the following cost model data against contract terms:

{json.dumps(payload, indent=2)}

Analyze all ingredients, manufacturing costs, and freight charges. Identify any deviations from contract terms and provide detailed explanations."""
        
        try:
            # Use the Azure OpenAI client directly
            if not azure_openai_service.is_configured():
                log.warning("Azure OpenAI not configured, returning fallback response")
                return json.dumps({
                    "deviations": [],
                    "summary": {
                        "total_deviations": 0,
                        "critical_count": 0,
                        "high_count": 0,
                        "medium_count": 0,
                        "low_count": 0,
                        "overall_compliance": "unable_to_validate"
                    }
                })
            
            client = azure_openai_service._get_client()
            response = client.chat.completions.create(
                model=azure_openai_service.deployment_name,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt}
                ],
                temperature=0.1,
                max_tokens=4000,
                response_format={"type": "json_object"}
            )
            
            content = response.choices[0].message.content
            if not content:
                raise RuntimeError("Empty response from Azure OpenAI")
            
            return content
            
        except Exception as e:
            log.exception(f"LLM validation call failed: {e}")
            # Return a fallback response
            return json.dumps({
                "deviations": [],
                "summary": {
                    "total_deviations": 0,
                    "critical_count": 0,
                    "high_count": 0,
                    "medium_count": 0,
                    "low_count": 0,
                    "overall_compliance": "needs_review",
                    "error": "LLM service unavailable"
                }
            })
    
    def _parse_llm_response(self, llm_response: str) -> Dict[str, Any]:
        """Parse and validate LLM response"""
        try:
            # Try to extract JSON from response
            # LLM might wrap JSON in markdown code blocks
            if "```json" in llm_response:
                start = llm_response.find("```json") + 7
                end = llm_response.find("```", start)
                llm_response = llm_response[start:end].strip()
            elif "```" in llm_response:
                start = llm_response.find("```") + 3
                end = llm_response.find("```", start)
                llm_response = llm_response[start:end].strip()
            
            result = json.loads(llm_response)
            
            # Validate structure
            if "deviations" not in result:
                result["deviations"] = []
            if "summary" not in result:
                result["summary"] = {
                    "total_deviations": len(result.get("deviations", [])),
                    "overall_compliance": "needs_review"
                }
            
            return result
            
        except json.JSONDecodeError as e:
            log.error(f"Failed to parse LLM response as JSON: {e}")
            return {
                "deviations": [],
                "summary": {
                    "total_deviations": 0,
                    "overall_compliance": "needs_review",
                    "error": "Failed to parse validation results"
                },
                "raw_response": llm_response
            }


# Singleton instance
cost_model_validation_llm_service = CostModelValidationLLMService()
