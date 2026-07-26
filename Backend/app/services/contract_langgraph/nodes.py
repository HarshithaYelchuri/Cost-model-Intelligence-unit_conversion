"""LangGraph node functions for contract ingestion."""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any, cast
from uuid import UUID

from langchain_core.runnables import RunnableConfig
from langgraph.graph import END
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.core.logging_config import get_logger
from app.models.contract import Contract, ContractRawExtraction
from app.services.azure_openai_service import azure_openai_service
from app.services.contract_extraction_azure import azure_contract_extraction_service
from app.services.contract_langgraph.cross_check import run_header_cross_check
from app.services.contract_langgraph.state import ContractAgentState

log = get_logger(__name__)

# Post-extraction validation LLM: keep bounded so uploads do not appear "stuck" for long periods.
_VALIDATION_LLM_TIMEOUT_SEC = 90.0
_VALIDATION_MAX_TERMS = 35
_VALIDATION_MAX_INGREDIENTS = 45
_VALIDATION_MAX_FIELD_LEN = 520
_VALIDATION_RAW_EXCERPT_CHARS = 10_000


def _cfg_db(config: RunnableConfig | None) -> AsyncSession:
    c = cast(dict[str, Any], config or {})
    db = (c.get("configurable") or {}).get("db")
    if db is None:
        raise RuntimeError("contract agent graph missing configurable.db")
    return db


async def node_analyze_policy(state: ContractAgentState, config: RunnableConfig | None) -> dict[str, Any]:
    """Infer strict materials from runner input and optional ``upload_source`` in contract metadata."""
    db = _cfg_db(config)
    contract_id = UUID(state["contract_id"])
    r = await db.execute(select(Contract).where(Contract.id == contract_id))
    contract = r.scalar_one_or_none()
    strict = state.get("strict_materials_extraction")
    if strict is None and contract:
        meta = contract.contract_metadata if isinstance(contract.contract_metadata, dict) else {}
        us = (meta.get("upload_source") or "").strip().lower()
        strict = us in ("web", "browser", "frontend")
    if strict is None:
        strict = False

    return {"graph_trace": ["analyze_policy"], "strict_materials_extraction": bool(strict)}


async def node_llm_policy(state: ContractAgentState, config: RunnableConfig | None) -> dict[str, Any]:
    """
    Use Azure OpenAI to refine strict Materials validation and optional HITL from catalog metadata only (no PDF).
    Falls back to the heuristic from ``analyze_policy`` when OpenAI is unavailable or errors.
    """
    db = _cfg_db(config)
    cid = UUID(state["contract_id"])
    r = await db.execute(select(Contract).where(Contract.id == cid))
    contract = r.scalar_one_or_none()
    if not contract:
        return {"graph_trace": ["llm_policy"], "llm_suggest_hitl": False}

    heuristic = bool(state.get("strict_materials_extraction", False))
    meta_in = dict(contract.contract_metadata or {})
    us = state.get("upload_source") or meta_in.get("upload_source")
    pc = state.get("procurement_connector") or meta_in.get("procurement_connector")

    if not azure_openai_service.is_configured():
        return {
            "graph_trace": ["llm_policy_skipped"],
            "llm_suggest_hitl": False,
            "llm_risk_tier": None,
            "llm_policy_rationale": None,
            "strict_materials_extraction": heuristic,
        }

    try:
        out = await asyncio.to_thread(
            azure_openai_service.infer_contract_ingestion_policy,
            contract_type=contract.type or "",
            contract_title=contract.title or "",
            vendor_display_name=(contract.vendor_name or "").strip(),
            upload_source=us if isinstance(us, str) else None,
            procurement_connector=pc if isinstance(pc, str) else None,
            heuristic_strict_materials=heuristic,
        )
    except Exception as e:
        log.warning("LLM policy node fallback to heuristic contract_id=%s err=%s", cid, e)
        return {
            "graph_trace": ["llm_policy_fallback"],
            "llm_suggest_hitl": False,
            "llm_risk_tier": None,
            "llm_policy_rationale": None,
            "strict_materials_extraction": heuristic,
        }

    strict = bool(out.get("strict_materials_extraction", heuristic))
    suggest = bool(out.get("suggest_human_review_before_full_extraction", False))
    rationale = (out.get("rationale") or "").strip()
    risk = out.get("risk_tier") or "medium"
    if risk not in ("low", "medium", "high"):
        risk = "medium"

    meta = dict(contract.contract_metadata or {})
    meta["agent_llm_policy"] = {
        "strict_materials_extraction": strict,
        "risk_tier": risk,
        "suggest_human_review_before_full_extraction": suggest,
        "rationale": rationale[:800],
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }
    contract.contract_metadata = meta
    await db.flush()

    return {
        "graph_trace": ["llm_policy"],
        "strict_materials_extraction": strict,
        "llm_suggest_hitl": suggest,
        "llm_risk_tier": risk,
        "llm_policy_rationale": rationale[:2000] if rationale else None,
    }


