import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import {
  Upload,
  FileText,
  Check,
  ChevronRight,
  ChevronLeft,
  X,
  UserCheck,
  Loader2,
} from "lucide-react";
import {
  Breadcrumbs,
  PageHeader,
  Card,
  Button,
  Select,
} from "../components/ui-shared";
import { motion } from "motion/react";
import {
  uploadContract,
  rawExtractContractHeader,
  syncProcurementContract,
  fetchVendors,
  fetchContractById,
  fetchContractPreview,
  type ContractPreviewResponse,
  type VendorResponse,
} from "../api/apiClient";
import { toast } from "sonner";
import { ContractImportModal } from "../components/contract-import/ContractImportModal";
import { CONTRACT_IMPORT_CONNECTORS } from "../components/contract-import/contractImportData";
import { ContractAgentPipelineProgress } from "../components/contract/ContractAgentPipelineProgress";
import {
  agentPipelinePhaseToStepIndex,
  getExtractionPollState,
  writePipelineSnapshot,
} from "../utils/contractAgentPipeline";

type ContractImportSourceType = "file_storage" | "procurement";
type ContractImportConnectorKey = "gdrive" | "onedrive" | "ariba" | "coupa";

const FILE_STORAGE_CONNECTOR_IDS = new Set(["google-drive", "onedrive"]);
const PROCUREMENT_CONNECTOR_IDS = new Set(["sap-ariba", "coupa"]);

const CONNECTOR_ID_TO_KEY: Record<string, ContractImportConnectorKey> = {
  "google-drive": "gdrive",
  onedrive: "onedrive",
  "sap-ariba": "ariba",
  coupa: "coupa",
};

const CONNECTOR_KEY_TO_ID: Record<ContractImportConnectorKey, string> = {
  gdrive: "google-drive",
  onedrive: "onedrive",
  ariba: "sap-ariba",
  coupa: "coupa",
};

const fileStorageConnectors = CONTRACT_IMPORT_CONNECTORS.filter((c) =>
  FILE_STORAGE_CONNECTOR_IDS.has(c.id)
);
const procurementConnectors = CONTRACT_IMPORT_CONNECTORS.filter((c) =>
  PROCUREMENT_CONNECTOR_IDS.has(c.id)
);

/** Maps step-1 values to API contract_type + display label */
function mapContractTypeToApi(slug: string): string {
  switch (slug) {
    case "master":
      return "Master Agreement";
    case "po":
      return "Purchase Order";
    case "amendment":
      return "Amendment";
    case "renewal":
      return "Renewal";
    default:
      return "Purchase Order";
  }
}
function defaultTitleFromFileName(name: string): string {
  return name.replace(/\.pdf$/i, "").replace(/_/g, " ").trim() || "Contract";
}

const EXTRACTION_POLL_MAX_MS = 30 * 60 * 1000;

/** Poll GET /contracts/{id} until backend pipeline finishes, or agent HITL pause (resume from contract page). */
async function waitForContractExtraction(
  contractId: string,
  source: "web" | "procurement",
  titleFallback: string,
  onStep: (stepIndex: number) => void,
): Promise<
  | { outcome: "preview"; preview: ContractPreviewResponse }
  | { outcome: "hitl"; contractId: string }
