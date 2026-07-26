import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate, Link } from 'react-router';
import {
  Package, DollarSign, AlertTriangle, Check, X, Search,
  Trash2, CheckCircle, Flag,
  Sparkles, Eye, Edit2, Zap, ChevronDown, ChevronLeft, ChevronRight, Plus, Upload,
  Clock, Info, Pencil, MoreVertical,
} from 'lucide-react';
import { Breadcrumbs, StatusBadge, formatDate } from '../components/ui-shared';
import {
  deleteCostModel,
  extractCostModel,
  approveCostModel,
  patchIngredientLineReview,
  patchManufacturingLineReview,
  fetchCostModelById,
  fetchContractById,
  fetchCostModelVersions,
  runCostModelValidation,
  uploadCostModelNextMonth,
  fetchCostModelValidationReport,
} from '../api/apiClient';
import { CostModelIngredientsGrid, type CostModelIngredientsGridHandle } from '../components/cost-model/CostModelIngredientsGrid';
import {
  AgentSummaryRichText,
  stripAgentSummaryTokens,
} from '../components/cost-model/AgentSummaryRichText';
import { toast } from 'sonner';

type LineItemTab = 'Raw Materials' | 'manufacturing' | 'freight' | 'delivered';

const VALIDATION_PANEL_MIN_W = 220;
const VALIDATION_PANEL_MAX_W = 520;
const VALIDATION_PANEL_DEFAULT_W = 288;
const VALIDATION_PANEL_COLLAPSED_W = 44;

/**
 * Cost validation may only run when the linked contract is Active (verified / approved in workflow).
 */
async function ensureLinkedContractActiveForValidation(
  contractId: string | null | undefined
): Promise<boolean> {
  if (contractId == null || String(contractId).trim() === '') {
    toast.error(
      'This cost model has no linked contract. Validation requires a contract in Active status.'
    );
    return false;
  }
  const contract = await fetchContractById(String(contractId));
  if (!contract) {
    toast.error('Could not load the contract for this cost model. Try again or contact support.');
    return false;
  }
  const status = (contract.status || '').trim();
  if (status === 'Active') return true;

  const name = (contract.title || '').trim() || 'This contract';
  toast.error(
    `Validation cannot run because "${name}" is not Active yet. To validate this cost model, the contract must be verified and approved so its status becomes Active (current status: ${status || 'unknown'}).`
  );
  return false;
}

/** Workflow-approved (publish gate), not merely validated. */
function isCostModelWorkflowApproved(status: string | undefined): boolean {
  const s = (status || '').trim();
  return s === 'APPROVED' || s === 'Approved';
}

function previousCostModelApprovedForValidationGate(
  model: { previous_cost_model_id?: string | null } | null | undefined,
  siblings: { id?: string; status?: string; period?: string }[],
): { ok: boolean; reason?: string } {
  const prevId = model?.previous_cost_model_id;
  if (prevId == null || String(prevId).trim() === '') return { ok: true };
  const prev = siblings.find((s) => String(s.id) === String(prevId));
  if (!prev) {
    return {
      ok: false,
      reason:
        'Previous period model could not be resolved. Refresh the page, then try again.',
    };
  }
  if (!isCostModelWorkflowApproved(prev.status)) {
    const label = (prev.period || '').trim() || 'the prior period';
    return {
      ok: false,
      reason: `Approve the previous cost model (${label}) for this contract before running validation on this period.`,
    };
  }
  return { ok: true };
}

/** API detail uses snake_case; tabs expect camelCase (legacy mock shape). */
function mapIngredientRow(row: Record<string, unknown>) {
  const unitCost = Number(row.unit_cost ?? 0);
  const rateRaw = row.rate_of_change;
  const rate =
    rateRaw != null && rateRaw !== ''
      ? Number(rateRaw)
      : null;
  const priorRaw = row.prior_cost;
  const prior =
    priorRaw != null && priorRaw !== ''
      ? Number(priorRaw)
      : null;
  return {
    id: String(row.id),
    ingredient: String(row.ingredient_name ?? ''),
    quantity: row.quantity ?? '—',
    unit: (row.unit as string) || '—',
    unitCost,
    unitsPerCase: row.units_per_case ?? '—',
    totalCost: row.total_cost != null ? Number(row.total_cost) : 0,
    priorCost: prior,
    rateOfChange: rate,
    allowableChangeFrequency: (row.allowable_change_frequency as string) ?? '—',
    withinAcceptance: row.within_acceptance !== false,
    notes: (row.notes as string) ?? '',
    contractRef: row.contract_ref as string | undefined,
    status: (row.status as string) ?? 'Pending',
    validationStatus: (row.validation_status as string) ?? '',
    reviewStatus: (row.review_status as string) ?? '',
    violations: Array.isArray(row.violations)
      ? (row.violations as { flag_code?: string; message?: string; details?: Record<string, unknown> }[])
      : [],
    agentSummary: (row.agent_summary as string) ?? '',
    contractExtractedIngredientId: row.contract_extracted_ingredient_id
      ? String(row.contract_extracted_ingredient_id)
      : undefined,
  };
}

function mapManufacturingRow(row: Record<string, unknown>) {
  const rate = row.rate_of_change != null ? Number(row.rate_of_change) : 0;
  return {
    id: String(row.id),
    item: String(row.item ?? ''),
    cost: Number(row.cost ?? 0),
    priorForCost: Number(row.prior_cost ?? 0),
    rateOfChange: rate,
    allowableChangeFrequency: (row.allowable_change_frequency as string) ?? '—',
    noted: Boolean(row.noted),
    status: (row.status as string) ?? 'Pending',
    validationStatus: (row.validation_status as string) ?? '',
    reviewStatus: (row.review_status as string) ?? '',
    violations: Array.isArray(row.violations)
      ? (row.violations as { flag_code?: string; message?: string; details?: Record<string, unknown> }[])
      : [],
    agentSummary: (row.agent_summary as string) ?? '',
  };
}

function mapFreightRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    freightLocation: String(row.freight_location ?? ''),
    lessThan10000: Number(row.less_than_10000 ?? 0),
    twentyThousand: Number(row.twenty_thousand ?? 0),
    ftl: Number(row.ftl ?? 0),
    targetOrderBracket: (row.target_order_bracket as string) ?? '—',
    freightPerCS: Number(row.freight_per_cs ?? 0),
  };
}

function mapDeliveredRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    location: String(row.location ?? ''),
    deliveredPricePerCS: Number(row.delivered_price_per_cs ?? 0),
  };
}

type ViolationLite = { flag_code?: string; message?: string; details?: Record<string, unknown> };

function buildIngredientLineSummary(item: {
  agentSummary: string;
  violations: ViolationLite[];
  validationStatus: string;
  reviewStatus: string;
  notes: string;
  status: string;
}): string {
  const agent = (item.agentSummary || '').trim();
  if (agent) return agent;
  if (item.violations?.length) {
    const parts = item.violations
      .map((v) => String(v.message || v.flag_code || 'Issue').trim())
      .filter(Boolean);
    if (parts.length) return parts.join(' · ');
  }
  const vs = (item.validationStatus || '').trim();
  if (vs === 'PASSED') return 'All checks passed.';
  if (vs === 'FLAGGED') return 'Line flagged by contract validation — see Summary for details.';
  if (vs === 'UNMATCHED') return 'Ingredient not matched to extracted contract lines.';
  if (vs === 'PENDING') return 'Validation pending — run validation.';
  if (vs) return `Validation status: ${vs}.`;
  const notes = (item.notes || '').trim();
  if (notes) return notes;
  if (item.reviewStatus === 'APPROVED') return 'Review approved.';
  if (item.status === 'Flagged') return 'Legacy row marked flagged.';
  return '';
}

/** When rate of change is 0%, prefer “no deviations” over generic “all checks passed” in the Summary column. */
function ingredientSummaryForDisplay(summary: string, rateOfChange: number | null | undefined): string {
  if (summary === 'All checks passed.' && rateOfChange === 0) {
    return 'No deviations detected';
  }
  return summary;
}

function buildManufacturingLineSummary(item: {
  agentSummary: string;
  status: string;
  noted: boolean;
  violations?: ViolationLite[];
  validationStatus?: string;
  reviewStatus?: string;
}): string {
  const agent = (item.agentSummary || '').trim();
  if (agent) return agent;
  if (item.violations?.length) {
    const parts = item.violations
      .map((v) => String(v.message || v.flag_code || 'Issue').trim())
      .filter(Boolean);
    if (parts.length) return parts.join(' · ');
  }
  const vs = (item.validationStatus || '').trim();
  if (vs === 'PASSED') return 'Line passed contract validation; no open flags.';
  if (vs === 'FLAGGED') return 'Line flagged by contract validation — see Summary for details.';
  if (vs === 'UNMATCHED') return 'Manufacturing line not matched to extracted contract lines.';
  if (vs === 'PENDING') return 'Validation pending — run validation.';
  if (vs) return `Validation status: ${vs}.`;
  if (item.noted) return `Noted line. Legacy status: ${item.status}.`;
  if (item.reviewStatus === 'APPROVED') return 'Review approved.';
  if (item.status === 'Flagged') return 'Legacy row marked flagged.';
  return `Legacy status: ${item.status}.`;
}