async def node_cross_check_header(state: ContractAgentState, config: RunnableConfig | None) -> dict[str, Any]:
    db = _cfg_db(config)
    c = cast(dict[str, Any], config or {})
    pdf = (c.get("configurable") or {}).get("pdf_content")
    fn = (c.get("configurable") or {}).get("filename") or "contract.pdf"
    if not isinstance(pdf, (bytes, bytearray)) or not pdf:
        return {
            "graph_trace": ["cross_check_header"],
            "cross_check_warnings": ["Missing PDF bytes in agent context"],
            "cross_check_severity": "high",
            "needs_hitl": True,
            "hitl_kind": "missing_pdf",
        }

    cid = UUID(state["contract_id"])
    cc = await run_header_cross_check(db, cid, bytes(pdf), str(fn))
    needs_hitl = bool(cc["needs_hitl"])
    hitl_kind = cc.get("hitl_kind")
    llm_suggest = bool(state.get("llm_suggest_hitl"))
    if llm_suggest and not needs_hitl:
        needs_hitl = True
        hitl_kind = "llm_policy"
    return {
        "graph_trace": ["cross_check_header"],
        "cross_check_warnings": cc["warnings"],
        "cross_check_severity": cc["severity"],
        "needs_hitl": needs_hitl,
        "hitl_kind": hitl_kind,
    }


def route_after_cross_check(state: ContractAgentState) -> str:
    if state.get("validation_replay_skip_hitl_pause"):
        return "run_extraction"
    if not state.get("needs_hitl"):
        return "run_extraction"
    hk = (state.get("hitl_kind") or "").lower()
    if hk == "llm_policy":
        if settings.CONTRACT_AGENT_PAUSE_ON_LLM_SUGGEST_HITL:
            return "record_hitl"
        return "run_extraction"
    if settings.CONTRACT_AGENT_PAUSE_ON_CROSS_CHECK_HITL:
        return "record_hitl"
    return "run_extraction"


def route_after_validation(state: ContractAgentState) -> str:
    if state.get("validation_status") == "SUCCESS":
        return END
    retry = int(state.get("retry_count") or 0)
    max_r = int(state.get("max_retries") or 2)
    if retry >= max_r:
        return END
    rf = state.get("reprocess_from")
    if rf == "full_pipeline":
        return "analyze_policy"
    if rf == "cross_check_header":
        return "cross_check_header"
    return "run_extraction"


def _extraction_subset_for_validation(extraction_result: dict[str, Any]) -> dict[str, Any]:
    contract = extraction_result.get("contract")
    contract_slice: dict[str, Any] = {}
    if isinstance(contract, dict):
        for k in ("title", "type", "vendor_name", "status", "id"):
            if k in contract:
                contract_slice[k] = contract[k]
    return {
        "terms": extraction_result.get("terms"),
        "extracted_ingredients": extraction_result.get("extracted_ingredients"),
        "extraction_summary": extraction_result.get("extraction_summary"),
        "status": extraction_result.get("status"),
        "message": extraction_result.get("message"),
        "contract": contract_slice or None,
    }