> {
  const start = Date.now();
  while (Date.now() - start < EXTRACTION_POLL_MAX_MS) {
    const c = await fetchContractById(contractId);
    if (!c) throw new Error("Contract not found");
    const meta = c.contract_metadata || {};
    const phase =
      typeof meta.agent_pipeline_phase === "string" ? meta.agent_pipeline_phase : "";
    const step = agentPipelinePhaseToStepIndex(phase);
    onStep(step);
    writePipelineSnapshot({
      updatedAt: Date.now(),
      source,
      activeStepIndex: step,
      status: phase === "failed" ? "error" : "running",
      contractId,
      contractTitle: titleFallback,
    });
    const state = getExtractionPollState(c);
    if (state === "failed") {
      const err =
        typeof meta.agent_pipeline_error === "string"
          ? meta.agent_pipeline_error
          : "Extraction failed";
      throw new Error(err);
    }
    if (state === "hitl_pending") {
      writePipelineSnapshot({
        updatedAt: Date.now(),
        source,
        activeStepIndex: step,
        status: "hitl",
        contractId,
        contractTitle: titleFallback,
        message:
          "Paused for agent review — open the contract to confirm details, then continue extraction.",
      });
      return { outcome: "hitl", contractId };
    }
    if (state === "complete") {
      const preview = await fetchContractPreview(contractId);
      if (!preview) throw new Error("Could not load contract preview");
      return { outcome: "preview", preview };
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("Timed out waiting for extraction to finish.");
}

const ASYNC_EXTRACTION_HINT =
  "The API accepts your file right away; OCR and AI run in a background worker. You can open this contract from the list — processing continues either way.";

export function ContractUploadPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [vendor, setVendor] = useState("");
  const [contractType, setContractType] = useState("");
  /** Shown in preview & sent as `title` — auto-filled from PDF name if left blank */
  const [contractTitle, setContractTitle] = useState("");
  /** ISO date strings YYYY-MM-DD — required on step 1, no defaults */
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [humanReview, setHumanReview] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [vendors, setVendors] = useState<VendorResponse[]>([]);
  const [uploading, setUploading] = useState(false);
  /** Upload HTTP vs polling extraction (async backend). */
  const [uploadPhase, setUploadPhase] = useState<"sending" | "extracting">("sending");
  const [rawExtracting, setRawExtracting] = useState(false);
  const [extractActionSuccess, setExtractActionSuccess] = useState(false);
  const [uploadActionSuccess, setUploadActionSuccess] = useState(false);
  const [headerExtracted, setHeaderExtracted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importInitialConnector, setImportInitialConnector] = useState<string | null>(null);
  const [selectedSourceType, setSelectedSourceType] =
    useState<ContractImportSourceType>("file_storage");
  const [selectedConnector, setSelectedConnector] =
    useState<ContractImportConnectorKey | null>(null);
  const [procurementSyncStatus, setProcurementSyncStatus] = useState<
    "idle" | "syncing" | "success"
  >("idle");
  /** Live Contract Agent step index (0–5) while upload/sync is in flight — for subtle on-page status. */
  const [agentPipelineStepIndex, setAgentPipelineStepIndex] = useState(0);
  /** One key per upload attempt (new file resets) — sent as Idempotency-Key to avoid duplicate contracts. */
  const idempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    idempotencyKeyRef.current = null;
    setHeaderExtracted(false);
    setExtractActionSuccess(false);
    setUploadActionSuccess(false);
    // Reset extracted/manual fields when a new file is chosen.
    setVendor("");
    setContractType("");
    setStartDate("");
    setEndDate("");
    setHumanReview(false);
    setContractTitle("");
  }, [file]);

  useEffect(() => {
    fetchVendors().then(setVendors).catch((err) => {
      console.error("Failed to fetch vendors:", err);
      setError("Failed to load vendors");
    });
  }, []);

  /** When a PDF is chosen, default title from filename if user hasn't entered one */
  useEffect(() => {
    if (file && !contractTitle.trim()) {
      setContractTitle(defaultTitleFromFileName(file.name));
    }
  }, [file]); // eslint-disable-line react-hooks/exhaustive-deps -- only sync when file changes

  const vendorOptions = vendors.map((v) => ({
    value: v.id,
    label: v.name,
  }));

  const vendorLabel =
    vendorOptions.find((v) => v.value === vendor)?.label || vendor;

  const steps = [
    { num: 1, label: "Upload & Extract Header" },
    { num: 2, label: "Vendor & Contract Details" },
    { num: 3, label: "Preview & Submit" },
  ];

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const f = e.dataTransfer.files[0];
    if (f) setFile(f);
  };

  const handleProcurementSync = async () => {
    if (selectedConnector !== "ariba" && selectedConnector !== "coupa") return;
    const connectorId = CONNECTOR_KEY_TO_ID[selectedConnector] as "sap-ariba" | "coupa";
    setProcurementSyncStatus("syncing");
    setAgentPipelineStepIndex(0);
    writePipelineSnapshot({
      updatedAt: Date.now(),
      source: "procurement",
      activeStepIndex: 0,
      status: "running",
    });
    try {
      const result = await syncProcurementContract(connectorId);
      const cid = String(result.contract_id);
      const contractLabel =
        result.contract?.title?.trim() || `Contract ${result.contract_id}`;
      if (result.extraction_pending || result.contract?.status === 'AI Processing') {
        toast.info('Importing new PDFs', {
          description:
            result.message ||
            'Each new file in the connector folder runs after the previous one finishes. This view tracks the first contract only.',
          duration: 10_000,
        });
      }
      writePipelineSnapshot({
        updatedAt: Date.now(),
        source: "procurement",
        activeStepIndex: 0,
        status: "running",
        contractId: cid,
        contractTitle: contractLabel,
      });
      let preview: ContractPreviewResponse;
      if (result.extraction_pending || result.contract?.status === "AI Processing") {
        const wr = await waitForContractExtraction(
          cid,
          "procurement",
          contractLabel,
          setAgentPipelineStepIndex,
        );
        if (wr.outcome === "hitl") {
          toast.info("Paused for agent review", {
            description:
              "Open the contract to confirm vendor or dates, then choose Continue extraction.",
            duration: 12_000,
          });
          setProcurementSyncStatus("success");
          navigate(`/contracts/${cid}`);
          return;
        }
        preview = wr.preview;
      } else {
        const p = await fetchContractPreview(cid);
        if (!p) throw new Error("Could not load contract preview");
        preview = p;
      }
      const termsCount = preview.review_stats.total_terms;
      const ingCount = preview.review_stats.total_ingredients;
      const hold = preview.contract.status === "On Hold";
      setAgentPipelineStepIndex(5);
      writePipelineSnapshot({
        updatedAt: Date.now(),
        source: "procurement",
        activeStepIndex: 5,
        status: hold ? "hold" : "complete",
        contractId: cid,
        contractTitle: contractLabel,
        extractionHold: hold,
      });
      toast.success(`Extracted: ${contractLabel}`, {
        description: `Contract ID: ${cid} · ${termsCount} terms · ${ingCount} ingredients.`,
      });
      setProcurementSyncStatus("success");
      navigate(`/contracts/${cid}`);
    } catch (err) {
      writePipelineSnapshot({
        updatedAt: Date.now(),
        source: "procurement",
        activeStepIndex: 0,
        status: "error",
        message:
          err instanceof Error
            ? err.message
            : "Sync failed. Add a PDF under Backend/data/procurement_mock on the server, or try again.",
      });
      setProcurementSyncStatus("idle");
      toast.error(
        err instanceof Error
          ? err.message
          : "Sync failed. Add a PDF under Backend/data/procurement_mock on the server, or try again."
      );
    }
  };

  const datesValid =
    !!startDate &&
    !!endDate &&
    startDate < endDate;

  const canGoNext = (s: number) => {
    if (s === 1) return !!file;
    if (s === 2) return !!(vendor && contractType && datesValid);
    return true;
  };

  const matchVendorId = (extractedVendorName: string | null | undefined): string => {
    const stop = new Set([
      "inc",
      "ltd",
      "llc",
      "co",
      "company",
      "corp",
      "corporation",
      "limited",
      "plc",
      "sarl",
      "gmbh",
      "ag",
      "sa",
      "bv",
      "s.a.",
      "l.p.",
      "lp",
      "holdings",
      "group",
    ]);

    const normalizeTokens = (s: string) =>
      s
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .split(/\s+/)
        .filter((t) => t && !stop.has(t));

    const extractedTokens = normalizeTokens(extractedVendorName || "");
    const normalizedExtracted = extractedTokens.join(" ");

    const normalizedVendorTokens = (name: string) => normalizeTokens(name);

    if (!normalizedExtracted) return "";

    const tokens = new Set(extractedTokens);
    if (!tokens.size) return "";

    let bestId = "";
    let bestScore = 0;

    for (const v of vendors) {
      const vendorTokens = new Set(normalizedVendorTokens(v.name || ""));

      if (!vendorTokens.size) continue;

      const normalizedVendor = Array.from(vendorTokens).join(" ");

      // Strong signal: one side contains the other (common with suffixes like LLC/Inc)
      const contains =
        normalizedVendor.includes(normalizedExtracted) ||
        normalizedExtracted.includes(normalizedVendor);

      let score = contains ? 0.85 : 0.0;

      // Token overlap as a fallback
      let overlap = 0;
      for (const t of tokens) {
        if (vendorTokens.has(t)) overlap += 1;
      }
      const overlapScore = tokens.size ? overlap / tokens.size : 0;
      score = Math.max(score, overlapScore * 0.6);

      if (score > bestScore) {
        bestScore = score;
        bestId = v.id;
      }
    }

    // Require a reasonable match; otherwise keep it manual.
    return bestScore >= 0.35 ? bestId : "";
  };

  const handleRawExtractAndContinue = async (): Promise<void> => {
    if (!file) return;

    setRawExtracting(true);
    setExtractActionSuccess(false);
    setError(null);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await rawExtractContractHeader(formData);

      if (res?.message) {
        toast.message(res.message);
      }

      setVendor(matchVendorId(res?.vendor_name));

      setContractType(
        res?.contract_type_slug && ["master", "po", "amendment", "renewal"].includes(res.contract_type_slug)
          ? res.contract_type_slug
          : ""
      );

      setStartDate(res?.start_date || "");
      setEndDate(res?.end_date || "");
      const inferredTitle = (res?.contract_title || "").trim();
      setContractTitle(
        inferredTitle ? (res?.contract_title || "").trim() : defaultTitleFromFileName(file.name)
      );

      const anyInferred =
        !!res?.vendor_name ||
        !!res?.contract_type_slug ||
        !!res?.start_date ||
        !!res?.end_date ||
        !!inferredTitle;
      setHeaderExtracted(anyInferred);

      setRawExtracting(false);
      setExtractActionSuccess(true);
      await new Promise((r) => setTimeout(r, 500));
      setExtractActionSuccess(false);
      setStep(2);
    } catch (err: unknown) {
      setHeaderExtracted(false);
      setContractTitle(defaultTitleFromFileName(file.name));
      toast.error(
        err instanceof Error ? err.message : "Header extraction failed. Please enter details manually."
      );
      setRawExtracting(false);
      setExtractActionSuccess(false);
      // Still continue so the user can manually input missing fields.
      setStep(2);
    }
  };

  const handleUpload = async () => {
    if (!file || !vendor || !contractType || !datesValid) return;

    const title =
      contractTitle.trim() || defaultTitleFromFileName(file.name);

    setUploading(true);
    setUploadPhase("sending");
    setUploadActionSuccess(false);
    setError(null);

    setAgentPipelineStepIndex(0);
    writePipelineSnapshot({
      updatedAt: Date.now(),
      source: "web",
      activeStepIndex: 0,
      status: "running",
      contractTitle: title,
    });

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("vendor_id", vendor);
      formData.append("title", title);
      formData.append("contract_type", mapContractTypeToApi(contractType));
      formData.append("start_date", startDate);
      formData.append("end_date", endDate);
      formData.append("upload_source", "web");

      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current =
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `upload-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      }
      const result = await uploadContract(formData, {
        idempotencyKey: idempotencyKeyRef.current,
      });
      setUploadPhase("extracting");
      const cid = String(result.contract_id);
      writePipelineSnapshot({
        updatedAt: Date.now(),
        source: "web",
        activeStepIndex: 0,
        status: "running",
        contractId: cid,
        contractTitle: title,
      });

      let preview: ContractPreviewResponse;
      if (result.extraction_pending || result.contract?.status === "AI Processing") {
        const wr = await waitForContractExtraction(cid, "web", title, setAgentPipelineStepIndex);
        if (wr.outcome === "hitl") {
          toast.info("Paused for agent review", {
            description:
              "Cross-check or policy flagged this upload. Open the contract, review details, then continue extraction.",
            duration: 12_000,
          });
          setUploading(false);
          navigate(`/contracts/${cid}`);
          return;
        }
        preview = wr.preview;
      } else {
        const p = await fetchContractPreview(cid);
        if (!p) throw new Error("Could not load contract preview");
        preview = p;
      }

      const termsCount = preview.review_stats.total_terms;
      const ingCount = preview.review_stats.total_ingredients;
      const hold = preview.contract.status === "On Hold";
      const holdMeta = preview.contract.contract_metadata?.extraction_hold_reason;
      const holdMsg = typeof holdMeta === "string" ? holdMeta : undefined;
      setAgentPipelineStepIndex(5);
      writePipelineSnapshot({
        updatedAt: Date.now(),
        source: "web",
        activeStepIndex: 5,
        status: hold ? "hold" : "complete",
        contractId: cid,
        contractTitle: title,
        message: hold ? (typeof holdMsg === "string" ? holdMsg : undefined) : undefined,
        extractionHold: hold,
      });
      if (hold) {
        toast.warning("Contract on hold — materials extraction incomplete", {
          description:
            (typeof holdMsg === "string" ? holdMsg : null) ||
            "Required Materials & ingredients fields are still incomplete after extraction retries.",
          duration: 12_000,
        });
      } else {
        toast.success(`Extraction complete: ${termsCount} terms, ${ingCount} ingredients`, {
          description: `${termsCount + ingCount} pending reviews`,
        });
      }

      setUploading(false);
      setUploadActionSuccess(true);
      await new Promise((r) => setTimeout(r, 500));
      setUploadActionSuccess(false);
      if (humanReview) {
        navigate(`/contracts/${cid}/review`);
      } else {
        navigate(`/contracts/${cid}`);
      }
    } catch (err: unknown) {
      writePipelineSnapshot({
        updatedAt: Date.now(),
        source: "web",
        activeStepIndex: 0,
        status: "error",
        contractTitle: title,
        message: err instanceof Error ? err.message : "Upload failed",
      });
      setError(err instanceof Error ? err.message : "Upload failed");
      setUploading(false);
      setUploadActionSuccess(false);
    }
  };

  return (
    <div>
      <Breadcrumbs
        items={[
          { label: "Contracts", path: "/contracts" },
          { label: "Upload Contract" },
        ]}
      />
      <PageHeader
        title="Upload Contract"
        subtitle="Upload a PDF — extraction runs asynchronously on the server; track progress here or on the contract page."
      />

      {error && (
        <div className="mb-4 p-4 bg-destructive/10 border border-destructive rounded-lg">
          <p className="text-destructive" style={{ fontSize: '0.875rem' }}>
            {error}
          </p>
        </div>
      )}

      {/* Vertical Stepper Layout */}
      <div className="flex gap-6 items-start">
        {/* Left Side - Vertical Stepper */}
        <div
          className="w-64 shrink-0 pr-8 border-r border-border"
          style={{ height: "360px" }}
        >
          <div className="h-full flex flex-col justify-between py-4">
            {steps.map((s, i) => (
              <div
                key={s.num}
                className="relative flex-shrink-0"
              >
                {/* Vertical Connector Line */}
                {i < steps.length - 1 && (
                  <div
                    className={`absolute w-0.5 ${
                      step > s.num ? "bg-success" : "bg-border"
                    }`}
                    style={{
                      left: "15px",
                      top: "40px",
                      height: "116px",
                    }}
                  />
                )}

                <div className="flex items-start gap-3">
                  {/* Step Circle - Fixed Width Container */}
                  <div className="w-8 shrink-0 flex items-center justify-center">
                    <motion.div
                      animate={{
                        scale: step === s.num ? 1.1 : 1,
                      }}
                      className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                        step > s.num
                          ? "bg-success text-white shadow-sm"
                          : step === s.num
                            ? "bg-primary text-primary-foreground shadow-sm"
                            : "bg-muted-surface text-muted-foreground"
                      }`}
                      style={{
                        fontSize: "0.75rem",
                        fontWeight: 600,
                      }}
                    >
                      {step > s.num ? (
                        <Check className="w-4 h-4" />
                      ) : (
                        s.num
                      )}
                    </motion.div>
                  </div>

                  {/* Step Label */}
                  <div className="flex-1 pt-1">
                    <div
                      className={`${
                        step >= s.num
                          ? "text-foreground"
                          : "text-muted-foreground"
                      }`}
                      style={{
                        fontSize: "0.875rem",
                        fontWeight: step === s.num ? 600 : 500,
                        lineHeight: 1.3,
                      }}
                    >
                      {s.label}
                    </div>
                    {/* Optional Subtitle */}
                    {step === s.num && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        className="text-muted-foreground mt-0.5"
                        style={{ fontSize: "0.6875rem" }}
                      >
                        {s.num === 1 &&
                          "PDF + optional header extraction (runs on server)"}
                        {s.num === 2 &&
                          "Confirm or edit vendor and dates"}
                        {s.num === 3 && "Submit — full extraction runs in background"}
                      </motion.div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right Side - Content Area */}
        <div className="flex-1 min-w-0">
          <motion.div
            key={step}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.2 }}
          >
            {step === 1 && (
              <>
                <Card className="p-4">
                <h3
                  className="text-foreground mb-4"
                  style={{ fontSize: "0.9375rem" }}
                >
                    Upload Contract File (Raw Extraction)
                </h3>
                  <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={handleDrop}
                  className={`relative border-2 border-dashed rounded-xl p-6 text-center transition-all ${
                    dragOver
                      ? "border-primary bg-primary-light"
                      : file
                        ? "border-success bg-emerald-50 dark:bg-emerald-900/10"
                        : "border-border hover:border-muted-foreground"
                  }`}
                >
                  {file ? (
                    <div className="flex items-center justify-center gap-3">
                      <FileText className="w-8 h-8 text-success" />
                      <div className="text-left">
                        <div
                          className="text-foreground"
                          style={{ fontWeight: 500 }}
                        >
                          {file.name}
                        </div>
                        <div
                          className="text-muted-foreground"
                          style={{ fontSize: "0.75rem" }}
                        >
                          {(file.size / 1024).toFixed(1)} KB
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          setFile(null);
                          setHeaderExtracted(false);
                          setVendor("");
                          setContractType("");
                          setStartDate("");
                          setEndDate("");
                          setContractTitle("");
                          setHumanReview(false);
                        }}
                        className="p-1 hover:bg-card rounded"
                      >
                        <X className="w-4 h-4 text-muted-foreground" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <Upload className="w-7 h-7 text-muted-foreground mx-auto mb-3" />
                      <p
                        className="text-foreground"
                        style={{
                          fontWeight: 500,
                          fontSize: "0.875rem",
                        }}
                      >
                        Drag and drop your contract PDF here
                      </p>
                      <p
                        className="text-muted-foreground mt-1"
                        style={{ fontSize: "0.75rem" }}
                      >
                        or click to browse files (PDF up to 50MB)
                      </p>
                      <input
                        type="file"
                        className="absolute inset-0 opacity-0 cursor-pointer"
                        onChange={(e) =>
                          e.target.files?.[0] && setFile(e.target.files[0])
                        }
                      />
                    </>
                  )}
                </div>

                <div className="relative my-3 flex items-center gap-4">
                  <div className="h-px flex-1 bg-border" />
                  <span
                    className="text-muted-foreground shrink-0 font-medium uppercase tracking-wide"
                    style={{ fontSize: "0.6875rem" }}
                  >
                    OR
                  </span>
                  <div className="h-px flex-1 bg-border" />
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mb-3">
                  <p
                    className="text-foreground shrink-0"
                    style={{ fontSize: "0.8125rem", fontWeight: 600 }}
                  >
                    Import from
                  </p>
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <div className="min-w-[200px] max-w-[280px] w-[min(100%,280px)]">
                      <span className="sr-only">Select source type</span>
                      <Select
                        options={[
                          { value: "file_storage", label: "File Storage" },
                          { value: "procurement", label: "Procurement Systems" },
                        ]}
                        value={selectedSourceType}
                        onChange={(v) => {
                          setSelectedSourceType(v as ContractImportSourceType);
                          setSelectedConnector(null);
                          setProcurementSyncStatus("idle");
                        }}
                        hidePlaceholderOption
                      />
                    </div>
                  </div>
                </div>
                <div className="border-2 border-dashed border-border rounded-xl p-4 overflow-hidden">
                  <motion.div
                    key={selectedSourceType}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, ease: "easeOut" }}
                  >
                    {selectedSourceType === "file_storage" ? (
                      <div className="grid grid-cols-2 gap-2 sm:gap-3 max-w-md mx-auto sm:mx-0">
                        {fileStorageConnectors.map((connector) => {
                          const Icon = connector.icon;
                          const key = CONNECTOR_ID_TO_KEY[connector.id];
                          const isSelected = key != null && selectedConnector === key;
                          return (
                            <motion.button
                              key={connector.id}
                              type="button"
                              whileHover={{ y: -1 }}
                              onClick={() => {
                                setSelectedConnector(key ?? null);
                                setImportInitialConnector(connector.id);
                                setImportModalOpen(true);
                              }}
                              className={`flex flex-col items-center justify-center gap-1.5 p-2.5 sm:p-3 rounded-lg border bg-card hover:bg-muted/30 transition-colors min-w-0 ${
                                isSelected
                                  ? "border-primary ring-2 ring-primary/25 shadow-sm"
                                  : "border-border hover:border-primary/50"
                              }`}
                            >
                              <div
                                className={`p-1.5 sm:p-2 rounded-md ${connector.iconBg} shrink-0`}
                              >
                                <Icon
                                  className={`w-4 h-4 sm:w-5 sm:h-5 ${connector.iconColor}`}
                                />
                              </div>
                              <span
                                className="text-foreground font-semibold text-center leading-tight line-clamp-2 w-full"
                                style={{ fontSize: "0.6875rem" }}
                              >
                                {connector.name}
                              </span>
                            </motion.button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="grid grid-cols-2 gap-2 sm:gap-3 max-w-md mx-auto sm:mx-0">
                          {procurementConnectors.map((connector) => {
                            const Icon = connector.icon;
                            const key = CONNECTOR_ID_TO_KEY[connector.id];
                            const isSelected = key != null && selectedConnector === key;
                            return (
                              <motion.button
                                key={connector.id}
                                type="button"
                                whileHover={{ y: -1 }}
                                onClick={() => {
                                  if (key) {
                                    setSelectedConnector(key);
                                    setProcurementSyncStatus("idle");
                                  }
                                }}
                                className={`flex flex-col items-center justify-center gap-1.5 p-2.5 sm:p-3 rounded-lg border bg-card transition-colors min-w-0 ${
                                  isSelected
                                    ? "border-primary ring-2 ring-primary/30 bg-muted/40 shadow-sm"
                                    : "border-border hover:border-primary/50 hover:bg-muted/30"
                                }`}
                              >
                                <div
                                  className={`p-1.5 sm:p-2 rounded-md ${connector.iconBg} shrink-0`}
                                >
                                  <Icon
                                    className={`w-4 h-4 sm:w-5 sm:h-5 ${connector.iconColor}`}
                                  />
                                </div>
                                <span
                                  className="text-foreground font-semibold text-center leading-tight line-clamp-2 w-full"
                                  style={{ fontSize: "0.6875rem" }}
                                >
                                  {connector.name}
                                </span>
                              </motion.button>
                            );
                          })}
                        </div>
                        {selectedConnector === "ariba" || selectedConnector === "coupa" ? (
                          <div className="flex flex-col items-center sm:items-start gap-2 pt-1">
                            <Button
                              buttonType="button"
                              variant="primary"
                              disabled={procurementSyncStatus === "syncing"}
                              onClick={() => void handleProcurementSync()}
                              className="w-full sm:w-auto"
                            >
                              {procurementSyncStatus === "syncing" ? (
                                <>
                                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                                  <span>Syncing contracts...</span>
                                </>
                              ) : (
                                "Sync Now"
                              )}
                            </Button>
                            {procurementSyncStatus === "success" && (
                              <p
                                className="text-emerald-600 dark:text-emerald-400 text-center sm:text-left"
                                style={{ fontSize: "0.75rem", fontWeight: 500 }}
                              >
                                Contracts fetched successfully
                              </p>
                            )}
                          </div>
                        ) : null}
                      </div>
                    )}
                  </motion.div>
                </div>


                <div className="flex justify-between mt-6 pt-4 border-t border-border">
                  <Button
                    variant="ghost"
                    onClick={() => navigate("/contracts")}
                  >
                    <ChevronLeft className="w-4 h-4" /> Back to Contracts
                  </Button>
                  <div className="flex items-center gap-2">
                    {(rawExtracting || extractActionSuccess) && (
                      <span className="inline-flex h-5 w-5 items-center justify-center shrink-0" aria-hidden>
                        {rawExtracting ? (
                          <Loader2 className="h-4 w-4 animate-spin text-primary" />
                        ) : (
                          <Check className="h-4 w-4 text-emerald-600" strokeWidth={2.5} />
                        )}
                      </span>
                    )}
                    <Button
                      onClick={handleRawExtractAndContinue}
                      disabled={!file || rawExtracting || extractActionSuccess}
                    >
                      {rawExtracting ? "Extracting..." : "Extract Header & Continue"}{" "}
                      <ChevronRight className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              </Card>
              {procurementSyncStatus === "syncing" && (
                <div className="mt-3">
                  <ContractAgentPipelineProgress
                    activeStepIndex={agentPipelineStepIndex}
                    hint={ASYNC_EXTRACTION_HINT}
                  />
                </div>
              )}
              </>
            )}

            {step === 2 && (
              <>
              <Card className="p-4">
                <h2
                  className="text-foreground mb-3"
                  style={{ fontSize: "0.8375rem" }}
                >
                  Vendor & Contract Details
                </h2>
                <div className="mb-3 p-3 bg-background border border-border rounded-lg">
                  <p
                    className="text-muted-foreground"
                    style={{ fontSize: "0.75rem" }}
                  >
                    {headerExtracted
                      ? "Auto-filled from the PDF. Please confirm or edit values below."
                      :""}
                  </p>
                  {file && (
                    <p
                      className="text-muted-foreground mt-1"
                      style={{ fontSize: "0.75rem" }}
                    >
                      File: <span className="text-foreground">{file.name}</span>
                    </p>
                  )}
                </div>

                <div className="space-y-3">
                  <div>
                    <label
                      className="block text-foreground mb-1.5"
                      style={{ fontSize: "0.8125rem" }}
                    >
                      Vendor <span className="text-destructive">*</span>
                    </label>
                    <Select
                      options={vendorOptions}
                      value={vendor}
                      onChange={setVendor}
                      placeholder="Select a vendor..."
                    />
                  </div>

                  <div>
                    <label
                      className="block text-foreground mb-1.5"
                      style={{ fontSize: "0.8125rem" }}
                    >
                      Contract Type <span className="text-destructive">*</span>
                    </label>
                    <Select
                      options={[
                        { value: "master", label: "Master Agreement" },
                        { value: "po", label: "Purchase Order" },
                        { value: "amendment", label: "Amendment" },
                        { value: "renewal", label: "Renewal" },
                      ]}
                      value={contractType}
                      onChange={setContractType}
                      placeholder="Select type..."
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        className="block text-foreground mb-1.5"
                        style={{ fontSize: "0.8125rem" }}
                      >
                        Start date <span className="text-destructive">*</span>
                      </label>
                      <input
                        type="date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        className="w-full bg-card border border-border rounded-lg px-3 py-1.5 text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                        style={{ fontSize: "0.8125rem" }}
                      />
                    </div>
                    <div>
                      <label
                        className="block text-foreground mb-1.5"
                        style={{ fontSize: "0.8125rem" }}
                      >
                        End date <span className="text-destructive">*</span>
                      </label>
                      <input
                        type="date"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        min={startDate || undefined}
                        className="w-full bg-card border border-border rounded-lg px-3 py-1.5 text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                        style={{ fontSize: "0.8125rem" }}
                      />
                      {startDate && endDate && startDate >= endDate && (
                        <p
                          className="text-destructive mt-1"
                          style={{ fontSize: "0.6875rem" }}
                        >
                          End date must be after start date.
                        </p>
                      )}
                    </div>
                  </div>

                  <div>
                    <label
                      className="block text-foreground mb-1.5"
                      style={{ fontSize: "0.8125rem" }}
                    >
                      Contract title
                    </label>
                    <input
                      type="text"
                      value={contractTitle}
                      onChange={(e) => setContractTitle(e.target.value)}
                      placeholder="e.g. Acme Supply 2025 — or leave blank to use PDF file name"
                      className="w-full bg-card border border-border rounded-lg px-3 py-1.5 text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                      style={{ fontSize: "0.8125rem" }}
                    />
                    <p
                      className="text-muted-foreground mt-1"
                      style={{ fontSize: "0.6875rem" }}
                    >
                      If empty, the PDF file name (without .pdf) is used.
                    </p>
                  </div>
                </div>

                {/* Human Review Checkbox */}
                <div className="mt-3 p-1 bg-background border border-border rounded-lg">
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={humanReview}
                      onChange={(e) => setHumanReview(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-border text-primary focus:ring-primary accent-primary"
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <UserCheck className="w-4 h-3 text-primary" />
                      <p
                        className="text-muted-foreground mt-1"
                        style={{ fontSize: "0.75rem" }}
                      >
                       Human Review Before Submission
                      </p>
                      </div>
                      
                    </div>
                  </label>
                </div>

                <div className="flex justify-between mt-2 pt-1 border-t border-border">
                  <Button
                    variant="ghost"
                    onClick={() => setStep(1)}
                  >
                    <ChevronLeft className="w-4 h-4" /> Back
                  </Button>
                  <Button
                    onClick={() => setStep(3)}
                    disabled={!canGoNext(2)}
                  >
                    Next <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
                </Card>
              </>
            )}

            {step === 3 && (
              <>
                <Card className="p-4">
                <h3
                  className="text-foreground mb-4"
                  style={{ fontSize: "0.9375rem" }}
                >
                  Preview & Submit
                </h3>
                <div className="bg-background rounded-lg p-4 space-y-3">
                  <div className="flex justify-between gap-4 items-start">
                    <span
                      className="text-muted-foreground shrink-0"
                      style={{ fontSize: "0.8125rem" }}
                    >
                      Contract title
                    </span>
                    <input
                      type="text"
                      value={contractTitle}
                      onChange={(e) => setContractTitle(e.target.value)}
                      className="flex-1 max-w-md bg-card border border-border rounded-lg px-3 py-1.5 text-foreground text-right focus:outline-none focus:ring-2 focus:ring-primary/20"
                      placeholder={
                        file ? defaultTitleFromFileName(file.name) : "Title"
                      }
                      style={{ fontSize: "0.8125rem" }}
                    />
                  </div>
                  <div className="flex justify-between">
                    <span
                      className="text-muted-foreground"
                      style={{ fontSize: "0.8125rem" }}
                    >
                      Vendor
                    </span>
                    <span
                      className="text-foreground"
                      style={{
                        fontSize: "0.8125rem",
                        fontWeight: 500,
                      }}
                    >
                      {vendorLabel}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span
                      className="text-muted-foreground"
                      style={{ fontSize: "0.8125rem" }}
                    >
                      Contract Type
                    </span>
                    <span
                      className="text-foreground"
                      style={{
                        fontSize: "0.8125rem",
                        fontWeight: 500,
                      }}
                    >
                      {contractType ? mapContractTypeToApi(contractType) : "—"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span
                      className="text-muted-foreground"
                      style={{ fontSize: "0.8125rem" }}
                    >
                      Start date
                    </span>
                    <span
                      className="text-foreground"
                      style={{
                        fontSize: "0.8125rem",
                        fontWeight: 500,
                      }}
                    >
                      {startDate || "—"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span
                      className="text-muted-foreground"
                      style={{ fontSize: "0.8125rem" }}
                    >
                      End date
                    </span>
                    <span
                      className="text-foreground"
                      style={{
                        fontSize: "0.8125rem",
                        fontWeight: 500,
                      }}
                    >
                      {endDate || "—"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span
                      className="text-muted-foreground"
                      style={{ fontSize: "0.8125rem" }}
                    >
                      File
                    </span>
                    <span
                      className="text-foreground"
                      style={{
                        fontSize: "0.8125rem",
                        fontWeight: 500,
                      }}
                    >
                      {file?.name}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span
                      className="text-muted-foreground"
                      style={{ fontSize: "0.8125rem" }}
                    >
                      Human Review
                    </span>
                    <span
                      className={`${humanReview ? "text-primary" : "text-muted-foreground"}`}
                      style={{
                        fontSize: "0.8125rem",
                        fontWeight: 500,
                      }}
                    >
                      {humanReview ? "Enabled" : "Disabled"}
                    </span>
                  </div>
                </div>
                <div className="mt-4 p-4 bg-purple-50 dark:bg-purple-900/20 rounded-lg border border-purple-200 dark:border-purple-800">
                  <div className="mb-1">
                    <span
                      className="text-ai-purple"
                      style={{
                        fontSize: "0.8125rem",
                        fontWeight: 500,
                      }}
                    >
                      System processing
                    </span>
                  </div>
                  <p
                    className="text-muted-foreground"
                    style={{ fontSize: "0.75rem" }}
                  >
                    After you submit, the server saves the file immediately and runs Document Intelligence and
                    AI parsing in the background (non-blocking). Terms, pricing, and clauses appear when each stage
                    completes — progress is shown below.
                    {humanReview &&
                      " You will be notified to review the results before final submission."}
                  </p>
                </div>
                {uploading && (
                  <div className="mt-3">
                    <ContractAgentPipelineProgress
                      activeStepIndex={agentPipelineStepIndex}
                      hint={ASYNC_EXTRACTION_HINT}
                    />
                  </div>
                )}
                <div className="flex justify-between mt-6 pt-4 border-t border-border">
                  <Button
                    variant="ghost"
                    onClick={() => setStep(2)}
                  >
                    <ChevronLeft className="w-4 h-4" /> Back
                  </Button>
                  <div className="flex items-center gap-2">
                    {(uploading || uploadActionSuccess) && (
                      <span className="inline-flex h-5 w-5 items-center justify-center shrink-0" aria-hidden>
                        {uploading ? (
                          <Loader2 className="h-4 w-4 animate-spin text-primary" />
                        ) : (
                          <Check className="h-4 w-4 text-emerald-600" strokeWidth={2.5} />
                        )}
                      </span>
                    )}
                  <Button
                    onClick={handleUpload}
                      disabled={uploading || uploadActionSuccess}
                  >
                    {uploading
                      ? uploadPhase === "sending"
                        ? "Sending upload…"
                        : "Extracting in background…"
                      : "Upload & Process"}
                  </Button>
                  </div>
                </div>
              </Card>
                {step === 3 && !uploading && !uploadActionSuccess && (
                  <p
                    className="mt-3 text-right text-muted-foreground"
                    style={{ fontSize: "0.75rem" }}
                  >
                    Live pipeline stages appear below after you submit — the server does not block on long OCR/LLM
                    work.
                  </p>
                )}
              </>
            )}
          </motion.div>
        </div>
      </div>

      <ContractImportModal
        open={importModalOpen}
        onClose={() => {
          setImportModalOpen(false);
          setImportInitialConnector(null);
        }}
        initialConnectorId={importInitialConnector}
        onLeavePresetSelection={() => setImportInitialConnector(null)}
      />
    </div>
  );
}