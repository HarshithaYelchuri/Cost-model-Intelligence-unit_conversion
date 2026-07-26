import { useState, useEffect, useMemo } from "react";
import { useParams, useNavigate } from "react-router";
import { Eye, CheckCircle, Loader2, AlertTriangle } from "lucide-react";
import {
  Breadcrumbs,
  Card,
  StatusBadge,
  ConfidenceBadge,
  Button,
  TabNav,
  DataTable,
  formatCurrency,
  formatDate,
} from "../components/ui-shared";
import {
  fetchContractById,
  fetchContractTerms,
  fetchContractExtractedIngredients,
  resumeContractAgent,
  type ContractResponse,
  type ContractTermResponse,
  type ExtractedIngredientApiRow,
} from "../api/apiClient";
import { toast } from "sonner";
import { ContractAgentPipelineProgress } from "../components/contract/ContractAgentPipelineProgress";
import {
  agentPipelinePhaseToStepIndex,
  getExtractionPollState,
} from "../utils/contractAgentPipeline";
import { countMaterialsIngredientsLineItems } from "../utils/extractedIngredientSections";

/** Agent graph paused for HITL before full extraction (PDF stored; terms not written yet). */
function isAgentHitlPaused(c: ContractResponse): boolean {
  if (c.status !== "Pending Review") return false;
  const h = c.contract_metadata?.agent_hitl;
  return !!h && typeof h === "object";
}

