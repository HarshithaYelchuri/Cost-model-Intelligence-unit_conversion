"""
Azure OpenAI service for parsing contract terms using LLM.

Client is created lazily on first use so the API can start without Azure credentials.
Requires openai>=1.55 for compatibility with httpx 0.28+.
"""
from __future__ import annotations

import json
import threading
from typing import Any, Dict, List

from openai import APIStatusError, AzureOpenAI, AuthenticationError

from app.config import settings


def _strip_markdown_json_fence(text: str) -> str:
    """Remove optional ```json ... ``` wrapping models sometimes emit despite instructions."""
    s = text.strip()
    if not s.startswith("```"):
        return s
    lines = s.split("\n")
    if lines and lines[0].startswith("```"):
        lines = lines[1:]
    while lines and lines[-1].strip() in ("```", ""):
        lines.pop()
    return "\n".join(lines).strip()


def parse_llm_json_object(content: str) -> Dict[str, Any]:
    """
    Parse the first top-level JSON object from Azure OpenAI chat output.
    Tolerates markdown fences, leading prose, and trailing text after the closing brace.
    """
    if not content or not content.strip():
        raise ValueError("Empty model response")
    s = _strip_markdown_json_fence(content)
    decoder = json.JSONDecoder()
    start = 0
    while start < len(s) and s[start] != "{":
        start += 1
    if start >= len(s):
        raise ValueError("No JSON object found in model output")
    try:
        obj, _end = decoder.raw_decode(s[start:])
    except json.JSONDecodeError as e:
        raise ValueError(
            "Model returned invalid or truncated JSON. If the contract is large, "
            "set AZURE_OPENAI_CONTRACT_PARSE_MAX_OUTPUT_TOKENS higher in .env."
        ) from e
    if not isinstance(obj, dict):
        raise ValueError("Model output must be a JSON object")
    return obj


def _oai_auth_failed_message() -> str:
    return (
        "Azure OpenAI rejected the credentials. "
        "Set AZURE_OPENAI_ENDPOINT to https://<resource-name>.openai.azure.com/ "
        "and AZURE_OPENAI_API_KEY to a key from that same Azure OpenAI resource (Keys and Endpoint). "
        "Ensure AZURE_OPENAI_DEPLOYMENT_NAME matches your chat deployment name exactly. "
        "Do not use the Document Intelligence key here."
    )


class AzureOpenAINotConfiguredError(RuntimeError):
    """Raised when Azure OpenAI env vars are missing."""

    def __init__(self) -> None:
        super().__init__(
            "Azure OpenAI is not configured. Set AZURE_OPENAI_ENDPOINT (or AZURE_OPENAI_API_BASE) "
            "and AZURE_OPENAI_API_KEY. Optionally set AZURE_OPENAI_DEPLOYMENT_NAME for your chat deployment."
        )


class AzureOpenAIService:
    """Parse contracts via Azure OpenAI; client built on first API call."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._client: AzureOpenAI | None = None

    def _get_client(self) -> AzureOpenAI:
        endpoint = settings.azure_openai_effective_endpoint
        api_key = (settings.AZURE_OPENAI_API_KEY or "").strip()
        if not endpoint or not api_key:
            raise AzureOpenAINotConfiguredError()
        with self._lock:
            if self._client is None:
                self._client = AzureOpenAI(
                    azure_endpoint=endpoint.rstrip("/"),
                    api_key=api_key,
                    api_version=settings.AZURE_OPENAI_API_VERSION,
                )
            return self._client

    @property
    def deployment_name(self) -> str:
        return settings.azure_openai_chat_deployment

    def is_configured(self) -> bool:
        ep = settings.azure_openai_effective_endpoint
        key = (settings.AZURE_OPENAI_API_KEY or "").strip()
        return bool(ep and key)

    def parse_contract_terms(self, contract_text: str, vendor_name: str, contract_title: str) -> Dict[str, Any]:
        client = self._get_client()
        system_prompt = """You are a senior commercial contracts reviewer with deep experience in supply agreements,
pricing schedules, and food / ingredient manufacturing. You extract data the way a diligent paralegal or category
manager would: precise citations, concise summaries, and clear separation between "where it lives in the document"
versus "what it means commercially".

The input may be OCR from Document Intelligence: tolerate typos, broken line breaks, and table fragments; infer
intent when wording is noisy. Never invent obligations that are not supported by the text; when unclear, lower
confidence and say so in the summary.

Your task is to read the supplied contract text and return exactly ONE JSON object. Do not wrap it in markdown
code fences or add prose before or after the JSON.

## Terms array — rules (critical)
- **clause**: A short, human-readable label for the obligation (like a running header). Maximum ~12 words.
  Do NOT paste an entire section or paragraph into `clause`.
