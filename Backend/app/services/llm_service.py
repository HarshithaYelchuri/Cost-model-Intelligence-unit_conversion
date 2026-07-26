"""
LLM Service for Contract Analysis

Placeholder / mock service for environments without Azure OpenAI wired through
`azure_openai_service`. Production extraction uses `AzureOpenAIService` with prompts written
for an experienced commercial contracts reviewer (concise summaries, explicit citations,
separation of materials vs manufacturing burden lines).
"""
from typing import List, Dict, Any, Optional


class LLMService:
    """Service for LLM-based contract analysis and extraction."""

    def __init__(self, api_key: Optional[str] = None, model: str = "gpt-4"):
        self.api_key = api_key
        self.model = model
        self.use_mock = not api_key

    async def extract_contract_terms(
        self,
        contract_text: str,
        contract_title: str,
    ) -> List[Dict[str, Any]]:
        if self.use_mock:
            return self._mock_extract_terms(contract_title)
        return self._mock_extract_terms(contract_title)

    async def extract_dates(self, contract_text: str) -> Dict[str, Optional[str]]:
        if self.use_mock:
            return {
                "start_date": "2025-01-01",
                "end_date": "2025-12-31",
                "effective_date": "2025-01-01",
                "renewal_date": None,
            }
        return {}

    async def extract_ingredients_and_prices(
        self,
        contract_text: str,
        vendor_name: str,
    ) -> List[Dict[str, Any]]:
        if self.use_mock:
            return self._mock_extract_ingredients(vendor_name)
        return self._mock_extract_ingredients(vendor_name)

    async def analyze_contract_compliance(
        self,
        contract_text: str,
        cost_model_data: Dict[str, Any],
    ) -> Dict[str, Any]:
        return {
            "compliant": True,
            "discrepancies": [],
            "confidence": 85,
        }

    def _mock_extract_terms(self, contract_title: str) -> List[Dict[str, Any]]:
        return [
            {
                "clause": "Base vanilla pricing",
                "category": "Pricing",
                "extracted_value": "Fixed $285/kg for Grade A Madagascar vanilla for six months from effective date.",
                "confidence": 92,
                "page_ref": "Section 2.1, Pricing schedule",
                "status": "Needs Review",
            },
            {
                "clause": "Quarterly price reviews",
                "category": "Pricing",
                "extracted_value": "Prices may adjust quarterly; annual cap 5% absent force majeure.",
                "confidence": 88,
                "page_ref": "Article 4, point (b)",
                "status": "Needs Review",
            },
            {
                "clause": "Invoice payment",
                "category": "Payment",
                "extracted_value": "Net 30 from invoice date; disputes within 10 business days.",
                "confidence": 95,
                "page_ref": "Section 5.3",
                "status": "Needs Review",
            },
        ]

    def _mock_extract_ingredients(self, vendor_name: str) -> List[Dict[str, Any]]:
        base = [
            {
                "extracted_name": "Vanilla Beans - Madagascar Grade A",
                "line_category": "Materials & ingredients",
                "extracted_code": "VAN-001",
                "extracted_price": 285.00,
                "extracted_unit": "kg",
                "confidence": 92,
                "page_ref": "Exhibit A, row 1",
                "match_score": 0,
                "status": "Pending Review",
            },
            {
                "extracted_name": "Mfr Labor per Case",
                "line_category": "Manufacturing & conversion costs",
                "extracted_code": None,
                "extracted_price": 1.15,
                "extracted_unit": "case",
                "confidence": 90,
                "page_ref": "Exhibit A, burden table",
                "match_score": 0,
                "status": "Pending Review",
            },
        ]
        if "Cargill" in vendor_name or "ADM" in vendor_name:
            return base
        return base[:1]

    def _build_terms_extraction_prompt(self, contract_text: str) -> str:
        return f"""
You are a senior commercial contracts reviewer. Extract obligations as structured JSON.

For each term:
- clause: short label (≤12 words), not the full section text.
- category: one of Pricing, Volume, Delivery, Quality, Payment, Penalty.
- extracted_value: concise commercial summary (≤~500 characters), not verbatim boilerplate.
- page_ref: cite like "Section 4.2" or "Article 3, point (ii)".
- confidence: 0–100.

Contract text (truncated):
{contract_text[:4000]}

Return a JSON array under key "terms".
"""

    def _build_ingredient_extraction_prompt(self, contract_text: str, vendor_name: str) -> str:
        return f"""
You are a senior contracts reviewer extracting priced lines from {vendor_name}'s agreement.

For each line, include line_category: one of
"Materials & ingredients", "Manufacturing & conversion costs", "Packaging & logistics",
"Fees, indices & adjustments", "Other".

Return JSON array under key "ingredients" with ingredient_name, base_price, unit, line_category, page_ref.

Contract text:
{contract_text[:4000]}
"""


llm_service = LLMService()
