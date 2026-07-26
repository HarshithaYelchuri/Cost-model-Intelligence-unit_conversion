"""
Azure Document Intelligence service for contract PDF extraction.

Uses ``azure-ai-documentintelligence`` (service API ``/documentintelligence``). Newer Azure
resources often reject the legacy ``azure-ai-formrecognizer`` client (``/formrecognizer``)
with HTTP 401 even when the key is valid.

Client is created lazily on first use so the API can start without Azure credentials.
"""
from __future__ import annotations

import re
import threading
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

from azure.ai.documentintelligence import DocumentIntelligenceClient
from azure.ai.documentintelligence.models import AnalyzeDocumentRequest, DocumentAnalysisFeature
from azure.core.credentials import AzureKeyCredential
from azure.core.exceptions import HttpResponseError

from app.config import settings


def _di_auth_failed_message() -> str:
    return (
        "Azure Document Intelligence rejected the credentials (HTTP 401/403). "
        "In Azure Portal open your Document Intelligence resource → Keys and Endpoint: "
        "copy Endpoint and KEY 1 (or KEY 2) from that same page. "
        "The host is usually *.cognitiveservices.azure.com or *.services.ai.azure.com — "
        "not your Azure OpenAI (*.openai.azure.com) endpoint. "
        "Remove any path after the host in AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT if you pasted a full API URL. "
        "Restart the API after changing .env."
    )


def _normalize_di_endpoint(raw: str) -> str:
    """Use scheme + host only; strips accidental paths and BOM/whitespace."""
    s = (raw or "").strip().strip("\ufeff").strip()
    if not s:
        return ""
    s = s.rstrip("/")
    parsed = urlparse(s)
    if parsed.scheme and parsed.netloc:
        return f"{parsed.scheme}://{parsed.netloc}".rstrip("/")
    return s


def _normalize_api_key(raw: str | None) -> str:
    return (raw or "").strip().strip("\ufeff")


class AzureDocumentIntelligenceNotConfiguredError(RuntimeError):
    def __init__(self) -> None:
        super().__init__(
            "Azure Document Intelligence is not configured. Set AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT "
            "and AZURE_DOCUMENT_INTELLIGENCE_API_KEY (or AZURE_DOCUMENT_INTELLIGENCE_KEY)."
        )


