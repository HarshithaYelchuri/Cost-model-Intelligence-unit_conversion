"""Compatibility wrapper: deterministic contract validation lives in cost_model_validation."""

from sqlalchemy.ext.asyncio import AsyncSession
from uuid import UUID

from app.models.validation import ValidationReport
from app.services.cost_model_validation import run_contract_validation


async def run_validation(db: AsyncSession, cost_model_id: UUID, reviewer_id: UUID | None = None) -> ValidationReport:
    """Run contract-based deterministic validation (delegates to run_contract_validation)."""
    return await run_contract_validation(db, cost_model_id, reviewer_id=reviewer_id)