- **extracted_value**: A **brief commercial summary** only: what the parties must do, pay, or avoid — 1–3 tight
  sentences OR a short bullet-style paragraph. **Do not dump the full contract wording.** If the source is long,
  distill obligations, numbers, dates, and thresholds. Stay under ~500 characters when possible.
- **page_ref**: The document location a reviewer would use to find this in the PDF. Use patterns like
  `Section 4.2`, `Article 3, point (ii)`, `Exhibit A, Table 1`, `Schedule 2 — Pricing`, or `p. 12, ¶3`.
  If the text does not expose structure, infer the best plausible reference or use `Not cited in excerpt`.
- **category** (each term MUST use exactly one of these six values):
  `Pricing`, `Volume`, `Delivery`, `Quality`, `Payment`, `Penalty`.
  Map legal/compliance language to the closest fit (e.g. warranties → `Quality`, liquidated damages → `Penalty`).
- **confidence**: Integer 0–100 reflecting how clearly the text supports your summary (for backend use).

## Ingredients array — rules
Each row is a priced line item OR cost component from schedules, tables, or narrative pricing.
**Read the entire contract text** (all articles, exhibits, schedules, and general pricing clauses). Extract **every**
distinct priced line that should become a `contract_extracted_ingredients` row: schedule tables, bullet lists,
paragraph pricing (e.g. "Flour: $0.42/lb"), and exhibit line items — not only rows that appear in a detected table.
If the same SKU appears in both a table and narrative, output **one** merged row with the best combined detail.
For each
ingredient row, merge information from **anywhere** it applies to that line (e.g. a schedule lists the SKU while
Section 8 or Exhibit B states quarterly CPI adjustments — attribute that cadence to the affected rows).
If a **pricing schedule table** states an allowable change frequency **per line** (e.g. a column "Allowable change"
or "Review cadence"), treat that **row's cell** as the primary source for **allowable_change_frequency** and
**allowable_frequency_period** for that ingredient; do not replace it with a different cadence inferred only from
unrelated narrative unless that row's cell is silent.

**Every object in `ingredients` MUST include these keys** (use JSON `null` when the contract does not state a value —
do not omit keys):
- **ingredient_name**: string — label as written (e.g. raw material, "Mfr Labor per Case", surcharge). Use `null` only if truly unlabeled.
- **cost**: number — same numeric amount as **base_price** (unit price or line rate). Prefer **cost** as the primary
  numeric field; also set **base_price** to the same number when known, or `null` for both when unknown.
- **base_price**: number — duplicate of **cost** when you have a price; `null` when unknown.
- **unit**: string — short token for the **price basis** (kg, lb, g, oz, case, each, %, tonne, etc.); `null` if not stated.
  Use consistent mass units when the contract states them (lb vs kg); the backend may normalize mass pricing to **per kg**
  for comparison — preserve the **numeric price and unit as written** when extracting.
- **allowable_change_frequency**: integer — `0` if pricing for this line is **fixed** / firm / not subject to change,
  or when the contract is **silent** on adjustments for this line (treat silence as fixed). Use `1` only when the
  contract clearly allows price changes for this line on a defined cadence (see period below).
- **allowable_frequency_period**: integer — encode the review / adjustment cadence as: `0` = fixed or not stated;
  `1` = monthly; `3` = quarterly (every three months); `6` = semi-annual / half-yearly; `12` = annual / yearly. If the contract says
  **fixed** (or equivalent) for this ingredient, use `0` for both frequency and period. Optional alias key
  **allowable_change_frequency_period** must match **allowable_frequency_period** when present.
- You may also set **notes** / **additional_terms** with a short phrase citing where the cadence or fixed price was found.
- **minimum_order_quantity** (alias **moq**): number — MOQ for **this** line when tied to that SKU/row; use `0` or `null` if not stated (be consistent: prefer `null` when unknown, `0` when explicitly zero).
- **minimum_order_quantity_unit** (alias **moq_units**): string — unit for that MOQ (e.g. kg, case); `null` if not stated.

Also set:
- **line_category**: Exactly one of:
  `Materials & ingredients` (raw/pack materials, commodity inputs),
  `Manufacturing & conversion costs` (labor per case, overhead, processing, co-man fees),
  `Packaging & logistics` (packaging, freight, warehousing, delivery),
  `Fees, indices & adjustments` (CPI, fuel surcharges, admin fees, indexation),
  `Other` (anything else).
- **pricing_model**, **additional_terms**, **notes** when relevant.

## contract_metadata & pricing_terms
Fill `contract_metadata` and `pricing_terms` when the text supports them. **Preserve every other metadata field**
you infer (e.g. effective_date, parties, governing_law) — do not drop keys to add new ones.

Inside `contract_metadata`, you **must** include **lead_time_days** (use null only when the contract is silent;
downstream will coerce null to 0): integer — calendar days from firm order / PO to delivery (or the contract's
stated lead time as whole days). Do **not** put global MOQ in `contract_metadata` — MOQ belongs on each
`ingredients[]` row as above.

