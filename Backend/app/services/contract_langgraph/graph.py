"""Compile the contract ingestion LangGraph."""

from __future__ import annotations

import app.langchain_compat  # noqa: F401 — before langgraph/langchain_core callbacks

from langgraph.graph import END, START, StateGraph

from app.services.contract_langgraph.nodes import (
    node_analyze_policy,
    node_cross_check_header,
    node_llm_policy,
    node_record_hitl,
    node_run_extraction,
    node_validate_extraction,
    route_after_cross_check,
    route_after_validation,
)
from app.services.contract_langgraph.state import ContractAgentState


def build_contract_ingestion_graph():
    g = StateGraph(ContractAgentState)
    g.add_node("analyze_policy", node_analyze_policy)
    g.add_node("llm_policy", node_llm_policy)
    g.add_node("cross_check_header", node_cross_check_header)
    g.add_node("record_hitl", node_record_hitl)
    g.add_node("run_extraction", node_run_extraction)
    g.add_node("validate_extraction", node_validate_extraction)

    g.add_edge(START, "analyze_policy")
    g.add_edge("analyze_policy", "llm_policy")
    g.add_edge("llm_policy", "cross_check_header")
    g.add_conditional_edges(
        "cross_check_header",
        route_after_cross_check,
        {
            "record_hitl": "record_hitl",
            "run_extraction": "run_extraction",
        },
    )
    g.add_edge("record_hitl", END)
    g.add_edge("run_extraction", "validate_extraction")
    g.add_conditional_edges(
        "validate_extraction",
        route_after_validation,
        {
            "analyze_policy": "analyze_policy",
            "cross_check_header": "cross_check_header",
            "run_extraction": "run_extraction",
            END: END,
        },
    )
    return g.compile()