export function ContractDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [contract, setContract] = useState<ContractResponse | null>(null);
  const [terms, setTerms] = useState<ContractTermResponse[]>([]);
  const [extractedIngredients, setExtractedIngredients] = useState<
    ExtractedIngredientApiRow[]
  >([]);
  const [extractedIngredientsLoading, setExtractedIngredientsLoading] =
    useState(true);
  const [tab, setTab] = useState("details");
  const [resumingAgent, setResumingAgent] = useState(false);

  useEffect(() => {
    if (!id) {
      setExtractedIngredientsLoading(false);
      return;
    }
    setExtractedIngredientsLoading(true);
    fetchContractById(id).then(setContract);
    fetchContractTerms(id).then(setTerms);
    fetchContractExtractedIngredients(id)
      .then(setExtractedIngredients)
      .catch(() => setExtractedIngredients([]))
      .finally(() => setExtractedIngredientsLoading(false));
  }, [id]);

  /** While extraction runs asynchronously on the server, poll so the UI updates without a manual refresh. */
  useEffect(() => {
    if (!id || contract?.status !== "AI Processing") return;
    let cancelled = false;
    const tick = async () => {
      const c = await fetchContractById(id);
      if (!c || cancelled) return;
      if (c.status !== "AI Processing") {
        const [tms, ing] = await Promise.all([
          fetchContractTerms(id),
          fetchContractExtractedIngredients(id).catch(() => []),
        ]);
        if (!cancelled) {
          setTerms(tms);
          setExtractedIngredients(ing);
          setExtractedIngredientsLoading(false);
        }
      }
      if (!cancelled) setContract(c);
    };
    void tick();
    const interval = setInterval(() => void tick(), 2000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [id, contract?.status]);

  const materialsIngredientsCount = useMemo(
    () => countMaterialsIngredientsLineItems(extractedIngredients),
    [extractedIngredients]
  );

  if (!contract)
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground">
        Loading...
      </div>
    );

  const productsDisplayCount =
    contract.product_count > 0
      ? contract.product_count
      : (contract.vendor_product_count ?? 0);

  const isArchived = contract.is_archived === true;
  const archivedReviewTooltip =
    "This contract is archived. You cannot review or edit terms.";

  const hitlPaused = !isArchived && isAgentHitlPaused(contract);
  const hitlPayload = contract.contract_metadata?.agent_hitl as
    | Record<string, unknown>
    | undefined;
  const llmPolicy = contract.contract_metadata?.agent_llm_policy as
    | Record<string, unknown>
    | undefined;
  const ccWarnings = contract.contract_metadata?.agent_cross_check_warnings;
  const ccWarnList = Array.isArray(ccWarnings)
    ? (ccWarnings as string[])
    : [];

  const handleResumeAgentExtraction = async () => {
    if (!id || !hitlPaused) return;
    setResumingAgent(true);
    try {
      await resumeContractAgent(id, {});
      toast.success("Resuming extraction", {
        description:
          "The API queued full parsing; OCR and LLM work run in a background worker. This page updates automatically.",
      });
      const start = Date.now();
      const max = 30 * 60 * 1000;
      while (Date.now() - start < max) {
        const c = await fetchContractById(id);
        if (!c) break;
        setContract(c);
        const st = getExtractionPollState(c);
        if (st === "failed") {
          const msg =
            typeof c.contract_metadata?.agent_pipeline_error === "string"
              ? c.contract_metadata.agent_pipeline_error
              : "Extraction failed";
          toast.error(msg);
          break;
        }
        if (st === "hitl_pending") {
          toast.info("Paused for review again", {
            description: "Adjust catalog fields if needed, then continue extraction.",
          });
          break;
        }
        if (st === "complete") {
          toast.success("Extraction complete");
          const [t, ing] = await Promise.all([
            fetchContractTerms(id),
            fetchContractExtractedIngredients(id).catch(() => []),
          ]);
          setTerms(t);
          setExtractedIngredients(ing);
          break;
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not resume extraction");
    } finally {
      setResumingAgent(false);
    }
  };

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between mb-4">
        <Breadcrumbs
          items={[
            { label: "Contracts", path: "/contracts" },
            { label: contract.title },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            variant="secondary"
            onClick={() => navigate(`/contracts/${id}/pdf`)}
          >
            <Eye className="w-4 h-4" /> View PDF
          </Button>
          {!isArchived ? (
            <Button
              variant="secondary"
              onClick={() => navigate(`/contracts/${id}/review`)}
            >
              <CheckCircle className="w-4 h-4" />
              Review & confirm
            </Button>
          ) : (
            <span className="relative inline-flex">
              <Button variant="secondary" disabled className="relative z-0">
                <CheckCircle className="w-4 h-4" />
                Review & confirm
              </Button>
              {/* Overlay: native tooltips often skip disabled buttons */}
              <span
                className="absolute inset-0 z-[1] cursor-not-allowed rounded-lg"
                title={archivedReviewTooltip}
                aria-label={archivedReviewTooltip}
              />
            </span>
          )}
        </div>
      </div>
      <TabNav
        tabs={[
          { key: "details", label: "Details" },
          {
            key: "terms",
            label: "Extracted Terms",
            count: terms?.length ?? 0,
          },
        ]}
        activeTab={tab}
        onChange={setTab}
      />

      {hitlPaused && (
        <div className="mb-4 p-4 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 text-amber-950 dark:text-amber-50 text-sm space-y-3">
          <div className="flex items-start gap-2">
            <AlertTriangle
              className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5"
              aria-hidden
            />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="font-semibold">Agent review required before extraction</p>
              <p className="text-amber-900/90 dark:text-amber-100/90">
                The ingestion agent paused (cross-check or LLM policy). The PDF is saved; terms and
                ingredients are not extracted yet. Confirm vendor and dates below, then continue.
              </p>
              {typeof hitlPayload?.llm_rationale === "string" &&
                hitlPayload.llm_rationale.trim() && (
                  <p className="text-amber-900/85 dark:text-amber-100/85 border-t border-amber-200/60 dark:border-amber-800/60 pt-2">
                    <span className="font-medium">Policy note: </span>
                    {hitlPayload.llm_rationale}
                  </p>
                )}
              {ccWarnList.length > 0 && (
                <ul className="list-disc pl-5 space-y-0.5 border-t border-amber-200/60 dark:border-amber-800/60 pt-2">
                  {ccWarnList.map((w, i) => (
                    <li key={`ccw-${i}`}>{w}</li>
                  ))}
                </ul>
              )}
              {llmPolicy && typeof llmPolicy.rationale === "string" && !hitlPayload?.llm_rationale && (
                <p className="text-amber-900/85 dark:text-amber-100/85 text-xs border-t border-amber-200/60 dark:border-amber-800/60 pt-2">
                  <span className="font-medium">LLM policy: </span>
                  {String(llmPolicy.rationale)}
                </p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() => void handleResumeAgentExtraction()}
              disabled={resumingAgent}
            >
              {resumingAgent ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> Resuming…
                </>
              ) : (
                "Continue extraction"
              )}
            </Button>
            <span className="text-xs text-amber-800/80 dark:text-amber-200/80">
              You can PATCH the contract first (vendor, dates) from{" "}
              <button
                type="button"
                className="underline font-medium text-foreground"
                onClick={() => navigate(`/contracts/${id}/edit`)}
              >
                Edit contract
              </button>{" "}
              if the catalog row is wrong.
            </span>
          </div>
        </div>
      )}

      {contract.status === "AI Processing" && (
        <div className="mb-4 space-y-2" role="status">
          <ContractAgentPipelineProgress
            activeStepIndex={agentPipelinePhaseToStepIndex(
              typeof contract.contract_metadata?.agent_pipeline_phase === "string"
                ? contract.contract_metadata.agent_pipeline_phase
                : undefined,
            )}
            hint="Extraction runs on the server in the background; this view refreshes every few seconds until terms and ingredients are ready."
            className="p-3"
          />
        </div>
      )}

      {contract.status === "On Hold" && !isArchived && (
        <div className="mb-4 p-4 rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-900/20 text-amber-950 dark:text-amber-100 text-sm">
          <strong>On hold</strong> — Materials & ingredients pricing could not be validated automatically.
          Review extracted lines, use <strong>Review & confirm</strong> to verify data, and re uploade the updated contract.
          Contract activation is blocked until this is resolved.
        </div>
      )}

      {tab === "details" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="p-5 lg:col-span-2">
            <h3
              className="text-foreground mb-4"
              style={{ fontSize: "0.9375rem" }}
            >
              Contract Information
            </h3>
            <div className="grid grid-cols-2 gap-4">
              {[
                ["Contract ID", contract.id],
                ["Vendor", contract.vendor_name],
                ["Type", contract.type],
                ["Value", formatCurrency(contract.total_value || 0)],
                ["Start Date", formatDate(contract.start_date)],
                ["End Date", formatDate(contract.end_date)],
                ["Products", productsDisplayCount],
                ["Uploaded By", contract.uploaded_by_name || 'System'],
                [
                  "Last Modified",
                  formatDate(contract.last_modified),
                ],
              ].map(([k, v], i) => (
                <div key={i}>
                  <div
                    className="text-muted-foreground"
                    style={{ fontSize: "0.6875rem" }}
                  >
                    {k}
                  </div>
                  <div
                    className="text-foreground"
                    style={{
                      fontSize: "0.8125rem",
                      fontWeight: 500,
                    }}
                  >
                    {v}
                  </div>
                </div>
              ))}
            </div>
          </Card>
          <div className="space-y-4">
            <Card className="p-5">
              <div className="flex items-center justify-between mb-3">
                <span
                  className="text-muted-foreground"
                  style={{ fontSize: "0.8125rem" }}
                >
                  Status
                </span>
                <StatusBadge status={contract.status} />
              </div>
              <div className="space-y-3">
                <div className="flex justify-between">
                  <span
                    className="text-muted-foreground"
                    style={{ fontSize: "0.8125rem" }}
                  >
                    Extracted Terms
                  </span>
                  <span
                    className="text-foreground"
                    style={{
                      fontSize: "0.8125rem",
                      fontWeight: 600,
                    }}
                  >
                    {contract.extracted_terms}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span
                    className="text-muted-foreground"
                    style={{ fontSize: "0.8125rem" }}
                  >
                    Raw Materials 
                  </span>
                  <span
                    className="text-foreground"
                    style={{
                      fontSize: "0.8125rem",
                      fontWeight: 600,
                    }}
                  >
                    {extractedIngredientsLoading ? (
                      <span
                        className="inline-block align-middle rounded bg-muted animate-pulse"
                        style={{ width: "1.75rem", height: "0.75rem" }}
                        aria-label="Loading count"
                      />
                    ) : (
                      materialsIngredientsCount
                    )}
                  </span>
                </div>
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === "terms" && (
        <DataTable
          columns={[
            { key: "clause", label: "Clause", sortable: true, width: "18%" },
            { key: "category", label: "Category", width: "14%" },
            {
              key: "extracted_value",
              label: "Extracted Value",
              width: "38%",
              render: (t: ContractTermResponse) => (
                <span style={{ fontWeight: 500 }}>
                  {t.extracted_value}
                </span>
              ),
            },
            {
              key: "page_ref",
              label: "Reference",
              width: "16%",
              render: (t: ContractTermResponse) => (
                <span
                  className="text-primary"
                  style={{ fontSize: "0.75rem" }}
                >
                  {t.page_ref || 'N/A'}
                </span>
              ),
            },
            {
              key: "status",
              label: "Status",
              width: "14%",
              render: (t: ContractTermResponse) => (
                <StatusBadge status={t.status} />
              ),
            },
          ]}
          data={terms ?? []}
        />
      )}

      {tab === "ingredients" && (
        <div className="space-y-4">
          {!isArchived && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-muted-foreground text-sm">
                Rows from AI extraction for this contract. Link or create ingredients from the full
                review screen.
              </p>
              <Button
                variant="secondary"
                onClick={() => navigate(`/contracts/${id}/review`)}
              >
                <CheckCircle className="w-4 h-4" /> HITL review
              </Button>
            </div>
          )}
          {extractedIngredients.length === 0 ? (
            <Card className="p-8 text-center text-muted-foreground text-sm">
              No extracted ingredients yet. After upload, pricing tables in the PDF are parsed into
              this list. Use <strong>Reprocess</strong> on the contracts list if the document was
              updated.
            </Card>
          ) : (
            <DataTable
              columns={[
                { key: "extracted_name", label: "Extracted name", sortable: true },
                {
                  key: "extracted_code",
                  label: "Code",
                  render: (r: ExtractedIngredientApiRow) => r.extracted_code || "—",
                },
                {
                  key: "extracted_price",
                  label: "Price",
                  render: (r: ExtractedIngredientApiRow) =>
                    r.extracted_price != null ? formatCurrency(r.extracted_price) : "—",
                },
                {
                  key: "extracted_unit",
                  label: "Unit",
                  render: (r: ExtractedIngredientApiRow) => r.extracted_unit || "—",
                },
                {
                  key: "minimum_order",
                  label: "MOQ",
                  render: (r: ExtractedIngredientApiRow) => {
                    const q = r.minimum_order_quantity;
                    const u = r.minimum_order_quantity_unit?.trim();
                    if (q === 0 && (!u || u === "0")) return "—";
                    return `${q} ${u && u !== "0" ? u : ""}`.trim();
                  },
                },
                {
                  key: "confidence",
                  label: "AI confidence",
                  render: (r: ExtractedIngredientApiRow) => (
                    <ConfidenceBadge value={r.confidence ?? 0} />
                  ),
                },
                {
                  key: "matched_ingredient_name",
                  label: "Matched to",
                  render: (r: ExtractedIngredientApiRow) =>
                    r.matched_ingredient_name || "—",
                },
                {
                  key: "status",
                  label: "Status",
                  render: (r: ExtractedIngredientApiRow) => (
                    <StatusBadge status={r.status} />
                  ),
                },
              ]}
              data={extractedIngredients}
            />
          )}
        </div>
      )}
    </div>
  );
}