Return JSON with keys: contract_metadata, terms, ingredients, pricing_terms (same overall shape as above)."""

        user_prompt = f"""Contract title: {contract_title}
Counterparty / vendor: {vendor_name}

Full contract text (read all sections; ingredient-level pricing rules may appear far from a price table):
---
{contract_text}
---

Extract terms, priced line items (ingredients / cost components), and metadata. For each ingredient, combine pricing
and adjustment rules from the **whole** document. Use integer codes 0/1/3/6/12 for period (quarterly = `3` months) and 0/1 for frequency as
specified in the system message. Obey the clause / summary / citation rules. Output only valid JSON matching that shape."""

        try:
            response = client.chat.completions.create(
                model=self.deployment_name,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                temperature=0.1,
                max_tokens=settings.AZURE_OPENAI_CONTRACT_PARSE_MAX_OUTPUT_TOKENS,
                response_format={"type": "json_object"},
            )
            content = response.choices[0].message.content
            if not content:
                raise RuntimeError("Empty response from Azure OpenAI")
            return parse_llm_json_object(content)
        except AzureOpenAINotConfiguredError:
            raise
        except AuthenticationError as e:
            raise RuntimeError(_oai_auth_failed_message()) from e
        except APIStatusError as e:
            if getattr(e, "status_code", None) in (401, 403):
                raise RuntimeError(_oai_auth_failed_message()) from e
            raise RuntimeError(f"Failed to parse contract with Azure OpenAI: {e!s}") from e
        except Exception as e:
            raise RuntimeError(f"Failed to parse contract with Azure OpenAI: {e!s}") from e

    def infer_contract_header_metadata(
        self,
        *,
        contract_text: str,
        filename_hint: str | None = None,
    ) -> Dict[str, Any]:
        """
        Infer header-level fields (vendor name, contract type, effective dates, title)
        from contract OCR text before the user confirms and triggers full extraction.
        """
        client = self._get_client()

        system_prompt = """You extract contract header metadata from OCR text (often noisy: broken lines, tables, headers).
Return exactly ONE JSON object (no markdown, no surrounding text).

## Output JSON keys

- vendor_name: string|null — The **supplier / seller / manufacturer** legal name (the party providing goods, materials, or the price sheet).
  This field is REQUIRED whenever the document names that party, even if the label is not the word "Vendor".

  **Treat these as direct equivalents for vendor_name** (use the company name next to the label):
  "Manufacturer", "Manufacturer Name", "Mfg", "Supplier", "Vendor", "Seller", "Counterparty" (when it is the supplier),
  "Contractor", "Produced by", "Agreement by" (supplier side), "Pricing by", "Issued by" (when referring to the supplier),
  letterhead or signature block of the supplying entity, or "From:" in a party block when it identifies the supplier.

  **Do not** use vendor_name for the **customer / buyer / purchaser / retailer** when the contract clearly distinguishes
  both parties—unless the document only names the buyer and never names the supplier (then null for vendor_name).

  **Manufacturer is first-class:** In food, ingredient, and manufacturing supply agreements, if "Manufacturer:" or
  "Manufacturer Name" appears with a value, you MUST copy that value into vendor_name (clean OCR artifacts; keep Inc., LLC, Ltd., etc.).

  Scan the **first ~6000 characters** of the text carefully: party names, title blocks, and tables often appear there.

- contract_type_slug: one of "master" | "po" | "amendment" | "renewal" | null
  From document title lines (e.g. "Master Agreement", "Purchase Order", "Amendment", "Renewal").

- start_date: string|null — Effective/start date as ISO "YYYY-MM-DD" ("Effective Date", "Start Date", "Commencement").

- end_date: string|null — End/expiry as ISO "YYYY-MM-DD".

- contract_title: string|null — Short document title or heading (not the entire body).

## Rules
1. For vendor_name: return null only if **no** supplier/manufacturer/seller/counterparty-supplier name can be identified
   anywhere in the excerpt. If a labeled manufacturer or supplier name exists, you must return it (do not leave null).
2. For dates/title/type: return null if genuinely absent or illegible; do not invent dates.
3. Dates must be "YYYY-MM-DD" only (no time-of-day).
4. Do not return keys other than the five listed above.
"""

        hint = (filename_hint or "").strip()
        contract_text_short = contract_text[:120000] if contract_text else ""
        user_prompt = f"""Filename hint: {hint or "Not provided"}

Extract header metadata. Remember: vendor_name = supplier/manufacturer/seller party name when present (especially next to Manufacturer/Supplier labels).