class AzureDocumentIntelligenceService:
    """Extract text/structure from PDFs; client built on first call."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._client: DocumentIntelligenceClient | None = None

    def _api_key(self) -> str:
        return _normalize_api_key(settings.AZURE_DOCUMENT_INTELLIGENCE_API_KEY)

    def _get_client(self) -> DocumentIntelligenceClient:
        ep = _normalize_di_endpoint(settings.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT or "")
        key = self._api_key()
        if not ep or not key:
            raise AzureDocumentIntelligenceNotConfiguredError()
        with self._lock:
            if self._client is None:
                self._client = DocumentIntelligenceClient(
                    endpoint=ep,
                    credential=AzureKeyCredential(key),
                )
            return self._client

    def is_configured(self) -> bool:
        return bool(
            _normalize_di_endpoint(settings.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT or "")
            and self._api_key()
        )

    def _map_analyze_result(self, result: Any) -> Dict[str, Any]:
        full_text = result.content or ""

        pages: List[Dict[str, Any]] = []
        for page in result.pages or []:
            lines_out: List[Dict[str, Any]] = []
            for line in page.lines or []:
                lines_out.append(
                    {
                        "content": line.content,
                        "bounding_box": line.polygon,
                    }
                )
            pages.append(
                {
                    "page_number": page.page_number,
                    "width": page.width,
                    "height": page.height,
                    "unit": page.unit,
                    "lines": lines_out,
                }
            )

        tables: List[Dict[str, Any]] = []
        for table in result.tables or []:
            tables.append(
                {
                    "row_count": table.row_count,
                    "column_count": table.column_count,
                    "cells": [
                        {
                            "content": cell.content,
                            "row_index": cell.row_index,
                            "column_index": cell.column_index,
                            "row_span": cell.row_span or 1,
                            "column_span": cell.column_span or 1,
                        }
                        for cell in table.cells
                    ],
                }
            )

        key_value_pairs: List[Dict[str, Any]] = []
        for kv in result.key_value_pairs or []:
            if kv.key and kv.value:
                key_value_pairs.append(
                    {
                        "key": kv.key.content,
                        "value": kv.value.content,
                        "confidence": kv.confidence,
                    }
                )

        confidences: List[float] = []
        for page in result.pages or []:
            for word in page.words or []:
                if word.confidence is not None:
                    confidences.append(float(word.confidence))
        avg_confidence = sum(confidences) / len(confidences) if confidences else 0.0

        return {
            "full_text": full_text,
            "pages": pages,
            "tables": tables,
            "key_value_pairs": key_value_pairs,
            "confidence": avg_confidence,
            "page_count": len(pages),
        }

    def extract_contract_content(self, pdf_content: bytes) -> Dict[str, Any]:
        """
        Extract structured content from a contract PDF.

        Uses prebuilt-layout with key-value pairs (replacement for retired prebuilt-document).
        """
        try:
            poller = self._get_client().begin_analyze_document(
                "prebuilt-layout",
                AnalyzeDocumentRequest(bytes_source=pdf_content),
                features=[DocumentAnalysisFeature.KEY_VALUE_PAIRS],
            )
            analyze = poller.result()
        except HttpResponseError as e:
            if e.status_code in (401, 403):
                raise RuntimeError(_di_auth_failed_message()) from e
            raise

        return self._map_analyze_result(analyze)

    def extract_contract_tables(self, pdf_content: bytes) -> List[Dict[str, Any]]:
        """Extract only tables from a contract PDF."""
        extraction_result = self.extract_contract_content(pdf_content)
        return extraction_result.get("tables", [])

    def extract_ingredient_pricing_table(self, pdf_content: bytes) -> Optional[List[Dict[str, Any]]]:
        """
        Extract ingredient pricing table from contract.

        Maps columns by header keywords so separate **Allowable percentage** and **Allowable period**
        (or similar) are captured. Falls back to the legacy fixed layout when headers match the old pattern.

        Each row dict may include:
        - ingredient, contract_terms, base_price
        - allowable_change_frequency (combined text when one column, or derived)
        - allowable_percentage, allowable_period (when those columns exist separately)
        """
        tables = self.extract_contract_tables(pdf_content)
        return self.parse_ingredient_pricing_table_from_tables(tables)

    def parse_ingredient_pricing_table_from_tables(
        self, tables: List[Dict[str, Any]]
    ) -> Optional[List[Dict[str, Any]]]:
        """
        Parse the ingredient pricing table from already-extracted DI `tables`.

        This is the DI-call-free variant of `extract_ingredient_pricing_table()`.
        """
        for table in tables:
            cells = table.get("cells", [])
            rows = table.get("row_count", 0)
            cols = table.get("column_count", 0)

            if rows < 2 or cols < 3:
                continue

            grid: List[List[Optional[str]]] = [[None for _ in range(cols)] for _ in range(rows)]
            for cell in cells:
                row_idx = cell.get("row_index", 0)
                col_idx = cell.get("column_index", 0)
                content = cell.get("content", "")
                if 0 <= row_idx < rows and 0 <= col_idx < cols:
                    grid[row_idx][col_idx] = content

            header_row = grid[0]
            header_text = " ".join([str(h).lower() for h in header_row if h])
            idx = _classify_pricing_table_headers(header_row)

            if idx["ingredient"] is not None and _looks_like_pricing_table(idx, header_text):
                parsed = _rows_from_classified_grid(grid, idx)
                if parsed:
                    return parsed

            # Legacy: ingredient + contract/terms + third column = frequency
            if "ingredient" in header_text and ("contract" in header_text or "terms" in header_text):
                ingredients: List[Dict[str, Any]] = []
                for row_idx in range(1, rows):
                    row = grid[row_idx]
                    if len(row) >= 3 and row[0]:
                        ingredient_data: Dict[str, Any] = {
                            "ingredient": row[0] if row[0] else "",
                            "contract_terms": row[1] if len(row) > 1 and row[1] else "",
                            "allowable_change_frequency": row[2] if len(row) > 2 and row[2] else "",
                            "allowable_percentage": "",
                            "allowable_period": "",
                            "base_price": None,
                        }
                        for cell_content in row[1:]:
                            if cell_content and (
                                "$" in str(cell_content) or "per" in str(cell_content).lower()
                            ):
                                ingredient_data["base_price"] = str(cell_content)
                                break
                        ingredients.append(ingredient_data)

                return ingredients if ingredients else None

        return None


def _cell_txt(c: Optional[str]) -> str:
    return str(c or "").strip()


# Semantic header cues: contracts use varying labels ("Allowable change %", "Change frequency", etc.)
_RE_FREQ_HEADER = re.compile(
    r"frequency|frequncy|freqency|\bfreq\b|\bfreqs\b|\bfrequencies\b|cadence|interval|"
    r"review\s*(?:cycle|period|freq)|adjustment\s*period|price\s*review|re[-\s]?pricing|"
    r"change\s+frequency|change\s*freq|pricing\s*cadence",
    re.IGNORECASE,
)
_RE_PCT_HEADER = re.compile(
    r"%|\bpercent\b|\bpercentage\b|\bpct\b|allowable\s*change\s*%|max(?:imum)?\s*(?:price\s*)?"
    r"(?:increase|change|adj)|(?:price|cost)\s*(?:cap|limit)|\bceil(?:ing)?\b",
    re.IGNORECASE,
)


def _header_is_percent_cap(h: str) -> bool:
    h = h.lower()
    if "%" in h:
        return True
    if _RE_PCT_HEADER.search(h):
        return True
    return False


def _header_is_frequency_cadence(h: str) -> bool:
    """Cadence / how often — exclude columns that are clearly %-only."""
    h = h.lower()
    if "%" in h:
        return False
    if re.search(r"\bpercent\b|\bpercentage\b|\bpct\b", h):
        return False
    if _RE_FREQ_HEADER.search(h):
        return True
    if "period" in h and "percentage" not in h and "percent" not in h:
        return True
    return False


def _classify_pricing_table_headers(header_row: List[Optional[str]]) -> dict[str, Optional[int]]:
    """
    Map header labels to column indices. Uses semantic cues so names like "Allowable change %",
    "Change frequency", "Max increase %", "Review cadence" map to % vs cadence columns.
    """
    keys = (
        "ingredient",
        "contract_terms",
        "price",
        "allowable_percentage",
        "allowable_period",
        "allowable_combined",
    )
    idx: dict[str, Optional[int]] = {k: None for k in keys}

    for j, raw in enumerate(header_row):
        h = _cell_txt(raw).lower()
        if not h:
            continue
        if idx["ingredient"] is None and any(
            w in h for w in ("ingredient", "material", "materials", "item", "sku")
        ):
            idx["ingredient"] = j
            continue
        if idx["contract_terms"] is None and (
            "contract terms" in h
            or "contract term" in h
            or h in ("terms", "term")
        ):
            idx["contract_terms"] = j
            continue
        if idx["price"] is None and any(
            w in h for w in ("unit price", "base price", "price", "rate", "amount", "cost")
        ):
            idx["price"] = j
            continue

    used: set[int] = set()
    for k in ("ingredient", "contract_terms", "price"):
        if idx[k] is not None:
            used.add(idx[k])

    pct_cols: list[int] = []
    fq_cols: list[int] = []
    combined_cols: list[int] = []

    for j, raw in enumerate(header_row):
        if j in used:
            continue
        h = _cell_txt(raw).lower()
        if not h:
            continue
        pct = _header_is_percent_cap(h)
        fq = _header_is_frequency_cadence(h)
        if pct and fq:
            if "%" in h or re.search(r"\bpercent\b|\bpercentage\b|\bpct\b", h):
                pct_cols.append(j)
            else:
                fq_cols.append(j)
        elif pct:
            pct_cols.append(j)
        elif fq:
            fq_cols.append(j)
        elif any(
            x in h
            for x in (
                "allowable change",
                "adjustment",
                "escalat",
                "indexation",
                "price change",
            )
        ):
            combined_cols.append(j)

    if pct_cols:
        idx["allowable_percentage"] = pct_cols[0]
        used.add(pct_cols[0])
    for j in fq_cols:
        if j not in used:
            idx["allowable_period"] = j
            used.add(j)
            break
    if combined_cols:
        for j in combined_cols:
            if j not in used:
                idx["allowable_combined"] = j
                break

    return idx


def _looks_like_pricing_table(idx: dict[str, Optional[int]], header_text: str) -> bool:
    if idx["ingredient"] is None:
        return False
    has_allowable = (
        idx["allowable_combined"] is not None
        or idx["allowable_percentage"] is not None
        or idx["allowable_period"] is not None
    )
    has_terms_or_price = idx["contract_terms"] is not None or idx["price"] is not None
    # ingredient + (terms or price or any allowable column) OR old-style header
    if has_terms_or_price or has_allowable:
        return True
    return "ingredient" in header_text and ("contract" in header_text or "terms" in header_text)


def _pick_base_price(row: List[Optional[str]], price_idx: Optional[int]) -> Optional[str]:
    if price_idx is not None and price_idx < len(row):
        c = row[price_idx]
        if c and ("$" in str(c) or "per" in str(c).lower() or any(ch.isdigit() for ch in str(c))):
            return str(c)
    for cell_content in row:
        if cell_content and ("$" in str(cell_content) or "per" in str(cell_content).lower()):
            return str(cell_content)
    return None


def _rows_from_classified_grid(
    grid: List[List[Optional[str]]], idx: dict[str, Optional[int]]
) -> List[Dict[str, Any]]:
    rows, _cols = len(grid), len(grid[0]) if grid else 0
    out: List[Dict[str, Any]] = []
    ing_col = idx["ingredient"]
    if ing_col is None:
        return out

    for row_idx in range(1, rows):
        row = grid[row_idx]
        if ing_col >= len(row) or not _cell_txt(row[ing_col] if ing_col < len(row) else None):
            continue

        def _at(key: str) -> str:
            j = idx.get(key)
            if j is None or j >= len(row):
                return ""
            return _cell_txt(row[j])

        pct_s = _at("allowable_percentage")
        per_s = _at("allowable_period")
        comb_s = _at("allowable_combined")

        if comb_s:
            acf = comb_s
        elif pct_s or per_s:
            parts = []
            if pct_s:
                parts.append(f"allowable percentage: {pct_s}")
            if per_s:
                parts.append(f"allowable period: {per_s}")
            acf = " | ".join(parts)
        else:
            acf = ""

        ingredient_data: Dict[str, Any] = {
            "ingredient": _at("ingredient"),
            "contract_terms": _at("contract_terms"),
            "allowable_change_frequency": acf,
            "allowable_percentage": pct_s,
            "allowable_period": per_s,
            "base_price": _pick_base_price(row, idx.get("price")),
        }
        out.append(ingredient_data)

    return out


azure_document_intelligence = AzureDocumentIntelligenceService()
