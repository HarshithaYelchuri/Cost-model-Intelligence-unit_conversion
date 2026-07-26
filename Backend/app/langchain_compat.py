"""
LangChain / LangGraph compatibility.

``langchain_core.callbacks`` reads ``langchain.debug`` via ``get_debug()``. If a broken or
minimal ``langchain`` namespace is on ``sys.path`` without those attributes, ``graph.ainvoke``
raises ``AttributeError: module 'langchain' has no attribute 'debug'``.

This module must be imported before any code that compiles or runs a LangGraph (e.g. API router load).

See: https://github.com/langchain-ai/langchain/issues/22212
"""

from __future__ import annotations

import sys
import types


def _ensure_langchain_root_attrs() -> None:
    try:
        import langchain as lc  # type: ignore[import-not-found]
    except ImportError:
        stub = types.ModuleType("langchain")
        stub.debug = False
        stub.verbose = False
        stub.llm_cache = None
        sys.modules["langchain"] = stub
        return
    if not hasattr(lc, "debug"):
        setattr(lc, "debug", False)
    if not hasattr(lc, "verbose"):
        setattr(lc, "verbose", False)
    if not hasattr(lc, "llm_cache"):
        setattr(lc, "llm_cache", None)


_ensure_langchain_root_attrs()
