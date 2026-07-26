"""
LangGraph orchestration for contract ingestion: policy analysis, header cross-check, optional HITL, full extraction.

Use :func:`run_contract_agent_pipeline` from background jobs; use HTTP routes for status and resume.
"""

from app.services.contract_langgraph.runner import run_contract_agent_pipeline

__all__ = ["run_contract_agent_pipeline"]
