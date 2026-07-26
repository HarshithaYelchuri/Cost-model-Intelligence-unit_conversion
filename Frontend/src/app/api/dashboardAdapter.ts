/**
 * Maps backend dashboard DTOs (snake_case) to shapes expected by DashboardPage / Recharts.
 * Backend contract: see Backend/app/schemas/dashboard.py
 */
import type {
  KPIData,
  PendingAction,
  ActivityItem,
  QuickShortcut,
  SavingsData,
  TopVendorSpend,
} from '../data/dashboard';

function num(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && !Number.isNaN(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    if (!Number.isNaN(n)) return n;
  }
  return fallback;
}

function strId(v: unknown): string {
  if (v == null) return '';
  return String(v);
}

/** API shapes mirror FastAPI/Pydantic JSON (snake_case). */
export interface KPIApi {
  label: string;
  value: string;
  change: number;
  change_label: string;
  icon: string;
  path: string;
  sparkline: number[];
}

/** GET /dashboard/kpis — aggregated metrics + trends + MoM %. */
export interface TrendMonthPointApi {
  month: string;
  value: number;
}

export interface DashboardKpisApi {
  total_models: number;
  pending_models: number;
  approved_models: number;
  flagged_issues: number;
  trends: {
    total_models: TrendMonthPointApi[];
    pending_models: TrendMonthPointApi[];
    approved_models: TrendMonthPointApi[];
    flagged_issues: TrendMonthPointApi[];
  };
  percentage_change: {
    total_models: number | null;
    pending_models: number | null;
    approved_models: number | null;
    flagged_issues: number | null;
  };
}

export interface ValidationStatusApi {
  label: string;
  value: number;
  color: string;
}

export interface MonthlyTrendApi {
  month: string;
  approved: number;
  rejected: number;
  pending: number;
}

export interface CostModelStatusSliceApi {
  status: string;
  count: number;
}

export interface IngredientValidationByModelRowApi {
  cost_model_id: string;
  cost_model_name: string | null;
  passed: number;
  flagged: number;
  pending: number;
}

/** GET /dashboard/yearly-validation */
export interface YearlyValidationMonthRowApi {
  month: string;
  month_index: number;
  passed: number;
  flagged: number;
  pending: number;
}

export interface YearlyValidationApi {
  year: number;
  months: YearlyValidationMonthRowApi[];
}

/** GET /dashboard/cost-efficiency?month=Jan&year=2026 */
export interface CostEfficiencyApi {
  period_label: string;
  period_key: string;
  target: number;
  actual: number;
  savings: number;
  percentage: number;
  status: 'saving' | 'over_budget';
}

/** GET /dashboard/month-analytics */
export interface MonthDashboardAnalyticsApi {
  year: number;
  month: number;
  period_label: string;
  month_input: string;
  month_prefix: string;
  month_display: string;
  cost_model_status: CostModelStatusSliceApi[];
  ingredient_validation_by_model: IngredientValidationByModelRowApi[];
}

export interface QuickShortcutApi {
  id: string;
  label: string;
  description: string;
  icon: string;
  path: string;
  color: string;
}

export interface CostSavingsApi {
  label: string;
  current: number;
  target: number;
  unit: string;
  color: string;
}

export interface TopVendorSpendApi {
  vendor_id: string;
  vendor_name: string;
  spend: number;
  share: number;
  products: number;
}

export interface PendingActionApi {
  type: 'contract' | 'cost_model';
  id: string;
  reason: string;
  contract_name?: string | null;
  cost_model_name?: string | null;
  period?: string | null;
}

export interface PendingActionsListApi {
  total: number;
  items: PendingActionApi[];
}

export interface ActivityApi {
  id: string;
  text: string;
  time: string;
  user: string;
  created_at?: string;
  entity_id?: string | null;
}

export interface DashboardInsightsApi {
  title: string;
  body: string;
  cta_path: string;
  anomaly_cost_model_count: number | null;
}

/** Align insights payload with DashboardPage (handles optional fields / camelCase). */
export function normalizeDashboardInsights(
  row: DashboardInsightsApi | Record<string, unknown> | null | undefined,
): DashboardInsightsApi | null {
  if (row == null || typeof row !== 'object') return null;
  const raw = row as Record<string, unknown>;
  const ac = raw.anomaly_cost_model_count ?? raw.anomalyCostModelCount;
  return {
    title: String(raw.title ?? 'Insights Available'),
    body: String(raw.body ?? ''),
    cta_path: String(raw.cta_path ?? raw.ctaPath ?? '/validation'),
    anomaly_cost_model_count:
      ac === undefined || ac === null ? null : Math.round(num(ac, 0)),
  };
}