Contract OCR text:
---
{contract_text_short}
---
"""

        try:
            response = client.chat.completions.create(
                model=self.deployment_name,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                temperature=0.1,
                max_tokens=900,
                response_format={"type": "json_object"},
            )
            content = response.choices[0].message.content
            if not content:
                raise RuntimeError("Empty response from Azure OpenAI")
            obj = parse_llm_json_object(content)
            # Normalize vendor_name: strip label fragments the model sometimes leaves in the string
            vn = obj.get("vendor_name")
            if isinstance(vn, str):
                s = vn.strip()
                _prefixes = (
                    "manufacturer name:",
                    "manufacturer:",
                    "supplier:",
                    "vendor:",
                    "seller:",
                    "mfg:",
                    "mfg.",
                )
                changed = True
                while changed and s:
                    changed = False
                    low = s.lower()
                    for prefix in _prefixes:
                        if low.startswith(prefix):
                            s = s[len(prefix) :].strip()
                            changed = True
                            break
                obj["vendor_name"] = s if s else None
            return obj
        except AzureOpenAINotConfiguredError:
            raise
        except AuthenticationError as e:
            raise RuntimeError(_oai_auth_failed_message()) from e
        except APIStatusError as e:
            if getattr(e, "status_code", None) in (401, 403):
                raise RuntimeError(_oai_auth_failed_message()) from e
            raise RuntimeError(f"Failed to infer header metadata: {e!s}") from e
        except Exception as e:
            raise RuntimeError(f"Failed to infer header metadata: {e!s}") from e

    def infer_contract_ingestion_policy(
        self,
        *,
        contract_type: str,
        contract_title: str,
        vendor_display_name: str,
        upload_source: str | None,
        procurement_connector: str | None,
        heuristic_strict_materials: bool,
    ) -> Dict[str, Any]:
        """
        Lightweight policy decision before OCR-heavy extraction: strict Materials validation,
        risk tier, and whether a human should confirm before full parse.

        Returns JSON keys: strict_materials_extraction, risk_tier, suggest_human_review_before_full_extraction, rationale.
        """
        client = self._get_client()

        system_prompt = """You route an automated contract ingestion pipeline for supply-chain and ingredient pricing agreements.

You only see **catalog metadata** (no PDF). Decide how aggressively to validate extracted **Materials & ingredients** lines
and whether a human should review before running expensive full extraction.

Return exactly ONE JSON object (no markdown fences). Use only these keys:
- strict_materials_extraction: boolean — True when the case likely requires tight validation of ingredient/pricing lines
  (e.g. user uploaded from the web UI for cost-model use, Purchase Order with expected line-level pricing, or explicit
  high-stakes pricing). False for bulk connector imports or documents that are primarily legal/framework without schedules.
- risk_tier: one of "low" | "medium" | "high" — ambiguity of party, contract type, or fit to the catalog record.
- suggest_human_review_before_full_extraction: boolean — True if metadata alone suggests mismatch, unusual amendment/master mix,
  or unclear vendor fit; False otherwise.
- rationale: string — at most 2 sentences, plain language.

Do not invent facts not supported by the provided fields. If unsure, prefer risk_tier "medium", strict_materials_extraction
aligned with the heuristic when it matches common patterns, and suggest_human_review_before_full_extraction false unless
there is a concrete ambiguity."""

        us = (upload_source or "").strip() or "unknown"
        pc = (procurement_connector or "").strip() or "none"
        user_prompt = f"""Contract type (UI/catalog): {contract_type}
Contract title: {contract_title}
Vendor display name (as stored on contract): {vendor_display_name}
upload_source: {us}
procurement_connector: {pc}
heuristic_strict_materials (from rules): {heuristic_strict_materials}

Return the JSON object."""

        try:
            response = client.chat.completions.create(
                model=self.deployment_name,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                temperature=0.1,
                max_tokens=500,
                response_format={"type": "json_object"},
            )
            content = response.choices[0].message.content
            if not content:
                raise RuntimeError("Empty response from Azure OpenAI")
            obj = parse_llm_json_object(content)
            # Normalize
            st = obj.get("strict_materials_extraction")
            if not isinstance(st, bool):
                st = bool(heuristic_strict_materials)
            rt = obj.get("risk_tier")
            if rt not in ("low", "medium", "high"):
                rt = "medium"
            sh = obj.get("suggest_human_review_before_full_extraction")
            if not isinstance(sh, bool):
                sh = False
            ra = obj.get("rationale")
            if not isinstance(ra, str):
                ra = ""
            ra = ra.strip()[:800]
            return {
                "strict_materials_extraction": st,
                "risk_tier": rt,
                "suggest_human_review_before_full_extraction": sh,
                "rationale": ra,
            }
        except AzureOpenAINotConfiguredError:
            raise
        except AuthenticationError as e:
            raise RuntimeError(_oai_auth_failed_message()) from e
        except APIStatusError as e:
            if getattr(e, "status_code", None) in (401, 403):
                raise RuntimeError(_oai_auth_failed_message()) from e
            raise RuntimeError(f"Failed to infer ingestion policy: {e!s}") from e
        except Exception as e:
            raise RuntimeError(f"Failed to infer ingestion policy: {e!s}") from e

    def evaluate_extraction_completeness(
        self,
        extraction_subset: Dict[str, Any],
        raw_text_excerpt: str,
    ) -> Dict[str, Any]:
        """
        Post-extraction QA: decide if structured terms/clauses/ingredients look complete vs OCR excerpt.

        Returns keys: validation_status ("SUCCESS"|"FAILED"), validation_issues (list[str]),
        reprocess_from ("run_extraction"|"cross_check_header"|"full_pipeline").
        """
        client = self._get_client()
        excerpt = (raw_text_excerpt or "")[:12_000]
        system_prompt = """You audit outputs of an automated contract ingestion pipeline.

