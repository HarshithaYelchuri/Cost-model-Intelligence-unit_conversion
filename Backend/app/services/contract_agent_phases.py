"""
Contract Agent pipeline phases — stored on ``Contract.contract_metadata`` for UI polling.

Phases align with the frontend ingestion stepper. When ``commit_pipeline_progress`` is enabled
during extraction, each phase is committed so other sessions can read live progress.

Ingestion is orchestrated by a LangGraph graph (``app.services.contract_langgraph``) that calls
the same Azure extraction service; an LLM policy node refines strict-ingredient validation and optional HITL;
optional cross-check / LLM HITL is exposed via ``GET/POST .../contracts/{id}/agent/...``.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.contract import Contract

# Stable string ids (match Frontend `contractAgentPipeline.ts` mapping)
AGENT_PHASE_QUEUED = "queued"
AGENT_PHASE_UPLOADED = "uploaded"
AGENT_PHASE_EXTRACTION_RUNNING = "extraction_running"
AGENT_PHASE_REEVALUATING = "reevaluating"
AGENT_PHASE_SAVING_TERMS = "saving_terms"
AGENT_PHASE_SAVING_INGREDIENTS = "saving_ingredients"
AGENT_PHASE_COMPLETE = "complete"
AGENT_PHASE_FAILED = "failed"


def merge_llm_contract_metadata(contract: Contract, llm_meta: dict[str, Any]) -> None:
    """Merge LLM ``contract_metadata`` without dropping agent pipeline keys."""
    base: dict[str, Any] = dict(contract.contract_metadata or {})
    for k, v in (llm_meta or {}).items():
        if k.startswith("agent_pipeline"):
            continue
        base[k] = v
    contract.contract_metadata = base


async def set_agent_pipeline_phase(
    db: AsyncSession,
    contract: Contract,
    phase: str,
    *,
    attempt: int | None = None,
    commit: bool = False,
) -> None:
    meta = dict(contract.contract_metadata or {})
    meta["agent_pipeline_phase"] = phase
    meta["agent_pipeline_updated_at"] = datetime.now(timezone.utc).isoformat()
    if attempt is not None:
        meta["agent_pipeline_attempt"] = attempt
    else:
        meta.pop("agent_pipeline_attempt", None)
    contract.contract_metadata = meta
    contract.last_modified = datetime.now(timezone.utc)
    await db.flush()
    if commit:
        await db.commit()
