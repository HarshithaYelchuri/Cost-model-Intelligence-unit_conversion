"""Typed state for the contract ingestion LangGraph."""

from __future__ import annotations

import operator
from typing import Annotated, Any, Literal, TypedDict


class ContractAgentState(TypedDict, total=False):
    """Merged by LangGraph after each node; lists use additive reducers where noted."""

    contract_id: str
    graph_trace: Annotated[list[str], operator.add]
    # Set by analyze_policy from DB + request context; refined by llm_policy
    strict_materials_extraction: bool
    upload_source: str | None
    procurement_connector: str | None
    # llm_policy (Azure OpenAI metadata-only routing)
    llm_suggest_hitl: bool
    llm_risk_tier: str | None
    llm_policy_rationale: str | None
    # cross_check_header
    cross_check_warnings: list[str]
    cross_check_severity: Literal["none", "low", "high"]
    needs_hitl: bool
    hitl_kind: str | None
    # When True, process_contract_upload skips duplicate file persist (resume after HITL).
    file_already_persisted: bool
    # Outcomes
    hitl_recorded: bool
    extraction_result: dict[str, Any] | None
    # Post-extraction validation + selective replay
    validation_status: Literal["SUCCESS", "FAILED"] | None
    validation_issues: list[str]
    reprocess_from: Literal["run_extraction", "cross_check_header", "full_pipeline"] | None
    retry_count: int
    max_retries: int
    validation_replay_skip_hitl_pause: bool