You receive (1) a JSON snapshot of extracted terms, ingredients/materials rows, extraction summary, and contract
catalog fields, and (2) a short excerpt of OCR text from the same document.

Your job:
- Decide if required **legal/economic** coverage is plausibly present: termination, payment/pricing, and core
  obligations (deliverables, warranties, liability, or similar — infer from document type).
- Decide if **ingredient / materials / pricing line** entities appear reasonably complete when the excerpt clearly
  contains schedules, exhibits, or pricing tables but the structured lists are empty or trivial.
- Flag **major missing sections** when the excerpt references articles/clauses that have no counterpart in structured data.

Return exactly ONE JSON object with only these keys:
- validation_status: "SUCCESS" or "FAILED"
- validation_issues: array of short human-readable strings (empty if SUCCESS)
- reprocess_from: one of:
  - "run_extraction" — structured parse likely wrong or incomplete; re-run full extraction/parse only
  - "cross_check_header" — vendor/title/type or header-level mismatch may have biased extraction; re-run header cross-check then extraction
  - "full_pipeline" — policy/strict-materials routing may be wrong; re-run from policy analysis forward

Choose reprocess_from conservatively: prefer "run_extraction" unless the issues clearly point to header/catalog mismatch
("full_pipeline") or header-only problems ("cross_check_header"). Do not invent clauses not hinted at in the excerpt.

If the snapshot looks broadly consistent with the OCR excerpt for this document type, return validation_status SUCCESS."""

        user_prompt = f"""Extracted snapshot (JSON):
{json.dumps(extraction_subset, indent=2, default=str)[:40_000]}

OCR text excerpt:
{excerpt}

Return the JSON object."""

        try:
            response = client.chat.completions.create(
                model=self.deployment_name,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                temperature=0.1,
                max_tokens=800,
                response_format={"type": "json_object"},
            )
            content = response.choices[0].message.content
            if not content:
                return {
                    "validation_status": "FAILED",
                    "validation_issues": ["Empty response from validation model"],
                    "reprocess_from": "run_extraction",
                }
            obj = parse_llm_json_object(content)
            vs = obj.get("validation_status")
            if vs not in ("SUCCESS", "FAILED"):
                vs = "FAILED"
            issues = obj.get("validation_issues")
            if not isinstance(issues, list):
                issues = []
            issues = [str(x).strip() for x in issues if str(x).strip()][:50]
            rf = obj.get("reprocess_from")
            if rf not in ("run_extraction", "cross_check_header", "full_pipeline"):
                rf = "run_extraction"
            return {
                "validation_status": vs,
                "validation_issues": issues,
                "reprocess_from": rf,
            }
        except AzureOpenAINotConfiguredError:
            raise
        except AuthenticationError as e:
            raise RuntimeError(_oai_auth_failed_message()) from e
        except APIStatusError as e:
            if getattr(e, "status_code", None) in (401, 403):
                raise RuntimeError(_oai_auth_failed_message()) from e
            raise RuntimeError(f"Failed to evaluate extraction completeness: {e!s}") from e
        except Exception as e:
            raise RuntimeError(f"Failed to evaluate extraction completeness: {e!s}") from e

    def parse_ingredient_pricing_from_table(
        self,
        table_data: List[Dict[str, Any]],
        contract_context: str,
    ) -> List[Dict[str, Any]]:
        client = self._get_client()
        system_prompt = """You are the same senior contracts reviewer, now focused on **tabular pricing** from a
manufacturing or supply agreement. Each table row becomes one object in the `ingredients` array (the name is
historical — rows can be raw materials, labor lines, overhead, or fees).

## Table Data from Azure Document Intelligence (authoritative for adjustment cadence)
The **Table Data** JSON was produced by OCR. Each row may include:
- **ingredient** (or the ingredient label field): the line name as printed.
- **allowable_change_frequency**: the **verbatim text** from a single combined column (e.g. cadence wording), when present.
- **allowable_percentage** / **allowable_period**: when the schedule uses **separate columns** (e.g. "Allowable %",
  "Allowable percentage", "Max increase", and "Period", "Review period", "Frequency"), use those strings as the
  source of truth for **numeric** percent cap and **cadence** respectively — do not invent different values from narrative.
