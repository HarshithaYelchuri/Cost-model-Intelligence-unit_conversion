"""Invoke the contract ingestion graph from FastAPI background tasks."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.contract import Contract
from app.services.contract_langgraph.graph import build_contract_ingestion_graph
from app.services.contract_langgraph.state import ContractAgentState


async def run_contract_agent_pipeline(
    db: AsyncSession,
    *,
    contract_id: UUID,
    pdf_content: bytes,
    filename: str,
    strict_materials_extraction: bool,
    user_id: UUID | None,
    user_name: str,
    commit_pipeline_progress: bool = True,
    upload_source: str | None = None,
    procurement_connector: str | None = None,
) -> dict[str, Any]:
    """
    Run the LangGraph pipeline: analyze → cross-check → (optional HITL) → full Azure extraction
    → post-extraction validation (with selective replay on failure, bounded by ``max_retries``).

    When :envvar:`CONTRACT_AGENT_PAUSE_ON_CROSS_CHECK_HITL` is True and cross-check fails hard,
    the graph ends after persisting the PDF and setting ``contract_metadata.agent_hitl``; otherwise
    extraction runs immediately and cross-check warnings are stored for the UI.
    """
    graph = build_contract_ingestion_graph()

    initial: ContractAgentState = {
        "contract_id": str(contract_id),
        "graph_trace": [],
        "strict_materials_extraction": strict_materials_extraction,
        "upload_source": (upload_source or "").strip().lower() or None,
        "procurement_connector": procurement_connector,
        "file_already_persisted": False,
        "retry_count": 0,
        "max_retries": 2,
        "validation_status": None,
        "validation_issues": [],
        "reprocess_from": None,
        "validation_replay_skip_hitl_pause": False,
    }

    cfg = {
        "configurable": {
            "db": db,
            "pdf_content": pdf_content,
            "filename": filename,
            "user_id": user_id,
            "user_name": user_name,
            "commit_pipeline_progress": commit_pipeline_progress,
        }
    }

    out = await graph.ainvoke(initial, cfg)

    if out.get("validation_status") is not None:
        r = await db.execute(select(Contract).where(Contract.id == contract_id))
        contract = r.scalar_one_or_none()
        if contract:
            meta = dict(contract.contract_metadata or {})
            meta["agent_extraction_validation"] = {
                "validation_status": out.get("validation_status"),
                "validation_issues": list(out.get("validation_issues") or []),
                "retry_count": out.get("retry_count"),
                "reprocess_from": out.get("reprocess_from"),
            }
            contract.contract_metadata = meta
            await db.flush()

    return out