/** Single-line or clamped block; “Read more” only when text is long. */
function LineSummaryCell({ summary }: { summary: string }) {
  const [expanded, setExpanded] = useState(false);
  if (!summary) {
    return <span className="text-xs text-muted-foreground">—</span>;
  }
  const long = summary.length > 120;
  return (
    <div className="max-w-[240px]">
      <p
        className={`text-muted-foreground ${expanded ? '' : 'line-clamp-3'}`}
        style={{ fontSize: '0.6875rem', lineHeight: 1.35 }}
      >
        {summary}
      </p>
      {long && (
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="text-primary hover:underline mt-0.5"
          style={{ fontSize: '0.625rem' }}
        >
          {expanded ? 'Show less' : 'Read more'}
        </button>
      )}
    </div>
  );
}

// Helpers: period strings from API are usually "Mon-YYYY" (Python %b-%Y); support ISO and full month names.
const monthMap: Record<string, number> = {
  Jan: 1,
  Feb: 2,
  Mar: 3,
  Apr: 4,
  May: 5,
  Jun: 6,
  Jul: 7,
  Aug: 8,
  Sep: 9,
  Sept: 9,
  Oct: 10,
  Nov: 11,
  Dec: 12,
};

const fullMonthToNum: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};

const reverseMonthMap = Object.fromEntries(
  Object.entries(monthMap).map(([k, v]) => [v, k])
) as Record<number, string>;

function parsePeriodYearMonth(period: string): { year: number; month: number } | null {
  const s = (period || '').trim();
  if (!s) return null;

  const iso = /^(\d{4})-(\d{1,2})$/.exec(s);
  if (iso) {
    const year = parseInt(iso[1], 10);
    const month = parseInt(iso[2], 10);
    if (!isNaN(year) && month >= 1 && month <= 12) return { year, month };
  }

  const abbr = /^([A-Za-z]{3})-(\d{4})$/.exec(s);
  if (abbr) {
    const mon =
      abbr[1].charAt(0).toUpperCase() + abbr[1].slice(1).toLowerCase();
    const month = monthMap[mon];
    const year = parseInt(abbr[2], 10);
    if (month && !isNaN(year)) return { year, month };
  }

  const full = /^([A-Za-z]+)-(\d{4})$/.exec(s);
  if (full) {
    const month = fullMonthToNum[full[1].toLowerCase()];
    const year = parseInt(full[2], 10);
    if (month && !isNaN(year)) return { year, month };
  }

  return null;
}

function getNextMonth(period: string): string {
  const parsed = parsePeriodYearMonth(period);
  if (!parsed) return 'Next Month';

  let { month, year } = parsed;
  month += 1;
  if (month > 12) {
    month = 1;
    year += 1;
  }

  const label = reverseMonthMap[month];
  if (!label) return 'Next Month';
  return `${label}-${year}`;
}

function periodSortValue(period: string): number {
  const parsed = parsePeriodYearMonth(period);
  if (!parsed) return 0;
  return parsed.year * 100 + parsed.month;
}

/** Same vendor + product line — monthly siblings; contract can hold many product lines. */
function sameCostModelFamilyRow(
  cm: { vendor_id?: string; product_id?: string | null },
  m: { vendor_id?: string; product_id?: string | null }
): boolean {
  if (String(cm.vendor_id ?? '') !== String(m.vendor_id ?? '')) return false;
  return String(cm.product_id ?? '') === String(m.product_id ?? '');
}