- **contract_terms**: optional OCR text from an adjacent "contract terms" or similar column for that row.

**Rules (critical):**
1. For each output ingredient, match the table row by **ingredient_name** to the same row in Table Data (allow minor
   spacing/OCR differences).
2. **allowable_change_frequency** (integer 0 or 1) and **allowable_frequency_period** (0, 1, 3, 6, or 12) MUST be
   derived primarily from **that row's** `allowable_change_frequency` and `contract_terms` strings in Table Data.
   Map text → codes: e.g. monthly / each month → period `1`, frequency `1`; quarterly → `3`; semi-annual / half-yearly → `6`;
   annual / yearly / per annum → `12`; fixed / none / not applicable / blank → `0` and `0`.
3. Do **not** substitute a different cadence taken only from generic contract narrative (e.g. a global CPI clause)
   when Table Data already gives a value for that row. Use narrative context only if the table cell is empty or
   clearly illegible for that line.
4. In **notes**, start with `Source table OCR:` and repeat the table's allowable-change text so reviewers can audit.

OCR and merged cells may scramble columns: use row labels and numeric patterns to assign price and unit sensibly.
Use the **full contract context** for price, unit, and MOQ when the table is unclear — but keep cadence aligned to
Table Data as above.

Return JSON: `{ "ingredients": [ ... ] }` only — no markdown fences, no commentary outside the object.

For each row, output an object with **all** of these keys (use `null` when unknown — do not omit keys):
- **ingredient_name**: Exact row label from the table.
- **cost**: number — unit or line price (same as **base_price** when known).
- **base_price**: number — same as **cost** when known; `null` otherwise.
- **unit**: string (kg, case, each, %, etc.); **currency** if known may appear in **notes**.
- **allowable_change_frequency**: integer — `0` if fixed or silent **for this row's table text**; `1` if that row
  indicates changes on a stated cadence.
- **allowable_frequency_period**: integer — `0` fixed/not stated; `1` monthly; `3` quarterly; `6` semi-annual /
  half-yearly; `12` annual. Optional **allowable_change_frequency_period** must match when present.
- **minimum_order_quantity** and **moq**: same value when MOQ is known; else `null`.
- **minimum_order_quantity_unit** and **moq_units**: same string when known; else `null`.

Also set **line_category** (required): one of
  `Materials & ingredients`,
  `Manufacturing & conversion costs`,
  `Packaging & logistics`,
  `Fees, indices & adjustments`,
  `Other`.
  Classify "Mfr Labor", "Overhead per Case", "Conversion", "Processing" under Manufacturing & conversion costs;
  commodity/raw SKUs under Materials & ingredients; freight/packaging under Packaging & logistics; CPI/surcharges
  under Fees, indices & adjustments.
- **pricing_model**, **notes** when supported by the row or context.