def _cap_extraction_subset_for_llm(subset: dict[str, Any]) -> dict[str, Any]:
    """Bound prompt size so completeness validation returns quickly and does not block the graph."""

    def trunc(val: Any, n: int = _VALIDATION_MAX_FIELD_LEN) -> Any:
        if isinstance(val, str) and len(val) > n:
            return val[:n] + "…"
        return val

    terms = subset.get("terms")
    out_terms: list[Any] = []
    if isinstance(terms, list):
        for t in terms[:_VALIDATION_MAX_TERMS]:
            if isinstance(t, dict):
                out_terms.append({str(k): trunc(v, 650) for k, v in t.items()})
            else:
                out_terms.append(trunc(t))

    ings = subset.get("extracted_ingredients")
    out_ings: list[Any] = []
    if isinstance(ings, list):
        for row in ings[:_VALIDATION_MAX_INGREDIENTS]:
            if isinstance(row, dict):
                out_ings.append({str(k): trunc(v, 450) for k, v in row.items()})
            else:
                out_ings.append(trunc(row))

    summary = subset.get("extraction_summary")
    if isinstance(summary, dict):
        keys = list(summary.keys())[:24]
        summary = {k: trunc(summary[k], 200) for k in keys}

    return {
        "terms": out_terms,
        "extracted_ingredients": out_ings,
        "extraction_summary": summary,
        "status": subset.get("status"),
        "message": trunc(subset.get("message"), 400),
        "contract": subset.get("contract"),
        "_validation_sample": {
            "terms_shown": len(out_terms),
            "ingredients_shown": len(out_ings),
            "terms_total_hint": len(terms) if isinstance(terms, list) else None,
            "ingredients_total_hint": len(ings) if isinstance(ings, list) else None,
        },
    }