/** Full `GET /dashboard` payload (optional client use). */
export interface DashboardBundleApi {
  kpis: KPIApi[];
  pending_actions: PendingActionsListApi;
  recent_activity: ActivityApi[];
  validation_status: ValidationStatusApi[];
  monthly_trends: MonthlyTrendApi[];
  quick_shortcuts: QuickShortcutApi[];
  cost_savings: CostSavingsApi[];
  top_vendors: TopVendorSpendApi[];
  vendor_risk_bubbles: unknown[];
  insights: DashboardInsightsApi | null;
}

export function mapKpiToUi(row: KPIApi): KPIData {
  const raw = row as unknown as Record<string, unknown>;
  const changeLabel =
    (typeof raw.change_label === 'string' && raw.change_label) ||
    (typeof raw.changeLabel === 'string' && raw.changeLabel) ||
    'vs last month';
  const sparkRaw = row.sparkline ?? (raw.sparkline as number[] | undefined) ?? [];
  const sparkline = Array.isArray(sparkRaw) ? sparkRaw.map((x) => num(x, 0)) : [];
  return {
    label: String(row.label ?? ''),
    value: String(row.value ?? ''),
    change: num(row.change, 0),
    changeLabel,
    icon: String(row.icon ?? 'clock'),
    path: String(row.path ?? '/'),
    sparkline,
  };
}

/** Recharts Pie uses nameKey="name". */
export function mapValidationStatusToPie(row: ValidationStatusApi) {
  const raw = row as unknown as Record<string, unknown>;
  const label =
    (typeof raw.label === 'string' && raw.label) ||
    (typeof raw.name === 'string' && raw.name) ||
    '';
  return { name: label, value: Math.round(num(raw.value, 0)), color: String(raw.color ?? '#94A3B8') };
}

export function mapPendingActionToUi(row: PendingActionApi): PendingAction {
  const raw = row as unknown as Record<string, unknown>;
  const typ = String(raw.type ?? '');
  const kind: PendingAction['type'] =
    typ === 'cost_model' ? 'cost_model' : 'contract';
  const periodRaw = raw.period;
  const cn = raw.contract_name ?? raw.contractName;
  const cmn = raw.cost_model_name ?? raw.costModelName;
  return {
    id: strId(raw.id),
    type: kind,
    contractName:
      kind === 'contract' && cn != null && String(cn).trim() !== ''
        ? String(cn)
        : undefined,
    costModelName:
      kind === 'cost_model' && cmn != null && String(cmn).trim() !== ''
        ? String(cmn)
        : undefined,
    reason: String(raw.reason ?? ''),
    period:
      periodRaw != null && String(periodRaw).trim() !== ''
        ? String(periodRaw)
        : undefined,
  };
}

export function mapActivityToUi(row: ActivityApi): ActivityItem {
  const raw = row as unknown as Record<string, unknown>;
  return {
    id: strId(raw.id),
    text: String(raw.text ?? ''),
    time: String(raw.time ?? ''),
    user: raw.user != null && String(raw.user).trim() !== '' ? String(raw.user) : 'System',
  };
}

export function mapQuickShortcutToUi(row: QuickShortcutApi): QuickShortcut {
  const raw = row as unknown as Record<string, unknown>;
  return {
    id: String(raw.id ?? ''),
    label: String(raw.label ?? ''),
    description: String(raw.description ?? ''),
    icon: String(raw.icon ?? 'upload'),
    path: String(raw.path ?? '/'),
    color: String(raw.color ?? '#A5B4FC'),
  };
}

export function mapCostSavingsToUi(row: CostSavingsApi): SavingsData {
  const raw = row as unknown as Record<string, unknown>;
  return {
    label: String(raw.label ?? ''),
    current: num(raw.current, 0),
    target: Math.max(num(raw.target, 1), 1),
    color: String(raw.color ?? '#A5B4FC'),
  };
}

export function mapTopVendorToUi(row: TopVendorSpendApi): TopVendorSpend {
  const raw = row as unknown as Record<string, unknown>;
  return {
    vendorId: strId(raw.vendor_id ?? raw.vendorId),
    vendor: String(raw.vendor_name ?? raw.vendor ?? ''),
    spend: num(raw.spend, 0),
    share: Math.round(num(raw.share, 0)),
    products: Math.round(num(raw.products, 0)),
  };
}

/** Normalize monthly trend rows (counts may arrive as strings from some encoders). */
export function mapMonthlyTrendToChart(row: MonthlyTrendApi): MonthlyTrendApi {
  const raw = row as unknown as Record<string, unknown>;
  return {
    month: String(raw.month ?? ''),
    approved: Math.round(num(raw.approved, 0)),
    rejected: Math.round(num(raw.rejected, 0)),
    pending: Math.round(num(raw.pending, 0)),
  };
}