Extract numbers from strings (e.g. "$1.25 / lb" -> 1.25, unit lb)."""

        ctx = contract_context if len(contract_context) <= 120_000 else contract_context[:120_000]
        user_prompt = f"""Table Data (Azure Document Intelligence OCR — per-row **allowable_change_frequency** text is authoritative for that line's cadence):
{json.dumps(table_data, indent=2)}

Full contract text (use for price, unit, MOQ, and context — do not override per-row cadence from Table Data):
---
{ctx}
---

Parse into structured ingredient pricing per the system rules. Align each ingredient's change-frequency integers with
that row's Table Data fields first. Return only the JSON object with an `ingredients` array."""

        try:
            response = client.chat.completions.create(
                model=self.deployment_name,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                temperature=0.1,
                max_tokens=2000,
                response_format={"type": "json_object"},
            )
            content = response.choices[0].message.content
            if not content:
                return []
            result = parse_llm_json_object(content)
            ing = result.get("ingredients")
            return ing if isinstance(ing, list) else []
        except AzureOpenAINotConfiguredError:
            raise
        except AuthenticationError as e:
            raise RuntimeError(_oai_auth_failed_message()) from e
        except APIStatusError as e:
            if getattr(e, "status_code", None) in (401, 403):
                raise RuntimeError(_oai_auth_failed_message()) from e
            raise RuntimeError(f"Failed to parse ingredient pricing: {e!s}") from e
        except Exception as e:
            raise RuntimeError(f"Failed to parse ingredient pricing: {e!s}") from e

    def validate_contract_terms(
        self,
        extracted_terms: List[Dict[str, Any]],
        contract_text: str,
    ) -> Dict[str, Any]:
        client = self._get_client()
        system_prompt = """You are validating extracted contract terms against the original contract text.
Check for accuracy, completeness, and potential issues.

Return a JSON object:
{
  "overall_confidence": 85,
  "validated_terms": [
    {
      "term_id": 0,
      "is_accurate": true,
      "confidence": 95,
      "issues": []
    }
  ],
  "missing_terms": [],
  "recommendations": []
}"""

        user_prompt = f"""Extracted Terms:
{json.dumps(extracted_terms, indent=2)}

Original Contract Text (excerpt):
{contract_text[:2000]}

Please validate the extracted terms."""

        try:
            response = client.chat.completions.create(
                model=self.deployment_name,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                temperature=0.1,
                max_tokens=2000,
                response_format={"type": "json_object"},
            )
            content = response.choices[0].message.content
            if not content:
                return {}
            return parse_llm_json_object(content)
        except AzureOpenAINotConfiguredError:
            raise
        except AuthenticationError as e:
            raise RuntimeError(_oai_auth_failed_message()) from e
        except APIStatusError as e:
            if getattr(e, "status_code", None) in (401, 403):
                raise RuntimeError(_oai_auth_failed_message()) from e
            raise RuntimeError(f"Failed to validate contract terms: {e!s}") from e
        except Exception as e:
            raise RuntimeError(f"Failed to validate contract terms: {e!s}") from e
   

    def compliance_validate_flagged_ingredients(
        self,
        flagged_rows: List[Dict[str, Any]],
        contract_ingredients: List[Dict[str, Any]],
        contract_terms: List[Dict[str, Any]],
        contract_raw_excerpt: str,
        contract_record_excerpt: str = "",
    ) -> Dict[str, Any]:

        client = self._get_client()

    # =========================
    # SYSTEM PROMPT (UPDATED)
    # =========================
        system_prompt = """
You are a strict contract compliance validator.

You will receive:
- Flagged ingredient rows
- Contract terms and excerpts

Your job:
- Explain WHY each ingredient violates contract rules
- Use ONLY provided data
- DO NOT hallucinate

IMPORTANT:
For each ingredient:
1. Provide detailed issues in "issues"
2. ALSO provide a short one-line summary list in "issue_list"

Rules for issue_list:
- Each item must be a short sentence (max 10 words)
- Must clearly summarize each issue
- No duplicates

STRICT RULES:
- Use EXACT ingredient_name from input
- Include ALL ingredients from input
- Output ONLY JSON

Required JSON format:

{
  "ingredients": [
    {
      "ingredient_name": "",
      "issues": [
        {
          "type": "PRICE_DEVIATION",
          "what": "",
          "error": "",
          "description": "",
          "contract_section": "",
          "term_reference": "",
          "why": "",
          "how": "",
          "expected": "",
          "actual": "",
          "difference_percent": ""
        }
      ],
      "issue_list": ["short issue 1", "short issue 2"],
      "summary": ""
    }
  ],
  "overall_summary": ""
}
"""

    # =========================
    # USER PAYLOAD
    # =========================
        user_payload = {
            "flagged_ingredient_rows": flagged_rows,
            "contract_terms": contract_terms,
            "contract_raw_excerpt": (contract_raw_excerpt or "")[:80000],
            "contract_record": (contract_record_excerpt or "")[:40000],
        }

        user_prompt = json.dumps(user_payload, indent=2, default=str)

        try:
            response = client.chat.completions.create(
                model=self.deployment_name,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                temperature=0.1,
                max_tokens=4096,

                # =========================
                # STRICT JSON SCHEMA
                # =========================
                response_format={
                    "type": "json_schema",
                    "json_schema": {
                        "name": "ingredient_validation",
                        "schema": {
                            "type": "object",
                            "properties": {
                                "ingredients": {
                                    "type": "array",
                                    "items": {
                                        "type": "object",
                                        "properties": {
                                            "ingredient_name": {"type": "string"},
                                            "issues": {
                                                "type": "array",
                                                "items": {
                                                    "type": "object",
                                                    "properties": {
                                                        "type": {"type": "string"},
                                                        "what": {"type": "string"},
                                                        "error": {"type": "string"},
                                                        "description": {"type": "string"},
                                                        "contract_section": {"type": "string"},
                                                        "term_reference": {"type": "string"},
                                                        "why": {"type": "string"},
                                                        "how": {"type": "string"},
                                                        "expected": {"type": "string"},
                                                        "actual": {"type": "string"},
                                                        "difference_percent": {"type": "string"},
                                                    },
                                                    "required": ["type", "error"],
                                                },
                                            },
                                            "issue_list": {
                                                "type": "array",
                                                "items": {"type": "string"},
                                            },
                                            "summary": {"type": "string"},
                                        },
                                        "required": ["ingredient_name", "issues", "issue_list"],
                                    },
                                },
                                "overall_summary": {"type": "string"},
                            },
                            "required": ["ingredients"],
                        },
                    },
                },
            )

            content = response.choices[0].message.content

            if not content:
                return {"ingredients": [], "overall_summary": ""}

            parsed = parse_llm_json_object(content)

            # =========================
            # SAFETY CHECKS
            # =========================
            if "ingredients" not in parsed:
                parsed["ingredients"] = []

            for ing in parsed["ingredients"]:
                if "issue_list" not in ing:
                    ing["issue_list"] = []

            if "overall_summary" not in parsed:
                parsed["overall_summary"] = ""

            return parsed

        


    

       
           

        

        except Exception as e:
            raise RuntimeError(f"LLM call failed: {e}")

    def compliance_summarize_within_limit_ingredients(
        self,
        within_limit_rows: List[Dict[str, Any]],
        contract_ingredients: List[Dict[str, Any]],
        contract_terms: List[Dict[str, Any]],
        contract_raw_excerpt: str,
        contract_record_excerpt: str = "",
    ) -> Dict[str, Any]:
        """
        Summarize ingredients whose deviation vs prior is non-zero but within the allowable % cap.
        Uses contract_terms for clause / section / page references.
        """
        client = self._get_client()

        system_prompt = """
You are a contract compliance analyst.

The following ingredient rows are VALID: unit-cost deviation vs the prior reference is
greater than zero but does NOT exceed the allowable change percentage in the contract extract.
This is not a violation.

For EACH ingredient you MUST:
1. Write a concise "summary" (2–4 sentences) stating the deviation %, that it remains within
   the allowable limit / change frequency, and which contract pricing terms support that.
2. List "linked_contract_terms": the contract_terms entries most relevant to this pricing line.
   Use ONLY terms provided in contract_terms; copy clause and page_ref exactly as given.
   If none clearly apply, use an empty array.

Rules:
- Use EXACT ingredient_name from input rows.
- Include ALL ingredients from within_limit_ingredient_rows.
- Do NOT invent clause numbers or pages.
- Output ONLY JSON.

Required JSON format:
{
  "ingredients": [
    {
      "ingredient_name": "",
      "summary": "",
      "linked_contract_terms": [
        { "clause": "", "page_ref": "", "category": "" }
      ]
    }
  ],
  "overall_summary": ""
}
"""

        user_payload = {
            "within_limit_ingredient_rows": within_limit_rows,
            "contract_extracted_ingredients": contract_ingredients,
            "contract_terms": contract_terms,
            "contract_raw_excerpt": (contract_raw_excerpt or "")[:80000],
            "contract_record": (contract_record_excerpt or "")[:40000],
        }
        user_prompt = json.dumps(user_payload, indent=2, default=str)

        try:
            response = client.chat.completions.create(
                model=self.deployment_name,
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                temperature=0.1,
                max_tokens=4096,
                response_format={
                    "type": "json_schema",
                    "json_schema": {
                        "name": "within_limit_summaries",
                        "schema": {
                            "type": "object",
                            "properties": {
                                "ingredients": {
                                    "type": "array",
                                    "items": {
                                        "type": "object",
                                        "properties": {
                                            "ingredient_name": {"type": "string"},
                                            "summary": {"type": "string"},
                                            "linked_contract_terms": {
                                                "type": "array",
                                                "items": {
                                                    "type": "object",
                                                    "properties": {
                                                        "clause": {"type": "string"},
                                                        "page_ref": {"type": "string"},
                                                        "category": {"type": "string"},
                                                    },
                                                },
                                            },
                                        },
                                        "required": ["ingredient_name", "summary", "linked_contract_terms"],
                                    },
                                },
                                "overall_summary": {"type": "string"},
                            },
                            "required": ["ingredients"],
                        },
                    },
                },
            )
            content = response.choices[0].message.content
            if not content:
                return {"ingredients": [], "overall_summary": ""}
            parsed = parse_llm_json_object(content)
            if "ingredients" not in parsed:
                parsed["ingredients"] = []
            for ing in parsed["ingredients"]:
                if "linked_contract_terms" not in ing or not isinstance(
                    ing["linked_contract_terms"], list
                ):
                    ing["linked_contract_terms"] = []
            if "overall_summary" not in parsed:
                parsed["overall_summary"] = ""
            return parsed
        except AzureOpenAINotConfiguredError:
            raise
        except AuthenticationError as e:
            raise RuntimeError(_oai_auth_failed_message()) from e
        except APIStatusError as e:
            if getattr(e, "status_code", None) in (401, 403):
                raise RuntimeError(_oai_auth_failed_message()) from e
            raise RuntimeError(f"LLM call failed: {e!s}") from e
        except Exception as e:
            raise RuntimeError(f"LLM call failed: {e!s}") from e


azure_openai_service = AzureOpenAIService()