async def node_validate_extraction(state: ContractAgentState, config: RunnableConfig | None) -> dict[str, Any]:
    """LLM check of structured extraction vs OCR excerpt; sets replay hints and retry_count on failure."""
    db = _cfg_db(config)
    cid = UUID(state["contract_id"])
    er = state.get("extraction_result")
    prev_retry = int(state.get("retry_count") or 0)

    if not isinstance(er, dict) or not er:
        nxt = prev_retry + 1
        return {
            "graph_trace": ["validate_extraction_no_result"],
            "validation_status": "FAILED",
            "validation_issues": ["No extraction result to validate"],
            "reprocess_from": "run_extraction",
            "retry_count": nxt,
            "validation_replay_skip_hitl_pause": False,
        }

    raw_excerpt = ""
    try:
        raw_row = (
            await db.execute(
                select(ContractRawExtraction)
                .where(ContractRawExtraction.contract_id == cid)
                .order_by(ContractRawExtraction.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if raw_row and isinstance(raw_row.payload, dict):
            raw_excerpt = str(raw_row.payload.get("full_text") or "")[:_VALIDATION_RAW_EXCERPT_CHARS]
    except Exception as e:
        log.warning("validate_extraction raw excerpt load failed contract_id=%s err=%s", cid, e)

    subset = _cap_extraction_subset_for_llm(_extraction_subset_for_validation(er))

    if not azure_openai_service.is_configured():
        return {
            "graph_trace": ["validate_extraction_skipped"],
            "validation_status": "SUCCESS",
            "validation_issues": [],
            "reprocess_from": None,
        }

    try:
        eval_out = await asyncio.wait_for(
            asyncio.to_thread(
                azure_openai_service.evaluate_extraction_completeness,
                subset,
                raw_excerpt,
            ),
            timeout=_VALIDATION_LLM_TIMEOUT_SEC,
        )
    except asyncio.TimeoutError:
        log.warning(
            "validate_extraction LLM timed out after %ss contract_id=%s",
            _VALIDATION_LLM_TIMEOUT_SEC,
            cid,
        )
        return {
            "graph_trace": ["validate_extraction_timeout"],
            "validation_status": "SUCCESS",
            "validation_issues": [],
            "reprocess_from": None,
        }
    except Exception as e:
        log.warning("validate_extraction LLM fallback contract_id=%s err=%s", cid, e)
        return {
            "graph_trace": ["validate_extraction_fallback"],
            "validation_status": "SUCCESS",
            "validation_issues": [],
            "reprocess_from": None,
        }

    vs = eval_out.get("validation_status")
    if vs not in ("SUCCESS", "FAILED"):
        vs = "FAILED"
    issues = eval_out.get("validation_issues")
    if not isinstance(issues, list):
        issues = []
    issues = [str(x).strip() for x in issues if str(x).strip()][:50]
    rf = eval_out.get("reprocess_from")
    if rf not in ("run_extraction", "cross_check_header", "full_pipeline"):
        rf = "run_extraction"

    if vs == "SUCCESS":
        return {
            "graph_trace": ["validate_extraction"],
            "validation_status": "SUCCESS",
            "validation_issues": [],
            "reprocess_from": None,
            "validation_replay_skip_hitl_pause": False,
        }

    nxt = prev_retry + 1
    replay = rf in ("full_pipeline", "cross_check_header")
    return {
        "graph_trace": ["validate_extraction_failed"],
        "validation_status": "FAILED",
        "validation_issues": issues,
        "reprocess_from": rf,
        "retry_count": nxt,
        "validation_replay_skip_hitl_pause": bool(replay),
    }


async def node_record_hitl(state: ContractAgentState, config: RunnableConfig | None) -> dict[str, Any]:
    """Persist PDF only and flag human review before terms/ingredients extraction."""
    db = _cfg_db(config)
    c = cast(dict[str, Any], config or {})
    conf = c.get("configurable") or {}
    pdf = conf.get("pdf_content")
    fn = conf.get("filename") or "contract.pdf"
    uid = conf.get("user_id")
    cp = bool(conf.get("commit_pipeline_progress", False))
    cid = UUID(state["contract_id"])

    if isinstance(pdf, (bytes, bytearray)) and pdf:
        await azure_contract_extraction_service.persist_contract_pdf_only(
            db, cid, bytes(pdf), str(fn), uid, commit_pipeline_progress=cp
        )

    r = await db.execute(select(Contract).where(Contract.id == cid))
    contract = r.scalar_one_or_none()
    if contract:
        meta = dict(contract.contract_metadata or {})
        hitl_payload: dict[str, Any] = {
            "kind": state.get("hitl_kind") or "cross_check",
            "warnings": state.get("cross_check_warnings") or [],
            "severity": state.get("cross_check_severity") or "unknown",
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        if (state.get("hitl_kind") or "").lower() == "llm_policy" and state.get("llm_policy_rationale"):
            hitl_payload["llm_rationale"] = state.get("llm_policy_rationale")
        meta["agent_hitl"] = hitl_payload
        meta["agent_graph_trace"] = list(state.get("graph_trace") or []) + ["record_hitl"]
        contract.contract_metadata = meta
        contract.status = "Pending Review"
        await db.flush()

    return {
        "graph_trace": ["record_hitl"],
        "hitl_recorded": True,
        "extraction_result": None,
        "file_already_persisted": True,
    }


async def node_run_extraction(state: ContractAgentState, config: RunnableConfig | None) -> dict[str, Any]:
    db = _cfg_db(config)
    c = cast(dict[str, Any], config or {})
    conf = c.get("configurable") or {}
    pdf = conf.get("pdf_content")
    fn = conf.get("filename") or "contract.pdf"
    uid = conf.get("user_id")
    uname = conf.get("user_name") or ""
    cp = bool(conf.get("commit_pipeline_progress", False))
    cid = UUID(state["contract_id"])

    file_persisted = bool(state.get("file_already_persisted"))
    reprocess = bool(
        state.get("validation_status") == "FAILED" and int(state.get("retry_count") or 0) > 0
    )

    result = await azure_contract_extraction_service.process_contract_upload(
        db=db,
        contract_id=cid,
        pdf_content=bytes(pdf) if pdf else b"",
        filename=str(fn),
        user_id=uid,
        user_name=str(uname),
        reprocess=reprocess,
        strict_materials_extraction=bool(state.get("strict_materials_extraction", False)),
        commit_pipeline_progress=cp,
        file_already_persisted=file_persisted,
    )

    r2 = await db.execute(select(Contract).where(Contract.id == cid))
    c2 = r2.scalar_one_or_none()
    if c2:
        m = dict(c2.contract_metadata or {})
        if state.get("cross_check_warnings"):
            m["agent_cross_check_warnings"] = state.get("cross_check_warnings") or []
            m["agent_cross_check_severity"] = state.get("cross_check_severity")
        m["agent_graph_trace"] = list(state.get("graph_trace") or [])
        c2.contract_metadata = m
        await db.flush()

    return {
        "graph_trace": ["run_extraction"],
        "extraction_result": result,
        "validation_replay_skip_hitl_pause": False,
    }