export function CostModelDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [model, setModel] = useState<any>(null);
  const [siblingModels, setSiblingModels] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState<LineItemTab>('Raw Materials');
  const [ingredientItems, setIngredientItems] = useState<any[]>([]);
  const [manufacturingItems, setManufacturingItems] = useState<any[]>([]);
  const [freightItems, setFreightItems] = useState<any[]>([]);
  const [deliveredItems, setDeliveredItems] = useState<any[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  /** Hidden until validation completes for this cost model (see pending ref when route changes after modal validate). */
  const [showValidationPanel, setShowValidationPanel] = useState(false);
  const pendingShowValidationPanelForModelId = useRef<string | null>(null);
  const [validationPanelWidth, setValidationPanelWidth] = useState(VALIDATION_PANEL_DEFAULT_W);
  const [validationPanelCollapsed, setValidationPanelCollapsed] = useState(false);
  const validationPanelWidthRef = useRef(VALIDATION_PANEL_DEFAULT_W);
  /** Arrow control: small drag = resize width; click/release without drag = collapse (expanded) / expand (collapsed). */
  const validationSplitterRef = useRef<{
    pointerId: number;
    mode: 'pending_toggle' | 'resizing';
    startX: number;
    startW: number;
  } | null>(null);
  const [showMonthDropdown, setShowMonthDropdown] = useState(false);
  const [showRunModal, setShowRunModal] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isMainValidating, setIsMainValidating] = useState(false);
  const [isExtracting, setIsExtracting] = useState(false);
  const [isApproving, setIsApproving] = useState(false);
  const [validationReportId, setValidationReportId] = useState<string | null>(null);
  /** After Edit data → Save, hide per-line SUMMARY until user runs validation again. */
  const [suppressIngredientSummary, setSuppressIngredientSummary] = useState(false);
  const preserveIngredientSummarySuppressRef = useRef(false);
  const [validationOverallSummary, setValidationOverallSummary] = useState('');
  const [validationSummaryExpanded, setValidationSummaryExpanded] = useState(true);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const loadModelGenerationRef = useRef(0);

  const loadModel = useCallback(async (mid: string) => {
    const gen = ++loadModelGenerationRef.current;
    const m = await fetchCostModelById(mid);
    if (gen !== loadModelGenerationRef.current) return;
    if (!m) {
      toast.error('Cost model not found');
      return;
    }
    setModel(m);
    const ing = Array.isArray(m.ingredient_line_items)
      ? m.ingredient_line_items.map((r: Record<string, unknown>) => mapIngredientRow(r))
      : [];
    const mfg = Array.isArray(m.manufacturing_line_items)
      ? m.manufacturing_line_items.map((r: Record<string, unknown>) => mapManufacturingRow(r))
      : [];
    const fr = Array.isArray(m.freight_line_items)
      ? m.freight_line_items.map((r: Record<string, unknown>) => mapFreightRow(r))
      : [];
    const del = Array.isArray(m.delivered_pricing_items)
      ? m.delivered_pricing_items.map((r: Record<string, unknown>) => mapDeliveredRow(r))
      : [];
    setIngredientItems(ing);
    setManufacturingItems(mfg);
    setFreightItems(fr);
    setDeliveredItems(del);

    try {
      const siblings = await fetchCostModelVersions(mid);
      if (gen !== loadModelGenerationRef.current) return;
      setSiblingModels(siblings.length ? siblings : [m]);
    } catch {
      setSiblingModels([m]);
    }
  }, []);

  useEffect(() => {
    if (!id) return;
    loadModel(id).catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to load cost model'));
  }, [id, loadModel]);

  useEffect(() => {
    validationPanelWidthRef.current = validationPanelWidth;
  }, [validationPanelWidth]);

  useEffect(() => {
    if (!id) return;
    if (preserveIngredientSummarySuppressRef.current) {
      preserveIngredientSummarySuppressRef.current = false;
    } else {
      setSuppressIngredientSummary(false);
    }
    if (pendingShowValidationPanelForModelId.current === id) {
      setShowValidationPanel(true);
      setValidationPanelCollapsed(false);
      pendingShowValidationPanelForModelId.current = null;
      return;
    }
    setShowValidationPanel(false);
    setValidationPanelCollapsed(false);
    setValidationPanelWidth(VALIDATION_PANEL_DEFAULT_W);
  }, [id]);

  useEffect(() => {
    if (!id) return;
    fetchCostModelValidationReport(id)
      .then((r) => {
        if (r?.validation_id) setValidationReportId(String(r.validation_id));
        else setValidationReportId(null);
        const sj = r?.summary?.summary_json as { overall_summary?: string } | undefined;
        const os =
          (typeof sj?.overall_summary === 'string' ? sj.overall_summary : '') ||
          (typeof r?.summary?.overall_summary === 'string' ? r.summary.overall_summary : '');
        setValidationOverallSummary(os || '');
      })
      .catch(() => {
        setValidationReportId(null);
        setValidationOverallSummary('');
      });
  }, [id, model?.status]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowMonthDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const handleSwitchModel = (modelId: string) => {
    setShowMonthDropdown(false);
    setSuppressIngredientSummary(false);
    navigate(`/cost-models/${modelId}`);
  };

  const handleDeleteCurrentModel = async () => {
    if (!model?.id || isDeleting) return;

    const label = model?.period || model?.name || 'this month';
    const confirmed = window.confirm(`Delete cost model for ${label}? This action cannot be undone.`);
    if (!confirmed) return;

    setIsDeleting(true);
    try {
      await deleteCostModel(String(model.id));
      toast.success(`Deleted cost model for ${label}`);

      const remaining = siblingModels.filter((s) => s.id !== model.id);
      if (remaining.length > 0) {
        const sortedRem = [...remaining].sort(
          (a, b) => periodSortValue(a.period || '') - periodSortValue(b.period || '')
        );
        const latest = sortedRem[sortedRem.length - 1];
        navigate(`/cost-models/${latest.id}`);
      } else {
        navigate('/cost-models');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete cost model');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRunValidationCurrentModel = async () => {
    if (!model?.id || !id || isMainValidating) return;

    const allowed = await ensureLinkedContractActiveForValidation(model.contract_id);
    if (!allowed) return;

    const prevGate = previousCostModelApprovedForValidationGate(model, siblingModels);
    if (!prevGate.ok) {
      toast.error(prevGate.reason ?? 'Previous cost model must be approved first.');
      return;
    }

    setIsMainValidating(true);
    try {
      const result = await runCostModelValidation(String(model.id), {}, undefined, 'contract');
      if (result?.validation_id) {
        setValidationReportId(String(result.validation_id));
        setShowValidationPanel(true);
        setValidationPanelCollapsed(false);
        setSuppressIngredientSummary(false);
      }
      const sj = result?.summary?.summary_json as { overall_summary?: string } | undefined;
      const os =
        (typeof sj?.overall_summary === 'string' ? sj.overall_summary : '') ||
        (typeof result?.summary?.overall_summary === 'string' ? result.summary.overall_summary : '');
      if (os) setValidationOverallSummary(os);
      toast.success(`Contract validation complete: ${result.status} (${result.overall_score ?? 0}%).`);
      await loadModel(id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to run  validation');
    } finally {
      setIsMainValidating(false);
    }
  };

  const handleExtractLines = async () => {
    if (!model?.id || !id || isExtracting) return;
    setIsExtracting(true);
    try {
      await extractCostModel(String(model.id));
      toast.success('Line items extracted');
      await loadModel(id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Extraction failed');
    } finally {
      setIsExtracting(false);
    }
  };

  const handleApproveModel = async () => {
    if (!model?.id || !id || isApproving) return;
    setIsApproving(true);
    try {
      await approveCostModel(String(model.id));
      toast.success('Cost model approved');
      await loadModel(id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Approval failed — ensure every ingredient line is APPROVED');
    } finally {
      setIsApproving(false);
    }
  };

  const handleLineReview = async (lineId: string, reviewStatus: 'APPROVED' | 'PENDING') => {
    if (!id) return;
    try {
      await patchIngredientLineReview(lineId, { review_status: reviewStatus });
      toast.success(reviewStatus === 'APPROVED' ? 'Line approved' : 'Line marked for review');
      await loadModel(id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const handleManufacturingLineReview = async (lineId: string, reviewStatus: 'APPROVED' | 'PENDING') => {
    if (!id) return;
    try {
      await patchManufacturingLineReview(lineId, { review_status: reviewStatus });
      toast.success(reviewStatus === 'APPROVED' ? 'Line approved' : 'Line marked for review');
      await loadModel(id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    }
  };

  if (!model) return <div className="flex items-center justify-center h-64 text-muted-foreground">Loading cost model...</div>;

  const totalIngredientCost = ingredientItems.reduce((sum, i) => sum + (Number(i.totalCost) || 0), 0);
  const ingredientCompliant = ingredientItems.filter(
    (i) => i.reviewStatus === 'APPROVED' || i.status === 'Approved'
  ).length;
  const ingredientNonCompliant = ingredientItems.length - ingredientCompliant;
  const mfgCompliant = manufacturingItems.filter(
    (i) => i.reviewStatus === 'APPROVED' || i.status === 'Approved'
  ).length;
  const mfgNonCompliant = manufacturingItems.length - mfgCompliant;
  const totalItems = ingredientItems.length + manufacturingItems.length + freightItems.length + deliveredItems.length;
  const overallCompliant = ingredientCompliant + mfgCompliant;
  const overallNonCompliant = ingredientNonCompliant + mfgNonCompliant;

  const sortedSiblings = [...siblingModels].sort((a, b) => {
    return periodSortValue(a.period || '') - periodSortValue(b.period || '');
  });

  // Determine the latest month across siblings to figure out "next month"
  const latestSibling = sortedSiblings[sortedSiblings.length - 1];
  const nextMonthLabel = latestSibling?.period ? getNextMonth(latestSibling.period) : 'Next Month';

  const tabs: { key: LineItemTab; label: string }[] = [
    { key: 'Raw Materials', label: 'Raw Materials' },
    { key: 'manufacturing', label: 'Manufacturing' },
    { key: 'freight', label: 'Freight' },
    { key: 'delivered', label: 'Total Cost' },
  ];

  return (
    <div>
      {/* Top Header Bar */}
      <Breadcrumbs
        items={[
          { label: 'Dashboard', path: '/' },
          { label: 'Cost Models', path: '/cost-models' },
          {
            label: [model.vendor_name, model.product_name].filter(Boolean).join(' · ') || 'Detail',
          },
        ]}
      />

      <div className="bg-card rounded-xl border border-border shadow-sm px-3 py-3 mb-3">
        <div className="flex items-start justify-between gap-6 flex-wrap">
          {/* Left: Title & Meta */}
          <div className="flex-1 min-w-[300px]">
            <h1 className="text-foreground" style={{ fontSize: '1.25rem', fontWeight: 600, letterSpacing: '-0.01em' }}>
              {model.vendor_name}
              {model.product_name ? ` · ${model.product_name}` : ''}
            </h1>
            <p className="text-muted-foreground mt-1" style={{ fontSize: '0.8125rem' }}>
              {model.contract_ref || model.contract_id
                ? `Contract: ${model.contract_ref || model.contract_id}`
                : 'No contract'}{' '}
              
            </p>

            {model.status === 'UPLOADED' && (
              <div className="mt-3 p-3 rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800">
                <p className="text-foreground" style={{ fontSize: '0.8125rem' }}>
                  File uploaded to storage. Run extraction to parse ingredient and pricing lines.
                </p>
                <button
                  type="button"
                  onClick={handleExtractLines}
                  disabled={isExtracting}
                  className="mt-2 px-3 py-1.5 bg-primary text-primary-foreground rounded-lg text-sm font-medium disabled:opacity-50"
                >
                  {isExtracting ? 'Extracting…' : 'Extract line items'}
                </button>
              </div>
            )}
            
            {/* Metadata Row */}
            <div className="flex items-center gap-6 mt-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground/70" style={{ fontSize: '0.6875rem', fontWeight: 600, letterSpacing: '0.05em' }}>STATUS</span>
                <StatusBadge status={model.status} />
              </div>

              
              
              <div>
                <div className="text-muted-foreground/70" style={{ fontSize: '0.6875rem', fontWeight: 600, letterSpacing: '0.05em' }}>INITIATED</div>
                <div className="text-foreground mt-0.5" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>
                  {model.uploaded_at || model.initiated_on
                    ? formatDate(String(model.uploaded_at || model.initiated_on))
                    : '—'}
                </div>
              </div>
              <div>
                <div className="text-muted-foreground/70" style={{ fontSize: '0.6875rem', fontWeight: 600, letterSpacing: '0.05em' }}>TARGET PERIOD</div>
                <div className="text-foreground mt-0.5" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{model.period || 'N/A'}</div>
              </div>
            </div>
          </div>

          {/* Right: Action Buttons */}
          <div className="flex items-center gap-2.5">
            <button
              onClick={handleDeleteCurrentModel}
              disabled={isDeleting}
              className="px-3 py-1 bg-white dark:bg-[#1a1f2e] border border-red-200 dark:border-red-800/50 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 hover:border-red-300 dark:hover:border-red-700 rounded-lg transition-all shadow-sm hover:shadow active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ fontSize: '0.8125rem', fontWeight: 500 }}
            >
              <span className="flex items-center gap-1.5"><Trash2 className="w-3.5 h-3.5" /> {isDeleting ? 'Deleting...' : 'Delete'}</span>
            </button>

            <button
              type="button"
              onClick={handleApproveModel}
              disabled={
                isApproving ||
                model.status === 'APPROVED' ||
                model.status === 'Approved' ||
                model.status === 'UPLOADED'
              }
              className="px-3 py-1 bg-primary text-primary-foreground hover:bg-primary-dark rounded-lg transition-all shadow-sm active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
              style={{ fontSize: '0.8125rem', fontWeight: 600 }}
            >
              <span className="flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" /> {isApproving ? 'Approving…' : 'Approve & Publish'}
              </span>
            </button>
          </div>
        </div>
      </div>

      <div className={`flex items-start ${showValidationPanel ? 'gap-0' : 'gap-6'}`}>
        {/* Main Content */}
        <div className="flex-1 min-w-0">
          {/* Base Model Section */}
          <div className="bg-white dark:bg-[#111827] border border-[#E2E8F0] dark:border-[#1F2937] rounded-xl p-3 mb-3">
            {/* Title with Month Switcher */}
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                <h2 className="text-foreground" style={{ fontSize: '1rem', fontWeight: 600 }}>
                  Base Model ({model.period || '—'})
                </h2>

                {/* Month switcher: show whenever this model family is loaded (incl. single month) */}
                {sortedSiblings.length > 0 && (
                  <div className="relative" ref={dropdownRef}>
                    <button
                      onClick={() => setShowMonthDropdown(!showMonthDropdown)}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-secondary border border-border rounded-lg hover:bg-border transition-colors"
                      style={{ fontSize: '0.75rem', fontWeight: 500 }}
                    >
                      <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                      <span className="text-foreground">{model.period || '—'}</span>
                      <ChevronDown className={`w-3.5 h-3.5 text-muted-foreground transition-transform ${showMonthDropdown ? 'rotate-180' : ''}`} />
                    </button>

                    {showMonthDropdown && (
                      <div className="absolute top-full left-0 mt-1 w-64 bg-popover border border-border rounded-xl shadow-lg z-50 overflow-hidden">
                        <div className="px-3 py-2 border-b border-border">
                          <span className="text-muted-foreground" style={{ fontSize: '0.625rem', fontWeight: 600, letterSpacing: '0.05em' }}>MONTH VERSIONS (SAME VENDOR · PRODUCT)</span>
                        </div>
                        <div className="max-h-60 overflow-y-auto">
                          {sortedSiblings.map(s => (
                            <button
                              key={s.id}
                              onClick={() => handleSwitchModel(s.id)}
                              className={`w-full text-left px-3 py-2.5 flex items-center justify-between hover:bg-background transition-colors ${s.id === model.id ? 'bg-primary-light' : ''}`}
                            >
                              <div>
                                <div className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: s.id === model.id ? 600 : 400 }}>
                                  {s.period}
                                </div>
                                <div className="text-muted-foreground" style={{ fontSize: '0.625rem' }}>
                                  {s.version} · ${Number(s.total_cost || 0).toFixed(2)}
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                <StatusBadge status={s.status} />
                                {s.id === model.id && <Check className="w-3.5 h-3.5 text-primary" />}
                              </div>
                            </button>
                          ))}
                        </div>
                        <div className="border-t border-border px-3 py-2">
                          <button
                            onClick={() => { setShowMonthDropdown(false); setShowRunModal(true); }}
                            className="w-full flex items-center gap-2 px-3 py-2 text-primary hover:bg-primary-light rounded-lg transition-colors"
                            style={{ fontSize: '0.8125rem', fontWeight: 500 }}
                          >
                            <Plus className="w-4 h-4" /> Add {nextMonthLabel} Model
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Run next month + reopen validation summary (after first successful validation only) */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowRunModal(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-primary text-primary-foreground rounded-lg hover:bg-primary-dark transition-colors"
                  style={{ fontSize: '0.75rem', fontWeight: 500 }}
                >
                  <Plus className="w-3.5 h-3.5" /> Add {nextMonthLabel} Model
                </button>

                <button
                type="button"
                onClick={handleRunValidationCurrentModel}
                disabled={isMainValidating || model.status === 'UPLOADED'}
                title={model.status === 'UPLOADED' ? 'Extract line items first' : undefined}
                className="flex items-center gap-2 px-4 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary-dark transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                style={{ fontSize: '0.8125rem', fontWeight: 500 }}
              >
                <Zap className="w-3.5 h-3.5" /> {isMainValidating ? 'Running...' : 'Run validation'}
              </button>


                <button
                  type="button"
                  onClick={() => {
                    setShowValidationPanel(true);
                    setValidationPanelCollapsed(false);
                  }}
                  disabled={!validationReportId}
                  title={
                    validationReportId
                      ? 'Show validation summary'
                      : 'Run validation first to view the summary'
                  }
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-primary shadow-sm hover:bg-secondary disabled:pointer-events-none disabled:opacity-40"
                  aria-label="Show validation summary"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-4 gap-4 mb-3">

{/* 1. Total Raw Materials */}
<div className="bg-background border border-border rounded-lg p-4 flex items-center gap-4 h-[80px]">
  <div className="w-10 h-10 rounded-lg bg-blue-50 dark:bg-blue-900/30 flex items-center justify-center shrink-0">
    <Package className="w-5 h-5 text-blue-600 dark:text-blue-400" />
  </div>
  <div className="flex flex-col">
    <div className="text-muted-foreground text-sm">Total Raw Materials</div>
    <div className="text-foreground text-xl font-bold leading-tight">
      {ingredientItems.length}
    </div>
    <div className="text-muted-foreground text-[10px]">Line Items</div>
  </div>
</div>

{/* 2. Total FOB Price */}
<div className="bg-background border border-border rounded-lg p-4 flex items-center gap-4 h-[80px]">
  <div className="w-10 h-10 rounded-lg bg-green-50 dark:bg-green-900/30 flex items-center justify-center shrink-0">
    <DollarSign className="w-5 h-5 text-green-600 dark:text-green-400" />
  </div>
  <div className="flex flex-col">
    <div className="text-muted-foreground text-sm">Total FOB Price</div>
    <div className="text-foreground text-xl font-bold leading-tight">
      ${(model.total_fob_price || 0).toFixed(2)}
    </div>
    <div className="text-muted-foreground text-[10px]">FOB pricing</div>
  </div>
</div>

{/* 3. Raw Materials Cost */}
<div className="bg-background border border-border rounded-lg p-4 flex items-center gap-4 h-[80px]">
  <div className="w-10 h-10 rounded-lg bg-emerald-50 dark:bg-emerald-900/30 flex items-center justify-center shrink-0">
    <CheckCircle className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
  </div>
  <div className="flex flex-col">
    <div className="text-muted-foreground text-sm">Raw Materials Cost</div>
    <div className="text-foreground text-xl font-bold leading-tight">
      ${totalIngredientCost.toFixed(2)}
    </div>
    <div className="text-muted-foreground text-[10px]">Total cost</div>
  </div>
</div>

{/* 4. Period */}
<div className="bg-background border border-border rounded-lg p-4 flex items-center gap-4 h-[80px]">
  <div className="w-10 h-10 rounded-lg bg-red-50 dark:bg-red-900/30 flex items-center justify-center shrink-0">
    <AlertTriangle className="w-5 h-5 text-red-500 dark:text-red-400" />
  </div>
  <div className="flex flex-col">
    <div className="text-muted-foreground text-sm">Period</div>
    <div className="text-foreground text-xl font-bold leading-tight">
      {model.period || '—'}
    </div>
    <div className="text-muted-foreground text-[10px]">Production period</div>
  </div>
</div>

</div>

          

            {/* Section Header + Tabs */}
            <div className="border border-border rounded-xl overflow-hidden">
              <div className="px-5 pt-4 pb-0 bg-card">
                <div className="flex items-center justify-between mb-1">
                  <div>
                    <h3 className="text-foreground" style={{ fontSize: '0.9375rem', fontWeight: 600 }}>
                      {activeTab === 'Raw Materials' && 'Raw Material Breakdown'}
                      {activeTab === 'manufacturing' && 'Manufacturing Costs'}
                      {activeTab === 'freight' && 'Freight Costs'}
                      {activeTab === 'delivered' && 'Total Cost'}
                    </h3>
                    <p className="text-muted-foreground mt-0.5" style={{ fontSize: '0.75rem' }}>
                      {activeTab === 'Raw Materials' && `Cost model pricing for ${model.period || 'this'} production period with AI validation results`}
                      {activeTab === 'manufacturing' && `Manufacturing cost breakdown for ${model.period || 'this'} production period`}
                      {activeTab === 'freight' && `Freight matrix by location and order size for ${model.period || 'this period'}`}
                      {activeTab === 'delivered' && `Final delivered price per case by location for ${model.period || 'this period'}`}
                    </p>
                  </div>
                  <div className="flex items-center bg-secondary rounded-lg p-0.5">
                    {tabs.map(t => (
                      <button
                        key={t.key}
                        onClick={() => setActiveTab(t.key)}
                        className={`px-3 py-1.5 rounded-md transition-all ${
                          activeTab === t.key
                            ? 'bg-card text-foreground shadow-sm'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                        style={{ fontSize: '0.75rem', fontWeight: activeTab === t.key ? 500 : 400 }}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                {activeTab === 'Raw Materials' && (
                  <div className="relative mt-3 mb-3">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <input
                      type="text"
                      placeholder="Search Raw Materials..."
                      value={searchQuery}
                      onChange={e => setSearchQuery(e.target.value)}
                      className="w-full pl-9 pr-3 py-2 bg-background border border-border rounded-lg text-foreground placeholder-muted-foreground"
                      style={{ fontSize: '0.8125rem' }}
                    />
                  </div>
                )}
              </div>

              {activeTab === 'Raw Materials' && (
                <RawMaterialsTab
                  items={ingredientItems}
                  searchQuery={searchQuery}
                  totalCost={totalIngredientCost}
                  onLineReview={handleLineReview}
                  showLineValidationSummary={Boolean(validationReportId) && !suppressIngredientSummary}
                  contractId={model?.contract_id ? String(model.contract_id) : undefined}
                />
              )}
              {activeTab === 'manufacturing' && (
                <ManufacturingTab
                  items={manufacturingItems}
                  onLineReview={handleManufacturingLineReview}
                  showLineValidationSummary={Boolean(validationReportId) && !suppressIngredientSummary}
                  contractId={model?.contract_id ? String(model.contract_id) : undefined}
                />
              )}
              {activeTab === 'freight' && (
                <FreightTab items={freightItems} />
              )}
              {activeTab === 'delivered' && (
                <DeliveredPricingTab items={deliveredItems} />
              )}
            </div>
          </div>
        </div>

        {/* Right — validation summary: resize (drag left edge), collapse toggle (always visible on left) */}
        {showValidationPanel && (
          <div
            className={`relative shrink-0 self-start border border-border rounded-r-lg bg-card shadow-sm ${
              validationPanelCollapsed ? 'min-h-[7rem]' : ''
            }`}
            style={{
              width: validationPanelCollapsed ? VALIDATION_PANEL_COLLAPSED_W : validationPanelWidth,
            }}
          >
            <button
              type="button"
              aria-expanded={!validationPanelCollapsed}
              aria-label={
                validationPanelCollapsed
                  ? 'Expand validation summary'
                  : 'Resize summary width (drag) or collapse (click)'
              }
              title={
                validationPanelCollapsed
                  ? 'Show summary'
                  : 'Drag left or right to change width; quick click to collapse'
              }
              className={`absolute left-0 top-1/2 z-30 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-md hover:bg-secondary hover:text-foreground touch-none select-none ${
                validationPanelCollapsed ? '' : 'cursor-col-resize active:cursor-col-resize'
              }`}
              onClick={
                validationPanelCollapsed
                  ? () => {
                      setValidationPanelCollapsed(false);
                    }
                  : undefined
              }
              onPointerDown={
                validationPanelCollapsed
                  ? undefined
                  : (e) => {
                      e.preventDefault();
                      validationSplitterRef.current = {
                        pointerId: e.pointerId,
                        mode: 'pending_toggle',
                        startX: e.clientX,
                        startW: validationPanelWidthRef.current,
                      };
                      (e.currentTarget as HTMLButtonElement).setPointerCapture(e.pointerId);
                    }
              }
              onPointerMove={
                validationPanelCollapsed
                  ? undefined
                  : (e) => {
                      const s = validationSplitterRef.current;
                      if (!s || e.pointerId !== s.pointerId) return;
                      const dx = s.startX - e.clientX;
                      if (s.mode === 'pending_toggle' && Math.abs(dx) > 6) {
                        s.mode = 'resizing';
                        document.body.style.cursor = 'col-resize';
                        document.body.style.userSelect = 'none';
                      }
                      if (s.mode === 'resizing') {
                        const next = Math.min(
                          VALIDATION_PANEL_MAX_W,
                          Math.max(VALIDATION_PANEL_MIN_W, s.startW + dx),
                        );
                        setValidationPanelWidth(next);
                      }
                    }
              }
              onPointerUp={
                validationPanelCollapsed
                  ? undefined
                  : (e) => {
                      const s = validationSplitterRef.current;
                      if (!s || e.pointerId !== s.pointerId) return;
                      try {
                        (e.currentTarget as HTMLButtonElement).releasePointerCapture(e.pointerId);
                      } catch {
                        /* released */
                      }
                      if (s.mode === 'pending_toggle') {
                        setValidationPanelCollapsed(true);
                      }
                      validationSplitterRef.current = null;
                      document.body.style.removeProperty('cursor');
                      document.body.style.removeProperty('user-select');
                    }
              }
              onPointerCancel={
                validationPanelCollapsed
                  ? undefined
                  : (e) => {
                      const s = validationSplitterRef.current;
                      if (!s || e.pointerId !== s.pointerId) return;
                      try {
                        (e.currentTarget as HTMLButtonElement).releasePointerCapture(e.pointerId);
                      } catch {
                        /* */
                      }
                      validationSplitterRef.current = null;
                      document.body.style.removeProperty('cursor');
                      document.body.style.removeProperty('user-select');
                    }
              }
            >
              {validationPanelCollapsed ? (
                <ChevronLeft className="h-4 w-4 shrink-0 pointer-events-none" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 pointer-events-none" />
              )}
            </button>

            {!validationPanelCollapsed && (
              <div className="h-fit pl-3 pr-3 pb-4 pt-4">
                <div className="flex items-start justify-between gap-2 mb-4 pl-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <Sparkles className="w-4 h-4 text-primary shrink-0" />
                    <span className="text-foreground leading-tight" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>
                      Automated Calculations & Comparison
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setShowValidationPanel(false);
                    }}
                    className="text-muted-foreground hover:text-foreground shrink-0 z-40 relative"
                    aria-label="Hide validation summary"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="mb-4">
                  <h4 className="text-foreground mb-2" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>Validation summary</h4>
                  <div className="text-muted-foreground mb-3" style={{ fontSize: '0.75rem', fontWeight: 500 }}>Contract rules & line checks</div>
                  {validationReportId && (
                    <Link
                      to={`/validation/${validationReportId}`}
                      className="text-primary hover:underline"
                      style={{ fontSize: '0.75rem', fontWeight: 500 }}
                    >
                      Open validation report →
                    </Link>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex items-start gap-2">
                    <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 mt-1.5 shrink-0" />
                    <span className="text-muted-foreground" style={{ fontSize: '0.75rem' }}>
                      Raw Materials: {ingredientCompliant} review-approved, {ingredientNonCompliant} pending / needs review
                    </span>
                  </div>
                  <div className="flex items-start gap-2">
                    <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 mt-1.5 shrink-0" />
                    <span className="text-muted-foreground" style={{ fontSize: '0.75rem' }}>
                      Manufacturing costs: {mfgCompliant} compliant, {mfgNonCompliant} non-compliant
                    </span>
                  </div>
                  <div className="flex items-start gap-2">
                    <div className="w-1.5 h-1.5 rounded-full bg-blue-500 mt-1.5 shrink-0" />
                    <span className="text-muted-foreground" style={{ fontSize: '0.75rem' }}>
                      Freight: {freightItems.length} locations configured
                    </span>
                  </div>
                  <div className="flex items-start gap-2">
                    <div className="w-1.5 h-1.5 rounded-full bg-primary mt-1.5 shrink-0" />
                    <span className="text-muted-foreground" style={{ fontSize: '0.75rem' }}>
                      Overall: {overallCompliant} compliant, {overallNonCompliant} non-compliant out of {totalItems} total items.
                    </span>
                  </div>
                </div>

                <div className="mt-4 border border-border rounded-lg overflow-hidden bg-background/50">
                  <button
                    type="button"
                    onClick={() => setValidationSummaryExpanded((e) => !e)}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left hover:bg-muted/60 transition-colors"
                  >
                    <span className="text-foreground font-medium" style={{ fontSize: '0.75rem' }}>
                      Overall validation summary (AI + rules)
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform ${validationSummaryExpanded ? 'rotate-180' : ''}`}
                    />
                  </button>
                  {validationSummaryExpanded && (
                    <div
                      className="px-3 pb-3 text-muted-foreground border-t border-border"
                      style={{ fontSize: '0.75rem', lineHeight: 1.45 }}
                    >
                      {validationOverallSummary.trim() ? (
                        <AgentSummaryRichText
                          text={validationOverallSummary}
                          contractId={
                            model?.contract_id ? String(model.contract_id) : undefined
                          }
                          className="whitespace-pre-wrap"
                        />
                      ) : (
                        <span className="italic">Run validation to generate a summary.</span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Run Next Month Modal */}
      {showRunModal && (
        <RunNextMonthModal
          nextMonth={nextMonthLabel}
          onClose={() => setShowRunModal(false)}
          onIngredientEditsSaved={() => {
            setSuppressIngredientSummary(true);
            preserveIngredientSummarySuppressRef.current = true;
          }}
          onUploadedAndValidated={(costModelId) => {
            const mid = costModelId || id;
            if (!mid) return;
            if (mid !== id) {
              navigate(`/cost-models/${mid}`);
            } else {
              preserveIngredientSummarySuppressRef.current = false;
              void loadModel(mid);
            }
          }}
        />
      )}
    </div>
  );
}

function RunNextMonthModal({
  nextMonth,
  onClose,
  onIngredientEditsSaved,
  onUploadedAndValidated,
}: {
  nextMonth: string;
  onClose: () => void;
  /** Edit data → Save only (not Run validation): parent may clear line SUMMARY until re-validate. */
  onIngredientEditsSaved?: () => void;
  /** Pass the cost model that was created or updated (next month id after manual save / upload). */
  onUploadedAndValidated?: (costModelId?: string) => void;
}) {
  const { id } = useParams();
  const navigate = useNavigate();
  const [vendorPricingMode, setVendorPricingMode] = useState<'upload' | 'edit' | null>(null);
  const [marketPricingMode, setMarketPricingMode] = useState<'upload' | 'edit' | 'extract' | null>(null);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [parsedData, setParsedData] = useState<any>(null);
  const [targetCostModelId, setTargetCostModelId] = useState<string | null>(id ?? null);
  const [isUploading, setIsUploading] = useState(false);
  const [editDataTab, setEditDataTab] = useState<'ingredients' | 'manufacturing' | 'freight' | 'totalCost'>('ingredients');
  const [editModelSnapshot, setEditModelSnapshot] = useState<any>(null);
  const [gridReloadKey, setGridReloadKey] = useState(0);
  const [isSavingEdits, setIsSavingEdits] = useState(false);
  const ingredientsGridRef = useRef<CostModelIngredientsGridHandle>(null);

  useEffect(() => {
    setTargetCostModelId(id ?? null);
  }, [id]);

  useEffect(() => {
    if (vendorPricingMode !== 'edit') {
      setEditModelSnapshot(null);
      return;
    }
    const mid = targetCostModelId || id;
    if (!mid) return;
    fetchCostModelById(mid)
      .then((m) => setEditModelSnapshot(m))
      .catch(() => setEditModelSnapshot(null));
  }, [vendorPricingMode, targetCostModelId, id]);

  const editCostModelId = targetCostModelId || id || '';

  const manufacturingPreview = Array.isArray(editModelSnapshot?.manufacturing_line_items)
    ? editModelSnapshot.manufacturing_line_items.map((r: Record<string, unknown>) => mapManufacturingRow(r))
    : [];
  const freightPreview = Array.isArray(editModelSnapshot?.freight_line_items)
    ? editModelSnapshot.freight_line_items.map((r: Record<string, unknown>) => mapFreightRow(r))
    : [];
  const deliveredPreview = Array.isArray(editModelSnapshot?.delivered_pricing_items)
    ? editModelSnapshot.delivered_pricing_items.map((r: Record<string, unknown>) => mapDeliveredRow(r))
    : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />

      {/* Modal */}
      <div
        className={`relative bg-card rounded-2xl shadow-2xl w-full mx-4 max-h-[90vh] min-h-0 flex flex-col ${
          vendorPricingMode === 'edit' ? 'max-w-[min(880px,92vw)]' : 'max-w-[640px]'
        }`}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-border shrink-0">
          <div>
            <h2 className="text-foreground" style={{ fontSize: '1.25rem', fontWeight: 600 }}>
              {vendorPricingMode === 'edit' ? `Edit data for ${nextMonth}` : `Add ${nextMonth} Model`}
            </h2>
            <p className="text-muted-foreground mt-0.5" style={{ fontSize: '0.8125rem' }}>
              {vendorPricingMode === 'edit'
                ? 'Review and adjust line items for this cost model'
                : 'Upload required documents to run and validate your cost model'}
            </p>
          </div>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors p-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        {vendorPricingMode === 'edit' ? (
          <>
            <div className="px-6 pt-4 border-b border-border shrink-0 flex flex-wrap gap-1">
              {(
                [
                  { key: 'ingredients', label: 'Raw materials' },
                  { key: 'manufacturing', label: 'Manufacturing' },
                  { key: 'freight', label: 'Freight' },
                  { key: 'totalCost', label: 'Total Cost' },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setEditDataTab(t.key)}
                  className={`px-3 py-2 rounded-t-lg border transition-colors ${
                    editDataTab === t.key
                      ? 'border-b-transparent border-border bg-card text-foreground font-medium'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                  style={{ fontSize: '0.8125rem' }}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-6 py-4">
              {editDataTab === 'ingredients' && editCostModelId ? (
                <div className="flex min-h-0 flex-1 flex-col">
                  <CostModelIngredientsGrid
                    ref={ingredientsGridRef}
                    costModelId={editCostModelId}
                    reloadKey={gridReloadKey}
                    manualNextMonthSourceId={id ?? undefined}
                  />
                </div>
              ) : null}
              {editDataTab === 'manufacturing' && (
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                  <div className="min-h-0 flex-1 overflow-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-t border-border bg-background">
                        {['ITEM', 'COST'].map((h) => (
                          <th key={h} className="text-left px-3 py-2.5">
                            <span className="text-muted-foreground" style={{ fontSize: '0.625rem', fontWeight: 600 }}>
                              {h}
                            </span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {manufacturingPreview.length === 0 ? (
                        <tr>
                          <td colSpan={2} className="px-3 py-6 text-muted-foreground text-center" style={{ fontSize: '0.8125rem' }}>
                            No manufacturing lines
                          </td>
                        </tr>
                      ) : (
                        manufacturingPreview.map((item: { id: string; item: string; cost: number }) => (
                          <tr key={item.id} className="border-b border-border">
                            <td className="px-3 py-2 text-foreground" style={{ fontSize: '0.8125rem' }}>
                              {item.item}
                            </td>
                            <td className="px-3 py-2 text-muted-foreground tabular-nums" style={{ fontSize: '0.8125rem' }}>
                              {item.cost.toFixed(2)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                  </div>
                </div>
              )}
              {editDataTab === 'freight' && (
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                  <div className="min-h-0 flex-1 overflow-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-t border-border bg-background">
                        {['LOCATION', 'FREIGHT PER CS'].map((h) => (
                          <th key={h} className="text-left px-3 py-2.5">
                            <span className="text-muted-foreground" style={{ fontSize: '0.625rem', fontWeight: 600 }}>
                              {h}
                            </span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {freightPreview.length === 0 ? (
                        <tr>
                          <td colSpan={2} className="px-3 py-6 text-muted-foreground text-center" style={{ fontSize: '0.8125rem' }}>
                            No freight lines
                          </td>
                        </tr>
                      ) : (
                        freightPreview.map(
                          (item: { id: string; freightLocation: string; freightPerCS: number }) => (
                            <tr key={item.id} className="border-b border-border">
                              <td className="px-3 py-2 text-foreground" style={{ fontSize: '0.8125rem' }}>
                                {item.freightLocation}
                              </td>
                              <td className="px-3 py-2 text-muted-foreground tabular-nums" style={{ fontSize: '0.8125rem' }}>
                                ${item.freightPerCS.toFixed(2)}
                              </td>
                            </tr>
                          )
                        )
                      )}
                    </tbody>
                  </table>
                  </div>
                </div>
              )}
              {editDataTab === 'totalCost' && (
                <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="space-y-3 max-w-md" style={{ fontSize: '0.8125rem' }}>
                  <div className="flex justify-between gap-4 border-b border-border pb-2">
                    <span className="text-muted-foreground">Ingredients cost</span>
                    <span className="text-foreground font-medium tabular-nums">
                      ${Number(editModelSnapshot?.ingredients_cost ?? 0).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4 border-b border-border pb-2">
                    <span className="text-muted-foreground">Total FOB price</span>
                    <span className="text-foreground font-medium tabular-nums">
                      ${Number(editModelSnapshot?.total_fob_price ?? 0).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-4 border-b border-border pb-2">
                    <span className="text-muted-foreground">Total cost (model)</span>
                    <span className="text-foreground font-semibold tabular-nums">
                      ${Number(editModelSnapshot?.total_cost ?? 0).toFixed(2)}
                    </span>
                  </div>
                  {deliveredPreview.length > 0 && (
                    <div className="pt-2">
                      <p className="text-muted-foreground mb-2" style={{ fontSize: '0.75rem' }}>
                        Delivered pricing
                      </p>
                      <ul className="space-y-1">
                        {deliveredPreview.map((d: { id: string; location: string; deliveredPricePerCS: number }) => (
                          <li key={d.id} className="flex justify-between gap-2">
                            <span>{d.location}</span>
                            <span className="tabular-nums">${d.deliveredPricePerCS.toFixed(2)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-border shrink-0 flex-wrap">
              <button
                type="button"
                onClick={() => setVendorPricingMode(null)}
                className="px-5 py-2.5 bg-card border border-border text-muted-foreground hover:bg-secondary rounded-lg transition-colors"
                style={{ fontSize: '0.8125rem', fontWeight: 500 }}
              >
                Back
              </button>
              <button
                type="button"
                disabled={isSavingEdits || !editCostModelId}
                onClick={async () => {
                  if (!ingredientsGridRef.current) return;
                  setIsSavingEdits(true);
                  try {
                    const newCostModelId = await ingredientsGridRef.current.saveEdits();
                    toast.success('Ingredient edits saved');
                    if (newCostModelId) {
                      setTargetCostModelId(newCostModelId);
                    }
                    const mid = newCostModelId || targetCostModelId || id;
                    if (mid) {
                      const m = await fetchCostModelById(mid);
                      setEditModelSnapshot(m);
                      setGridReloadKey((k) => k + 1);
                    }
                    onIngredientEditsSaved?.();
                    onUploadedAndValidated?.(mid ?? undefined);
                    onClose();
                  } catch (e) {
                    toast.error(e instanceof Error ? e.message : 'Save failed');
                  } finally {
                    setIsSavingEdits(false);
                  }
                }}
                className="px-5 py-2.5 bg-card border border-border text-foreground hover:bg-secondary rounded-lg transition-colors disabled:opacity-50"
                style={{ fontSize: '0.8125rem', fontWeight: 500 }}
              >
                {isSavingEdits ? 'Saving…' : 'Save'}
              </button>
            </div>
          </>
        ) : (
          <>
        {/* Content */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Vendor Pricing Section */}
          <div className="border border-border rounded-xl p-4">
            <h3 className="text-foreground mb-1" style={{ fontSize: '0.9375rem', fontWeight: 600 }}>Vendor Pricing</h3>
            <p className="text-muted-foreground mb-4" style={{ fontSize: '0.75rem' }}>Upload Excel or enter manually</p>

            <div className="grid grid-cols-2 gap-3 mb-3">
              <div>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  id="vendor-file-upload"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file || !id) return;

                    setVendorPricingMode('upload');
                    setUploadedFile(file);
                    setIsUploading(true);

                    try {
                      const formData = new FormData();
                      formData.append('file', file);

                      const data = await uploadCostModelNextMonth(id, formData);
                      setParsedData(data.parsed_data);
                      setTargetCostModelId(data.cost_model_id || id || null);
                      toast.success(
                        `Next period model created: ${data.ingredients_count} raw materials, ${data.manufacturing_count} manufacturing`
                      );
                      if (data.cost_model_id) {
                        navigate(`/cost-models/${data.cost_model_id}`);
                        onClose();
                      }
                    } catch (error) {
                      toast.error(error instanceof Error ? error.message : 'Failed to upload file');
                      setUploadedFile(null);
                      setParsedData(null);
                    } finally {
                      setIsUploading(false);
                    }
                  }}
                />
                <label
                  htmlFor="vendor-file-upload"
                  className={`flex items-center justify-center gap-2 px-4 py-2.5 border rounded-lg transition-all cursor-pointer ${
                    vendorPricingMode === 'upload'
                      ? 'border-primary bg-primary-light text-primary'
                      : 'border-border text-muted-foreground hover:border-muted-foreground'
                  }`}
                  style={{ fontSize: '0.8125rem', fontWeight: 500 }}
                >
                  <Upload className="w-4 h-4" /> {isUploading ? 'Uploading...' : 'Upload'}
                </label>
              </div>
              <button
                onClick={() => setVendorPricingMode('edit')}
                className={`flex items-center justify-center gap-2 px-4 py-2.5 border rounded-lg transition-all ${
                  vendorPricingMode === 'edit'
                    ? 'border-primary bg-primary-light text-primary'
                    : 'border-border text-muted-foreground hover:border-muted-foreground'
                }`}
                style={{ fontSize: '0.8125rem', fontWeight: 500 }}
              >
                <Pencil className="w-4 h-4" /> Manual Entry
              </button>
            </div>
          </div>

          {/* Info Banner */}
          <div className="flex items-start gap-3 p-3 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg">
            <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
            <p className="text-blue-700 dark:text-blue-300" style={{ fontSize: '0.75rem' }}>
              After uploading data, review and edit prices in the comparison grid. Only editable items can be changed.
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-border">
          <button
            onClick={onClose}
            className="px-5 py-2.5 bg-card border border-border text-muted-foreground hover:bg-secondary rounded-lg transition-colors"
            style={{ fontSize: '0.8125rem', fontWeight: 500 }}
          >
            Cancel
          </button>
        </div>
        </>
        )}
      </div>
    </div>
  );
}

// =================== Raw Materials TAB ===================
function IngredientLineSummaryCell({
  item,
  contractId,
  showLineValidationSummary,
  onReadMore,
}: {
  item: any;
  contractId?: string;
  showLineValidationSummary: boolean;
  onReadMore: (ingredient: string, text: string) => void;
}) {
  if (!showLineValidationSummary) {
    return <span className="text-xs text-muted-foreground"> </span>;
  }
  if (item.violations && item.violations.length > 0) {
    const fullText = item.violations
      .map((v: ViolationLite) => v.message || v.flag_code)
      .join(' · ');
    const agent = (item.agentSummary || '').trim();
    const modalText = [fullText, agent].filter(Boolean).join('\n\n');
    const plain = stripAgentSummaryTokens(modalText);
    const long = plain.length > 120;
    return (
      <div className="w-full min-w-0 max-w-[min(300px,28vw)] flex flex-col gap-1">
        <div
          className={`rounded-md border border-border/60 bg-muted/20 dark:bg-muted/10 px-2 py-1.5 text-left shadow-sm ${
            long ? 'max-h-[6.5rem] overflow-y-auto overscroll-contain [scrollbar-width:thin]' : ''
          }`}
          style={{ fontSize: '0.6875rem', lineHeight: 1.35 }}
        >
          <div className="text-muted-foreground break-words">
            <AgentSummaryRichText text={modalText} contractId={contractId} />
          </div>
        </div>
        {long ? (
          <button
            type="button"
            onClick={() => onReadMore(item.ingredient, modalText)}
            className="text-primary font-medium underline underline-offset-2 hover:opacity-90 p-0 border-0 bg-transparent cursor-pointer text-left w-fit"
            style={{ fontSize: '0.625rem' }}
          >
            Read more
          </button>
        ) : null}
      </div>
    );
  }
  const summary = ingredientSummaryForDisplay(
    buildIngredientLineSummary(item),
    item.rateOfChange as number | null | undefined,
  );
  const plain = stripAgentSummaryTokens(summary);
  const long = plain.length > 120;
  if (!long) {
    return (
      <div className="w-full min-w-0 max-w-[min(300px,28vw)]">
        <div
          className="text-muted-foreground rounded-md border border-transparent px-0.5"
          style={{ fontSize: '0.6875rem', lineHeight: 1.35 }}
        >
          <AgentSummaryRichText text={summary} contractId={contractId} />
        </div>
      </div>
    );
  }
  return (
    <div className="w-full min-w-0 max-w-[min(300px,28vw)] flex flex-col gap-1">
      <div
        className="rounded-md border border-border/60 bg-muted/20 dark:bg-muted/10 px-2 py-1.5 max-h-[6.5rem] overflow-y-auto overscroll-contain text-left [scrollbar-width:thin] shadow-sm"
        style={{ fontSize: '0.6875rem', lineHeight: 1.35 }}
      >
        <div className="text-muted-foreground break-words">
          <AgentSummaryRichText text={summary} contractId={contractId} />
        </div>
      </div>
      <button
        type="button"
        onClick={() => onReadMore(item.ingredient, summary)}
        className="text-primary font-medium underline underline-offset-2 hover:opacity-90 p-0 border-0 bg-transparent cursor-pointer text-left w-fit"
        style={{ fontSize: '0.625rem' }}
      >
        Read more
      </button>
    </div>
  );
}

function RawMaterialsTab({
  items,
  searchQuery,
  totalCost,
  onLineReview,
  showLineValidationSummary,
  contractId,
}: {
  items: any[];
  searchQuery: string;
  totalCost: number;
  onLineReview: (lineId: string, status: 'APPROVED' | 'PENDING') => void;
  /** When false, SUMMARY stays empty until the user runs contract validation. */
  showLineValidationSummary: boolean;
  /** Links [[term:…]] / [[cei:…]] in summaries to contract review. */
  contractId?: string;
}) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [summaryModal, setSummaryModal] = useState<{
    ingredient: string;
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!openMenuId) return;
    const close = (ev: MouseEvent) => {
      const t = ev.target as HTMLElement | null;
      if (t?.closest?.('[data-ingredient-action-menu]')) return;
      setOpenMenuId(null);
    };
    const id = window.setTimeout(() => {
      document.addEventListener('click', close);
    }, 0);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener('click', close);
    };
  }, [openMenuId]);

  const filtered = items.filter((i) =>
    !searchQuery || i.ingredient.toLowerCase().includes(searchQuery.toLowerCase())
  );



  return (
    <div>
      {summaryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-card rounded-lg border border-border p-5 w-full max-w-lg shadow-lg">
            <h2 className="text-lg font-semibold mb-3 text-foreground">
              {summaryModal.ingredient}
            </h2>

            <div className="text-sm text-foreground max-h-[min(70vh,480px)] overflow-y-auto overscroll-contain whitespace-pre-wrap break-words [scrollbar-width:thin] pr-1">
              <AgentSummaryRichText text={summaryModal.text} contractId={contractId} />
            </div>

            <div className="mt-4 text-right">
              <button
                type="button"
                className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm font-medium"
                onClick={() => setSummaryModal(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-t border-border bg-background">
              {['RAW MATERIALS', 'UNIT', 'QTY', 'UNIT COST', 'UNITS/CASE', 'TOTAL', 'PRIOR', 'RATE OF CHANGE', 'ALLOWABLE CHANGE', 'VALIDATION', 'REVIEW', 'SUMMARY', 'ACTION'].map(h => (
                <th key={h} className="text-left px-3 py-2.5 whitespace-nowrap">
                  <span className="text-muted-foreground" style={{ fontSize: '0.625rem', fontWeight: 600, letterSpacing: '0.05em' }}>{h}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((item) => {
              const rate = item.rateOfChange as number | null;
              const prior = item.priorCost as number | null;
              const canLineReview =
                item.validationStatus === 'FLAGGED' &&
                item.reviewStatus === 'PENDING';

              return (
              <tr key={item.id} className="border-b border-secondary dark:border-muted hover:bg-background transition-colors align-top">
                <td className="px-3 py-3 text-foreground align-top" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>
                  <div className="flex flex-col gap-0.5 min-w-0">
                    {contractId && item.contractExtractedIngredientId ? (
                      <Link
                        to={`/contracts/${contractId}/review?ingredient=${encodeURIComponent(item.contractExtractedIngredientId)}`}
                        className="text-foreground hover:text-primary hover:underline font-medium"
                      >
                        {item.ingredient}
                      </Link>
                    ) : (
                      <span>{item.ingredient}</span>
                    )}
                    {item.contractRef && (
                      <button type="button" className="text-primary mt-0.5 flex items-center gap-0.5 text-left" style={{ fontSize: '0.625rem' }}>
                        <Eye className="w-3 h-3 shrink-0" /> {item.contractRef}
                      </button>
                    )}
                  </div>
                </td>
                <td className="px-3 py-3 text-muted-foreground" style={{ fontSize: '0.75rem' }}>{item.unit}</td>
                <td className="px-3 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>{item.quantity}</td>
                <td className="px-3 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                  {item.unitCost.toFixed(5)}
                  {rate != null && rate > 0 && <span className="text-emerald-500 ml-1">&#8599;</span>}
                  {rate != null && rate < 0 && <span className="text-amber-600 ml-1">&#8600;</span>}
                </td>
                <td className="px-3 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>{item.unitsPerCase}</td>
                <td className="px-3 py-3 text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{item.totalCost.toFixed(2)}</td>
                <td className="px-3 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                  {prior != null ? prior.toFixed(2) : '—'}
                </td>
                <td className="px-3 py-3">
                  {rate == null ? (
                    <span className="text-xs text-muted-foreground">—</span>
                  ) : rate === 0 ? (
                    <span className="px-2 py-0.5 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 rounded" style={{ fontSize: '0.6875rem' }}>0.00%</span>
                  ) : (
                    <span className={`px-2 py-0.5 rounded ${Math.abs(rate) > 5 ? 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400' : 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400'}`} style={{ fontSize: '0.6875rem' }}>
                      {rate.toFixed(2)}%
                    </span>
                  )}
                </td>
                <td className="px-3 py-3 text-muted-foreground" style={{ fontSize: '0.75rem' }}>{item.allowableChangeFrequency}</td>
                <td className="px-3 py-3">
                  {item.validationStatus ? (
                    <span className="text-xs font-medium text-muted-foreground">{item.validationStatus}</span>
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </td>
                <td className="px-3 py-3">
                  {item.reviewStatus ? (
                    <StatusBadge status={item.reviewStatus === 'APPROVED' ? 'Approved' : 'Pending'} />
                  ) : (
                    <span className="text-xs text-muted-foreground">—</span>
                  )}
                </td>
                <td className="px-3 py-3 max-w-[260px] text-xs align-top">
                  <IngredientLineSummaryCell
                    item={item}
                    contractId={contractId}
                    showLineValidationSummary={showLineValidationSummary}
                    onReadMore={(ingredient, text) =>
                      setSummaryModal({ ingredient, text })
                    }
                  />
                </td>
                <td className="px-3 py-3 relative">
                  <div data-ingredient-action-menu className="inline-block">
                  <button
                    type="button"
                    className={`p-1.5 rounded-md border border-transparent ${
                      canLineReview
                        ? 'text-foreground hover:bg-muted'
                        : 'text-muted-foreground opacity-60 cursor-default'
                    }`}
                    title="Actions"
                    aria-haspopup="true"
                    aria-expanded={openMenuId === item.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenMenuId((cur) => (cur === item.id ? null : item.id));
                    }}
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>
                  {openMenuId === item.id && (
                    <div
                      className="absolute right-2 top-full mt-1 z-50 min-w-[10rem] rounded-lg border border-border bg-popover shadow-lg py-1"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={!canLineReview}
                        className="w-full text-left px-3 py-2 text-sm hover:bg-muted disabled:opacity-40 disabled:pointer-events-none"
                        onClick={() => {
                          if (!canLineReview) return;
                          onLineReview(item.id, 'APPROVED');
                          setOpenMenuId(null);
                        }}
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={!canLineReview}
                        className="w-full text-left px-3 py-2 text-sm hover:bg-muted disabled:opacity-40 disabled:pointer-events-none"
                        onClick={() => setOpenMenuId(null)}
                      >
                        Keep pending
                      </button>
                    </div>
                  )}
                  </div>
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="px-5 py-3 border-t border-border bg-background">
        <div className="flex items-center gap-3">
          <span className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>Total Ingredient Cost</span>
          <span className="text-foreground" style={{ fontSize: '0.9375rem', fontWeight: 700 }}>${totalCost.toFixed(2)}</span>
        </div>
      </div>
    </div>
  );

}

// =================== MANUFACTURING TAB ===================
function ManufacturingTab({
  items,
  onLineReview,
  showLineValidationSummary,
  contractId,
}: {
  items: any[];
  onLineReview: (lineId: string, status: 'APPROVED' | 'PENDING') => void;
  showLineValidationSummary: boolean;
  contractId?: string;
}) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [summaryModal, setSummaryModal] = useState<{ label: string; text: string } | null>(null);

  useEffect(() => {
    if (!openMenuId) return;
    const close = (ev: MouseEvent) => {
      const t = ev.target as HTMLElement | null;
      if (t?.closest?.('[data-mfg-action-menu]')) return;
      setOpenMenuId(null);
    };
    const id = window.setTimeout(() => {
      document.addEventListener('click', close);
    }, 0);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener('click', close);
    };
  }, [openMenuId]);

  return (
    <div>
      {summaryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
          <div className="bg-card rounded-lg border border-border p-5 w-full max-w-lg shadow-lg">
            <h2 className="text-lg font-semibold mb-3 text-foreground">{summaryModal.label}</h2>
            <div className="text-sm text-foreground max-h-[min(70vh,480px)] overflow-y-auto overscroll-contain whitespace-pre-wrap break-words [scrollbar-width:thin] pr-1">
              <AgentSummaryRichText text={summaryModal.text} contractId={contractId} />
            </div>
            <div className="mt-4 text-right">
              <button
                type="button"
                className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm font-medium"
                onClick={() => setSummaryModal(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-t border-border bg-background">
              {['ITEM', 'COST', 'PRIOR COST', 'RATE OF CHANGE', 'ALLOWABLE CHANGE', 'VALIDATION', 'REVIEW', 'SUMMARY', 'ACTION'].map((h) => (
                <th key={h} className="text-left px-3 py-2.5 whitespace-nowrap">
                  <span className="text-muted-foreground" style={{ fontSize: '0.625rem', fontWeight: 600, letterSpacing: '0.05em' }}>{h}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const canLineReview =
                item.validationStatus === 'FLAGGED' && item.reviewStatus === 'PENDING';
              return (
                <tr key={item.id} className="border-b border-secondary dark:border-muted hover:bg-background transition-colors align-top">
                  <td className="px-3 py-3 text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{item.item}</td>
                  <td className="px-3 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>{item.cost.toFixed(2)}</td>
                  <td className="px-3 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>{item.priorForCost.toFixed(2)}</td>
                  <td className="px-3 py-3">
                    <span
                      className={`px-2 py-0.5 rounded ${
                        item.rateOfChange === 0
                          ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400'
                          : item.rateOfChange > 5
                            ? 'bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400'
                            : 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400'
                      }`}
                      style={{ fontSize: '0.6875rem' }}
                    >
                      {item.rateOfChange.toFixed(1)}%
                    </span>
                  </td>
                  <td className="px-3 py-3 text-muted-foreground" style={{ fontSize: '0.75rem' }}>{item.allowableChangeFrequency}</td>
                  <td className="px-3 py-3">
                    {item.validationStatus ? (
                      <span className="text-xs font-medium text-muted-foreground">{item.validationStatus}</span>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    {item.reviewStatus ? (
                      <StatusBadge status={item.reviewStatus === 'APPROVED' ? 'Approved' : 'Pending'} />
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3 max-w-[240px] text-xs">
                    {!showLineValidationSummary ? (
                      <span className="text-xs text-muted-foreground"> </span>
                    ) : item.violations && item.violations.length > 0 ? (
                      (() => {
                        const fullText = item.violations
                          .map((v: ViolationLite) => v.message || v.flag_code)
                          .join(' · ');
                        const shortText = fullText.length > 40 ? fullText.slice(0, 40) : fullText;
                        return (
                          <span>
                            {shortText}
                            {fullText.length > 40 && (
                              <>
                                ...{' '}
                                <span
                                  className="text-blue-500 underline cursor-pointer"
                                  onClick={() =>
                                    setSummaryModal({
                                      label: item.item,
                                      text: fullText,
                                    })
                                  }
                                >
                                  Read more
                                </span>
                              </>
                            )}
                          </span>
                        );
                      })()
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {item.rateOfChange === 0 ? 'No deviations detected' : 'All Checks Passed'}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3 relative">
                    <div data-mfg-action-menu className="inline-block">
                      <button
                        type="button"
                        className={`p-1.5 rounded-md border border-transparent ${
                          canLineReview
                            ? 'text-foreground hover:bg-muted'
                            : 'text-muted-foreground opacity-60 cursor-default'
                        }`}
                        title="Actions"
                        aria-haspopup="true"
                        aria-expanded={openMenuId === item.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenMenuId((cur) => (cur === item.id ? null : item.id));
                        }}
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                      {openMenuId === item.id && (
                        <div
                          className="absolute right-2 top-full mt-1 z-50 min-w-[10rem] rounded-lg border border-border bg-popover shadow-lg py-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            disabled={!canLineReview}
                            className="w-full text-left px-3 py-2 text-sm hover:bg-muted disabled:opacity-40 disabled:pointer-events-none"
                            onClick={() => {
                              if (!canLineReview) return;
                              onLineReview(item.id, 'APPROVED');
                              setOpenMenuId(null);
                            }}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={!canLineReview}
                            className="w-full text-left px-3 py-2 text-sm hover:bg-muted disabled:opacity-40 disabled:pointer-events-none"
                            onClick={() => setOpenMenuId(null)}
                          >
                            Keep pending
                          </button>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// =================== FREIGHT TAB ===================
function FreightTab({ items }: { items: any[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr className="border-b border-t border-border bg-background">
            {['FREIGHT LOCATION', '<10,000 LBS', '20,000 LBS', 'FTL', 'TARGET ORDER/BRACKET', 'FREIGHT PER CS'].map(h => (
              <th key={h} className="text-left px-4 py-2.5 whitespace-nowrap">
                <span className="text-muted-foreground" style={{ fontSize: '0.625rem', fontWeight: 600, letterSpacing: '0.05em' }}>{h}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.map(item => (
            <tr key={item.id} className="border-b border-secondary dark:border-muted hover:bg-background transition-colors">
              <td className="px-4 py-3 text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{item.freightLocation}</td>
              <td className="px-4 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>${item.lessThan10000.toFixed(2)}</td>
              <td className="px-4 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>${item.twentyThousand.toFixed(2)}</td>
              <td className="px-4 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>${item.ftl.toFixed(2)}</td>
              <td className="px-4 py-3">
                <span className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>{item.targetOrderBracket}</span>
              </td>
              <td className="px-4 py-3 text-right">
                <span className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>${item.freightPerCS.toFixed(2)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// =================== DELIVERED PRICING TAB ===================
function DeliveredPricingTab({ items }: { items: any[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr className="border-b border-t border-border bg-background">
            <th className="text-left px-4 py-2.5">
              <span className="text-muted-foreground" style={{ fontSize: '0.625rem', fontWeight: 600, letterSpacing: '0.05em' }}>LOCATION</span>
            </th>
            <th className="text-right px-4 py-2.5">
              <span className="text-muted-foreground" style={{ fontSize: '0.625rem', fontWeight: 600, letterSpacing: '0.05em' }}>DELIVERED PRICE PER CS</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map(item => (
            <tr key={item.id} className="border-b border-secondary dark:border-muted hover:bg-background transition-colors">
              <td className="px-4 py-3 text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{item.location}</td>
              <td className="px-4 py-3 text-right">
                <span className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>${item.deliveredPricePerCS.toFixed(2)}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}