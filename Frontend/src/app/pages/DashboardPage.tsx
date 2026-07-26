import { useState, useEffect, useMemo, useCallback, useRef, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  Clock, CheckCircle, AlertTriangle, Timer, Upload, ArrowRight, Activity,
  Building2, ShieldCheck, BarChart3, TrendingUp, TrendingDown, Sparkles,
  FileUp, MessageSquare, XCircle, CheckCircle2,
  PlusCircle, Eye, Zap, CalendarDays, Package, Percent, ChevronRight, FileText,
} from 'lucide-react';
import {
  PieChart, Pie, Cell, ResponsiveContainer, Tooltip, LineChart, Line,
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
} from 'recharts';
import { Card, Button, Skeleton, formatCurrency } from '../components/ui-shared';
import {
  fetchDashboardKpis,
  fetchPendingActions,
  fetchRecentActivity,
  fetchMonthDashboardAnalytics,
  fetchYearlyValidation,
  fetchCostEfficiency,
  fetchQuickShortcuts,
  fetchTopVendorSpend,
  fetchDashboardInsights,
} from '../api/apiClient';
import type {
  DashboardInsightsApi,
  DashboardKpisApi,
  MonthDashboardAnalyticsApi,
  YearlyValidationApi,
  CostEfficiencyApi,
} from '../api/dashboardAdapter';
import {
  mapActivityToUi,
  mapCostSavingsToUi,
  mapPendingActionToUi,
  mapQuickShortcutToUi,
  mapTopVendorToUi,
  normalizeDashboardInsights,
} from '../api/dashboardAdapter';
import type {
  PendingAction,
  ActivityItem,
  QuickShortcut,
  TopVendorSpend,
} from '../data/dashboard';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import { DndProvider, useDrag, useDrop } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';

// --- Icon maps ---
const kpiIconMap: Record<string, any> = {
  package: Package,
  clock: Clock,
  'check-circle': CheckCircle,
  'alert-triangle': AlertTriangle,
  timer: Timer,
};

/** Order: Total → Pending → Approved → Flagged */
const DASHBOARD_KPI_DEFS = [
  { key: 'total_models' as const, label: 'Total Cost Models', subtitle: 'System growth', path: '/cost-models', icon: 'package', badWhenUp: false },
  { key: 'pending_models' as const, label: 'Pending Cost Models', subtitle: 'Backlog status', path: '/cost-models', icon: 'clock', badWhenUp: true },
  { key: 'approved_models' as const, label: 'Approved Cost Models', subtitle: 'Completed models', path: '/cost-models', icon: 'check-circle', badWhenUp: false },
  { key: 'flagged_issues' as const, label: 'Flagged Issues', subtitle: 'Validation risks', path: '/validation', icon: 'alert-triangle', badWhenUp: true },
];

function momDisplay(p: number | null | undefined): { text: string; arrow: 'up' | 'down' | 'flat' | 'none' } {
  if (p === null || p === undefined || Number.isNaN(p)) return { text: '-', arrow: 'none' };
  if (p === 0) return { text: '0%', arrow: 'flat' };
  if (p > 0) return { text: `+${p}%`, arrow: 'up' };
  return { text: `${Math.abs(p)}%`, arrow: 'down' };
}

function momColorClass(p: number | null | undefined, badWhenUp: boolean): string {
  if (p === null || p === undefined || p === 0 || Number.isNaN(p)) return 'text-muted-foreground';
  const up = p > 0;
  const good = badWhenUp ? !up : up;
  return good ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400';
}

function KpiTrendSparkline({ points, stroke }: { points: { month: string; value: number }[]; stroke: string }) {
  if (!points?.length) return null;
  const data = points.map((p) => ({ name: p.month, v: p.value }));
  return (
    <div className="w-[92px] h-[40px] shrink-0 [&_.recharts-wrapper]:outline-none">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 6, right: 4, left: 4, bottom: 0 }}>
          <Line type="monotone" dataKey="v" stroke={stroke} strokeWidth={2} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
const shortcutIconMap: Record<string, any> = {
  upload: FileUp, building: Building2, shield: ShieldCheck, chart: BarChart3, package: Package
};
/** Recent Activity rows use upload-style icon/color (activity logs are system extractions). */
const activityIconMap: Record<string, any> = {
  upload: FileUp, approve: CheckCircle2, reject: XCircle,
  validate: ShieldCheck, comment: MessageSquare, create: PlusCircle,
};
const activityColorMap: Record<string, string> = {
  upload: 'bg-blue-100 text-blue-500 dark:bg-blue-900/30 dark:text-blue-300',
  approve: 'bg-emerald-100 text-emerald-500 dark:bg-emerald-900/30 dark:text-emerald-300',
  reject: 'bg-red-100 text-red-500 dark:bg-red-900/30 dark:text-red-300',
  validate: 'bg-purple-100 text-purple-500 dark:bg-purple-900/30 dark:text-purple-300',
  comment: 'bg-amber-100 text-amber-500 dark:bg-amber-900/30 dark:text-amber-300',
  create: 'bg-indigo-100 text-indigo-500 dark:bg-indigo-900/30 dark:text-indigo-300',
};

const VALIDATION_BAR_COLORS = { passed: '#22c55e', flagged: '#ef4444', pending: '#eab308' } as const;

/** Full-year chart: all 12 months in one responsive plot. */
const YEARLY_VALIDATION_CHART_HEIGHT = 320;
const YEARLY_AXIS_STROKE = 'var(--border)';

function yearlyValidationYMax(
  rows: { passed: number; flagged: number; pending: number }[],
): number {
  let peak = 1;
  for (const r of rows) {
    peak = Math.max(peak, r.passed, r.flagged, r.pending);
  }
  return Math.max(1, Math.ceil(peak * 1.08));
}

type YearlyValRow = { month: string; passed: number; flagged: number; pending: number };

function YearlyValidationTooltipContent({
  active,
  payload,
  label,
  year,
}: {
  active?: boolean;
  payload?: Array<{ payload?: YearlyValRow }>;
  label?: string;
  year?: number;
}) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  const monthLabel = label ?? d.month;
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 shadow-md" style={{ fontSize: '0.75rem' }}>
      <p className="font-semibold text-foreground mb-1.5">
        {monthLabel}
        {year != null ? <span className="text-muted-foreground font-normal"> · {year}</span> : null}
      </p>
      <ul className="space-y-0.5">
        <li className="flex justify-between gap-6 tabular-nums">
          <span className="text-muted-foreground">Passed</span>
          <span style={{ color: VALIDATION_BAR_COLORS.passed }}>{d.passed}</span>
        </li>
        <li className="flex justify-between gap-6 tabular-nums">
          <span className="text-muted-foreground">Flagged</span>
          <span style={{ color: VALIDATION_BAR_COLORS.flagged }}>{d.flagged}</span>
        </li>
        <li className="flex justify-between gap-6 tabular-nums">
          <span className="text-muted-foreground">Pending</span>
          <span style={{ color: VALIDATION_BAR_COLORS.pending }}>{d.pending}</span>
        </li>
      </ul>
    </div>
  );
}

/** Cost Model Status Distribution — strict slice colors (Recharts Cell fill). */
const CM_STATUS_PIE_KEYS = ['Pending', 'Extracted', 'Validated', 'Approved'] as const;

const CM_STATUS_PIE_COLOR_MAP: Record<(typeof CM_STATUS_PIE_KEYS)[number], string> = {
  Pending: '#EAB308',
  Extracted: '#3B82F6',
  Validated: '#8B5CF6',
  Approved: '#22C55E',
};

function formatMonthYearLabel(month1to12: number, year: number): string {
  const d = new Date(year, month1to12 - 1, 1);
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

/** API ``month`` query: 3-letter English month (matches backend). */
function monthShortEn(month1to12: number): string {
  return new Date(2000, month1to12 - 1, 1).toLocaleDateString('en-US', { month: 'short' });
}

function yearOptions(centerYear: number, span = 6): number[] {
  const lo = centerYear - span;
  const hi = centerYear + 2;
  const out: number[] = [];
  for (let y = lo; y <= hi; y += 1) out.push(y);
  return out;
}

/** Always 4 rows with defaults 0; merges API `cost_model_status` by status name. */
function normalizeCostModelPieData(
  rows: { status: string; count: number }[] | undefined,
): { name: string; value: number; fill: string }[] {
  const base: Record<(typeof CM_STATUS_PIE_KEYS)[number], number> = {
    Pending: 0,
    Extracted: 0,
    Validated: 0,
    Approved: 0,
  };
  for (const r of rows ?? []) {
    const k = r.status?.trim() as keyof typeof base;
    if (k && k in base) {
      base[k] += Math.max(0, Math.round(Number(r.count) || 0));
    }
  }
  return CM_STATUS_PIE_KEYS.map((name) => ({
    name,
    value: base[name],
    fill: CM_STATUS_PIE_COLOR_MAP[name],
  }));
}

function activityAvatarInitials(user: string | undefined | null): string {
  const s = (user ?? '').trim();
  if (!s) return '—';
  const parts = s.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase().slice(0, 2) || '—';
  }
  return s.slice(0, 2).toUpperCase();
}

const DND_DASHBOARD_SECTION = 'dashboard-section';
const DND_DASHBOARD_KPI = 'dashboard-kpi';
const DASHBOARD_LAYOUT_STORAGE_KEY = 'dashboard-layout-v1';

const DASHBOARD_SECTION_IDS = [
  'kpis',
  'shortcuts',
  'charts',
  'costVendors',
  'pendingRecent',
  'insights',
] as const;
type DashboardSectionId = (typeof DASHBOARD_SECTION_IDS)[number];

type DashboardLayoutPersist = {
  sections: DashboardSectionId[];
  kpis: string[];
};

function swapAt<T>(arr: T[], i: number, j: number): T[] {
  const next = [...arr];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

function loadDashboardLayout(): DashboardLayoutPersist {
  const defaultKpis = DASHBOARD_KPI_DEFS.map((d) => d.key);
  const defaultSections: DashboardSectionId[] = [...DASHBOARD_SECTION_IDS];
  try {
    const raw = localStorage.getItem(DASHBOARD_LAYOUT_STORAGE_KEY);
    if (!raw) return { sections: defaultSections, kpis: defaultKpis };
    const o = JSON.parse(raw) as Partial<DashboardLayoutPersist>;
    if (!Array.isArray(o.sections) || !Array.isArray(o.kpis)) {
      return { sections: defaultSections, kpis: defaultKpis };
    }
    const secOk =
      o.sections.length === DASHBOARD_SECTION_IDS.length &&
      new Set(o.sections).size === o.sections.length &&
      DASHBOARD_SECTION_IDS.every((id) => o.sections!.includes(id));
    const kpiOk =
      o.kpis.length === defaultKpis.length &&
      new Set(o.kpis).size === o.kpis.length &&
      defaultKpis.every((k) => o.kpis!.includes(k));
    if (!secOk || !kpiOk) return { sections: defaultSections, kpis: defaultKpis };
    return { sections: o.sections as DashboardSectionId[], kpis: o.kpis };
  } catch {
    return { sections: defaultSections, kpis: defaultKpis };
  }
}

function DashboardSectionDrop({
  index,
  onSwap,
  children,
}: {
  index: number;
  onSwap: (from: number, to: number) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [, drag] = useDrag({
    type: DND_DASHBOARD_SECTION,
    item: { index },
  });
  const [, drop] = useDrop({
    accept: DND_DASHBOARD_SECTION,
    drop: (item: { index: number }) => {
      if (item.index !== index) onSwap(item.index, index);
    },
  });
  drag(drop(ref));
  return (
    <div ref={ref} className="relative min-w-0">
      {children}
    </div>
  );
}

function DashboardKpiDrop({
  index,
  onSwap,
  children,
}: {
  index: number;
  onSwap: (from: number, to: number) => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [, drag] = useDrag({
    type: DND_DASHBOARD_KPI,
    item: { index },
  });
  const [, drop] = useDrop({
    accept: DND_DASHBOARD_KPI,
    drop: (item: { index: number }) => {
      if (item.index !== index) onSwap(item.index, index);
    },
  });
  drag(drop(ref));
  return (
    <div ref={ref} className="relative h-full min-w-0">
      {children}
    </div>
  );
}

export function DashboardPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [kpiBundle, setKpiBundle] = useState<DashboardKpisApi | null>(null);
  const [actions, setActions] = useState<PendingAction[]>([]);
  const [pendingActionsTotal, setPendingActionsTotal] = useState(0);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [shortcuts, setShortcuts] = useState<QuickShortcut[]>([]);
  const [topVendors, setTopVendors] = useState<TopVendorSpend[]>([]);
  const [topVendorsPeriod, setTopVendorsPeriod] = useState(() => {
    const d = new Date();
    return { month: d.getMonth() + 1, year: d.getFullYear() };
  });
  const [topVendorsLoading, setTopVendorsLoading] = useState(true);
  const [insights, setInsights] = useState<DashboardInsightsApi | null>(null);
  const [chartPeriod, setChartPeriod] = useState(() => {
    const d = new Date();
    return { month: d.getMonth() + 1, year: d.getFullYear() };
  });
  const [monthAnalytics, setMonthAnalytics] = useState<MonthDashboardAnalyticsApi | null>(null);
  const [monthChartsLoading, setMonthChartsLoading] = useState(true);

  const [yearlyBarYear, setYearlyBarYear] = useState(() => new Date().getFullYear());
  const [yearlyValidation, setYearlyValidation] = useState<YearlyValidationApi | null>(null);
  const [yearlyValidationLoading, setYearlyValidationLoading] = useState(true);

  const [costEfficiencyPeriod, setCostEfficiencyPeriod] = useState(() => {
    const d = new Date();
    return { month: d.getMonth() + 1, year: d.getFullYear() };
  });
  const [costEfficiency, setCostEfficiency] = useState<CostEfficiencyApi | null>(null);
  const [costEfficiencyLoading, setCostEfficiencyLoading] = useState(true);

  const [sectionOrder, setSectionOrder] = useState<DashboardSectionId[]>(
    () => loadDashboardLayout().sections,
  );
  const [kpiOrder, setKpiOrder] = useState<string[]>(() => loadDashboardLayout().kpis);

  useEffect(() => {
    try {
      const payload: DashboardLayoutPersist = { sections: sectionOrder, kpis: kpiOrder };
      localStorage.setItem(DASHBOARD_LAYOUT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      /* ignore */
    }
  }, [sectionOrder, kpiOrder]);

  const swapSections = useCallback((from: number, to: number) => {
    setSectionOrder((prev) => swapAt(prev, from, to));
  }, []);

  const swapKpis = useCallback((from: number, to: number) => {
    setKpiOrder((prev) => swapAt(prev, from, to));
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [
          rawKpiBundle,
          rawActions,
          rawActivity,
          rawShortcuts,
          rawInsights,
        ] = await Promise.all([
          fetchDashboardKpis(),
          fetchPendingActions(10),
          fetchRecentActivity(50),
          fetchQuickShortcuts(),
          fetchDashboardInsights(),
        ]);
        if (cancelled) return;
        setKpiBundle(rawKpiBundle);
        setPendingActionsTotal(rawActions.total);
        setActions(rawActions.items.map(mapPendingActionToUi));
        setActivity(rawActivity.map(mapActivityToUi));
        setShortcuts(rawShortcuts.map(mapQuickShortcutToUi));
        setInsights(normalizeDashboardInsights(rawInsights));
      } catch (e) {
        if (!cancelled) {
          console.error(e);
          toast.error(e instanceof Error ? e.message : 'Failed to load dashboard');
          setKpiBundle(null);
          setActions([]);
          setPendingActionsTotal(0);
          setActivity([]);
          setShortcuts([]);
          setInsights(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setMonthChartsLoading(true);
      try {
        const data = await fetchMonthDashboardAnalytics(chartPeriod.month, chartPeriod.year);
        if (!cancelled) setMonthAnalytics(data);
      } catch (e) {
        if (!cancelled) {
          console.error(e);
          toast.error(e instanceof Error ? e.message : 'Failed to load month charts');
          setMonthAnalytics(null);
        }
      } finally {
        if (!cancelled) setMonthChartsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [chartPeriod.month, chartPeriod.year]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setYearlyValidationLoading(true);
      try {
        const data = await fetchYearlyValidation(yearlyBarYear);
        if (!cancelled) setYearlyValidation(data);
      } catch (e) {
        if (!cancelled) {
          console.error(e);
          toast.error(e instanceof Error ? e.message : 'Failed to load yearly validation');
          setYearlyValidation(null);
        }
      } finally {
        if (!cancelled) setYearlyValidationLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [yearlyBarYear]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setCostEfficiencyLoading(true);
      try {
        const data = await fetchCostEfficiency(
          monthShortEn(costEfficiencyPeriod.month),
          costEfficiencyPeriod.year,
        );
        if (!cancelled) setCostEfficiency(data);
      } catch (e) {
        if (!cancelled) {
          console.error(e);
          toast.error(e instanceof Error ? e.message : 'Failed to load cost efficiency');
          setCostEfficiency(null);
        }
      } finally {
        if (!cancelled) setCostEfficiencyLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [costEfficiencyPeriod.month, costEfficiencyPeriod.year]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setTopVendorsLoading(true);
      try {
        const raw = await fetchTopVendorSpend(
          monthShortEn(topVendorsPeriod.month),
          topVendorsPeriod.year,
          3,
        );
        if (!cancelled) setTopVendors(raw.map(mapTopVendorToUi));
      } catch (e) {
        if (!cancelled) {
          console.error(e);
          toast.error(e instanceof Error ? e.message : 'Failed to load top vendors');
          setTopVendors([]);
        }
      } finally {
        if (!cancelled) setTopVendorsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [topVendorsPeriod.month, topVendorsPeriod.year]);

  const pieRowsAll = useMemo(
    () => normalizeCostModelPieData(monthAnalytics?.cost_model_status),
    [monthAnalytics],
  );

  const pieSlicesForChart = useMemo(
    () => pieRowsAll.filter((d) => d.value > 0),
    [pieRowsAll],
  );

  const pieStatusTotal = useMemo(
    () => pieRowsAll.reduce((a, d) => a + d.value, 0),
    [pieRowsAll],
  );

  const piePeriodLabel =
    monthAnalytics?.month_display ??
    formatMonthYearLabel(chartPeriod.month, chartPeriod.year);

  const yearSelectOptions = useMemo(() => {
    const base = yearOptions(new Date().getFullYear());
    if (!base.includes(chartPeriod.year)) {
      return [...base, chartPeriod.year].sort((a, b) => a - b);
    }
    return base;
  }, [chartPeriod.year]);

  const yearlyYearSelectOptions = useMemo(() => {
    const base = yearOptions(new Date().getFullYear());
    if (!base.includes(yearlyBarYear)) {
      return [...base, yearlyBarYear].sort((a, b) => a - b);
    }
    return base;
  }, [yearlyBarYear]);

  const costEfficiencyYearSelectOptions = useMemo(() => {
    const base = yearOptions(new Date().getFullYear());
    if (!base.includes(costEfficiencyPeriod.year)) {
      return [...base, costEfficiencyPeriod.year].sort((a, b) => a - b);
    }
    return base;
  }, [costEfficiencyPeriod.year]);

  const topVendorsYearSelectOptions = useMemo(() => {
    const base = yearOptions(new Date().getFullYear());
    if (!base.includes(topVendorsPeriod.year)) {
      return [...base, topVendorsPeriod.year].sort((a, b) => a - b);
    }
    return base;
  }, [topVendorsPeriod.year]);

  const yearlyChartRows = useMemo(
    () => yearlyValidation?.months ?? [],
    [yearlyValidation],
  );

  const yearlyYAxisMax = useMemo(() => yearlyValidationYMax(yearlyChartRows), [yearlyChartRows]);

  const today = new Date().toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
  });

  // --- Loading State ---
  if (loading) {
    return (
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <div><Skeleton className="h-8 w-64 mb-2" /><Skeleton className="h-4 w-48" /></div>
          <Skeleton className="h-10 w-32 rounded-lg" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-32 rounded-xl" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <Skeleton className="h-72 rounded-xl" />
          <Skeleton className="h-72 rounded-xl lg:col-span-2" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Skeleton className="h-80 rounded-xl" />
          <Skeleton className="h-80 rounded-xl" />
        </div>
      </div>
    );
  }

  return (
    <DndProvider backend={HTML5Backend}>
    <div className="space-y-5">
      {/* --- Dashboard Header --- */}
      <motion.div
        initial={{ opacity: 0, y: -16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="flex items-center justify-between"
      >
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-muted-foreground">
            <CalendarDays className="w-3.5 h-3.5" />
            <span style={{ fontSize: '0.8125rem' }}>{today}</span>
          </div>
          <span className="text-border">&middot;</span>
          <div className="flex items-center gap-1.5">
            <div className="w-2 h-2 rounded-full bg-success animate-pulse" />
            <span className="text-success" style={{ fontSize: '0.75rem', fontWeight: 500 }}>All systems operational</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {/* <Button variant="secondary" onClick={() => navigate('/analytics')}>
            <Eye className="w-4 h-4" /> View Reports
          </Button> */}
          <Button onClick={() => navigate('/cost-models/upload')}>
            <Upload className="w-4 h-4" /> Upload Model
          </Button>
        </div>
      </motion.div>

      {sectionOrder.map((sectionId, index) => (
        <DashboardSectionDrop key={sectionId} index={index} onSwap={swapSections}>
          {sectionId === 'kpis' && (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {kpiOrder.map((kpiKey, i) => {
          const def = DASHBOARD_KPI_DEFS.find((d) => d.key === kpiKey);
          if (!def) return null;
          const Icon = kpiIconMap[def.icon] || Clock;
          const value =
            kpiBundle?.[def.key] ??
            0;
          const trendPoints = kpiBundle?.trends?.[def.key] ?? [];
          const pctRaw = kpiBundle?.percentage_change?.[def.key];
          const mom = momDisplay(pctRaw);
          const pctClass = momColorClass(pctRaw, def.badWhenUp);
          const sparkStroke =
            mom.arrow === 'none' || mom.arrow === 'flat'
              ? 'hsl(var(--muted-foreground))'
              : pctClass.includes('emerald')
                ? 'rgb(22 163 74)'
                : pctClass.includes('red')
                  ? 'rgb(220 38 38)'
                  : 'hsl(var(--primary))';
          return (
            <DashboardKpiDrop key={kpiKey} index={i} onSwap={swapKpis}>
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.08, duration: 0.35 }}
              whileHover={{ y: -2, boxShadow: '0 4px 20px rgba(15, 23, 42, 0.08)' }}
              onClick={() => navigate(def.path)}
              className="bg-card rounded-xl border border-border p-4 cursor-pointer group transition-all relative overflow-hidden shadow-sm hover:shadow-md h-full"
            >
              <div className="absolute inset-0 bg-transparent group-hover:bg-muted/40 transition-all duration-300" />

              <div className="relative">
                <div className="flex items-start justify-between mb-3 gap-2">
                  <div className="p-2 rounded-lg bg-primary shadow-sm">
                    <Icon className="w-[18px] h-[18px] text-primary-foreground" />
                  </div>
                  <KpiTrendSparkline points={trendPoints} stroke={sparkStroke} />
                </div>
                <p className="text-muted-foreground mb-0.5" style={{ fontSize: '0.75rem' }}>{def.label}</p>
                <div className="flex items-end justify-between gap-2 flex-wrap">
                  <p className="text-foreground tabular-nums" style={{ fontSize: '1.625rem', fontWeight: 700, letterSpacing: '-0.03em', lineHeight: 1.1 }}>
                    {typeof value === 'number' ? value.toLocaleString() : value}
                  </p>
                  <div className="flex items-center gap-1 mb-0.5 shrink-0">
                    {mom.arrow === 'up' && <TrendingUp className={`w-3.5 h-3.5 ${pctClass}`} />}
                    {mom.arrow === 'down' && <TrendingDown className={`w-3.5 h-3.5 ${pctClass}`} />}
                    <span className={pctClass} style={{ fontSize: '0.6875rem', fontWeight: 600 }}>
                      {mom.text}
                    </span>
                  </div>
                </div>
                <p className="text-muted-foreground/80 mt-1" style={{ fontSize: '0.625rem' }}>{def.subtitle}</p>
              </div>

              <ArrowRight className="absolute bottom-3 right-3 w-4 h-4 text-muted-light opacity-0 group-hover:opacity-100 transition-opacity" />
            </motion.div>
            </DashboardKpiDrop>
          );
        })}
      </div>
          )}

      {sectionId === 'shortcuts' && (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.35 }}
        className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
      >
        {shortcuts.map((sc) => {
          const Icon = shortcutIconMap[sc.icon] || Zap;
          return (
            <motion.button
              key={sc.id}
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => navigate(sc.path)}
              className="flex items-center gap-2.5 p-3 bg-card rounded-xl border border-border hover:border-primary/40 hover:shadow-sm transition-all text-left group"
            >
              <div className="p-1.5 rounded-lg transition-colors" style={{ backgroundColor: `${sc.color}20` }}>
                <Icon className="w-4 h-4" style={{ color: sc.color }} />
              </div>
              <div>
                <p className="text-foreground group-hover:text-primary transition-colors" style={{ fontSize: '0.75rem', fontWeight: 500 }}>{sc.label}</p>
                <p className="text-muted-foreground" style={{ fontSize: '0.625rem' }}>{sc.description}</p>
              </div>
            </motion.button>
          );
        })}
      </motion.div>
          )}

      {sectionId === 'charts' && (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* Cost model status (donut) */}
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }}>
            <Card className="p-4 h-full shadow-sm">
              <div className="flex items-start justify-between gap-2 mb-3">
                <h3 className="text-foreground flex-1 min-w-0" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
                  Cost Model Status Distribution
                </h3>
                <div className="flex shrink-0 items-center gap-1.5">
                  <label className="sr-only" htmlFor="dash-chart-month">Month</label>
                  <select
                    id="dash-chart-month"
                    value={chartPeriod.month}
                    onChange={(e) =>
                      setChartPeriod((p) => ({ ...p, month: Number(e.target.value) }))
                    }
                    className="max-w-[5.75rem] rounded-md border border-border bg-background px-1.5 py-1 text-[0.65rem] font-medium text-foreground shadow-sm"
                  >
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                      <option key={m} value={m}>
                        {new Date(2000, m - 1, 1).toLocaleDateString('en-US', { month: 'short' })}
                      </option>
                    ))}
                  </select>
                  <label className="sr-only" htmlFor="dash-chart-year">Year</label>
                  <select
                    id="dash-chart-year"
                    value={chartPeriod.year}
                    onChange={(e) =>
                      setChartPeriod((p) => ({ ...p, year: Number(e.target.value) }))
                    }
                    className="w-[4.25rem] rounded-md border border-border bg-background px-1.5 py-1 text-[0.65rem] font-medium text-foreground shadow-sm"
                  >
                    {yearSelectOptions.map((y) => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="relative h-52 w-full">
                <div
                  className="pointer-events-none absolute top-1 right-2 z-10 max-w-[55%] text-right text-[0.65rem] font-semibold leading-tight text-muted-foreground"
                  aria-label={`Selected period ${piePeriodLabel}`}
                >
                  {piePeriodLabel}
                </div>
                {monthChartsLoading ? (
                  <Skeleton className="h-44 w-full rounded-lg absolute inset-x-0 top-4" />
                ) : pieSlicesForChart.length > 0 ? (
                  <ResponsiveContainer width="100%" height="100%" className="[&_.recharts-surface]:outline-none">
                    <PieChart margin={{ top: 4, right: 4, left: 4, bottom: 4 }}>
                      <Pie
                        data={pieSlicesForChart}
                        cx="50%"
                        cy="50%"
                        innerRadius={48}
                        outerRadius={72}
                        dataKey="value"
                        paddingAngle={2}
                        nameKey="name"
                        strokeWidth={0}
                        onClick={() => navigate('/cost-models')}
                        className="cursor-pointer"
                      >
                        {pieSlicesForChart.map((entry, i) => (
                          <Cell
                            key={`cm-slice-${entry.name}-${i}`}
                            fill={
                              CM_STATUS_PIE_COLOR_MAP[
                                entry.name as keyof typeof CM_STATUS_PIE_COLOR_MAP
                              ]
                            }
                          />
                        ))}
                      </Pie>
                      <Tooltip
                        contentStyle={{ fontSize: '0.75rem', borderRadius: '10px', border: '1px solid var(--border)' }}
                        formatter={(value: number, name: string) => [`${value}`, name]}
                      />
                      <text x="50%" y="46%" textAnchor="middle" dominantBaseline="central" className="fill-foreground" style={{ fontSize: '1.25rem', fontWeight: 700 }}>
                        {pieStatusTotal}
                      </text>
                      <text x="50%" y="58%" textAnchor="middle" dominantBaseline="central" className="fill-muted-foreground" style={{ fontSize: '0.625rem' }}>
                        In period
                      </text>
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-1 pt-6">
                    <span className="text-foreground tabular-nums" style={{ fontSize: '1.25rem', fontWeight: 700 }}>
                      {pieStatusTotal}
                    </span>
                    <span className="text-muted-foreground" style={{ fontSize: '0.625rem' }}>In period</span>
                  </div>
                )}
              </div>

              <ul className="mt-3 grid grid-cols-1 gap-1.5 sm:grid-cols-2" aria-label="Cost model status counts">
                {pieRowsAll.map((entry) => (
                  <li
                    key={entry.name}
                    className="flex items-center gap-2 rounded-md border border-border/60 bg-muted/20 px-2 py-1.5 text-left"
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full border border-border/40"
                      style={{
                        backgroundColor:
                          CM_STATUS_PIE_COLOR_MAP[
                            entry.name as keyof typeof CM_STATUS_PIE_COLOR_MAP
                          ],
                      }}
                    />
                    <span className="text-foreground" style={{ fontSize: '0.6875rem', fontWeight: 500 }}>
                      {entry.name}: <span className="tabular-nums font-semibold">{entry.value}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          </motion.div>

          {/* Yearly validation by month — all 12 months; year filter independent of pie */}
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.45 }} className="lg:col-span-2">
            <Card className="p-4 h-full shadow-sm overflow-hidden">
              <div className="flex items-start justify-between gap-3 mb-3">
                <h3 className="text-foreground flex-1 min-w-0" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
                  Yearly validation by month
                </h3>
                <div className="flex shrink-0 items-center gap-1.5">
                  <label className="sr-only" htmlFor="dash-yearly-validation-year">Year</label>
                  <select
                    id="dash-yearly-validation-year"
                    value={yearlyBarYear}
                    onChange={(e) => setYearlyBarYear(Number(e.target.value))}
                    className="w-[4.5rem] rounded-md border border-border bg-background px-2 py-1 text-[0.65rem] font-medium text-foreground shadow-sm"
                  >
                    {yearlyYearSelectOptions.map((y) => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                </div>
              </div>

              {yearlyValidationLoading ? (
                <Skeleton className="h-[320px] w-full rounded-lg" />
              ) : yearlyChartRows.length > 0 ? (
                <>
                <div className="w-full min-w-0 [&_.recharts-cartesian-axis-tick_text]:fill-muted-foreground">
                  <div style={{ width: '100%', height: YEARLY_VALIDATION_CHART_HEIGHT }}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={yearlyChartRows}
                        margin={{ top: 10, right: 8, left: 4, bottom: 36 }}
                        barCategoryGap="10%"
                        barGap={1}
                      >
                        <CartesianGrid strokeDasharray="3 3" className="stroke-border opacity-70" vertical={false} />
                        <XAxis
                          dataKey="month"
                          type="category"
                          tick={{ fontSize: 10 }}
                          interval={0}
                          tickFormatter={(v: string) => (v?.length > 3 ? v.slice(0, 3) : v)}
                          padding={{ left: 0, right: 0 }}
                          axisLine={{ stroke: YEARLY_AXIS_STROKE }}
                          tickLine={{ stroke: YEARLY_AXIS_STROKE }}
                          height={36}
                          label={{
                            value: 'Months',
                            position: 'insideBottom',
                            offset: -4,
                            style: { fontSize: 11, fill: 'var(--muted-foreground)' },
                          }}
                        />
                        <YAxis
                          domain={[0, yearlyYAxisMax]}
                          allowDecimals={false}
                          tick={{ fontSize: 11 }}
                          width={44}
                          axisLine={{ stroke: YEARLY_AXIS_STROKE }}
                          tickLine={{ stroke: YEARLY_AXIS_STROKE }}
                          label={{
                            value: 'No. of Validations',
                            angle: -90,
                            position: 'insideLeft',
                            offset: 8,
                            style: { fontSize: 10, fill: 'var(--muted-foreground)' },
                          }}
                        />
                        <Tooltip
                          content={(props) => (
                            <YearlyValidationTooltipContent {...props} year={yearlyBarYear} />
                          )}
                        />
                        <Bar
                          dataKey="passed"
                          name="Passed"
                          fill={VALIDATION_BAR_COLORS.passed}
                          maxBarSize={18}
                          isAnimationActive
                          animationDuration={450}
                          animationEasing="ease-out"
                        />
                        <Bar
                          dataKey="flagged"
                          name="Flagged"
                          fill={VALIDATION_BAR_COLORS.flagged}
                          maxBarSize={18}
                          isAnimationActive
                          animationDuration={450}
                          animationEasing="ease-out"
                        />
                        <Bar
                          dataKey="pending"
                          name="Pending"
                          fill={VALIDATION_BAR_COLORS.pending}
                          maxBarSize={18}
                          isAnimationActive
                          animationDuration={450}
                          animationEasing="ease-out"
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
                <ul
                  className="mt-3 flex flex-wrap items-center justify-center gap-x-6 gap-y-1.5 border-t border-border/60 pt-3"
                  aria-label="Validation status legend"
                >
                  {(
                    [
                      ['Passed', VALIDATION_BAR_COLORS.passed],
                      ['Flagged', VALIDATION_BAR_COLORS.flagged],
                      ['Pending', VALIDATION_BAR_COLORS.pending],
                    ] as const
                  ).map(([name, color]) => (
                    <li key={name} className="flex items-center gap-1.5 text-[0.75rem] text-foreground">
                      <span className="h-2.5 w-2.5 shrink-0 rounded-sm border border-border/30" style={{ backgroundColor: color }} />
                      {name}
                    </li>
                  ))}
                </ul>
                </>
              ) : (
                <div className="flex h-[260px] items-center justify-center text-muted-foreground text-sm">
                  No validation data for this year.
                </div>
              )}
            </Card>
          </motion.div>
      </div>
          )}

      {sectionId === 'costVendors' && (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">

  {/* ===================== COST EFFICIENCY ===================== */}
  <motion.div
    initial={{ opacity: 0, y: 12 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ delay: 0.5 }}
    className="w-full min-w-0"
  >
    <Card className="p-4 shadow-sm overflow-hidden">

      <div className="flex flex-col gap-3">

        {/* 🔹 HEADER */}
        <div className="flex items-center justify-between gap-3">

          {/* Icon + Title */}
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 flex items-center justify-center rounded-lg bg-primary/10">
              <Percent className="w-4 h-4 text-primary" />
            </div>

            <h3 className="text-foreground" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
              Cost Efficiency –{' '}
              {costEfficiencyLoading
                ? '…'
                : costEfficiency?.period_label ??
                  formatMonthYearLabel(costEfficiencyPeriod.month, costEfficiencyPeriod.year)}
            </h3>
          </div>

          {/* Month / Year */}
          <div className="flex items-center gap-1.5">
            <select
              value={costEfficiencyPeriod.month}
              onChange={(e) =>
                setCostEfficiencyPeriod((p) => ({ ...p, month: Number(e.target.value) }))
              }
              className="max-w-[5.75rem] rounded-md border border-border bg-background px-1.5 py-1 text-[0.65rem]"
            >
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>
                  {monthShortEn(m)}
                </option>
              ))}
            </select>

            <select
              value={costEfficiencyPeriod.year}
              onChange={(e) =>
                setCostEfficiencyPeriod((p) => ({ ...p, year: Number(e.target.value) }))
              }
              className="w-[4.25rem] rounded-md border border-border bg-background px-1.5 py-1 text-[0.65rem]"
            >
              {costEfficiencyYearSelectOptions.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
        </div>

        {/* 🔹 BODY */}
        {costEfficiencyLoading ? (
          <Skeleton className="h-20 w-full rounded-lg" />
        ) : costEfficiency ? (
          <>
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-xl font-bold">
                {costEfficiency.savings > 0 && (
                  <span className="text-emerald-600">
                    {formatCurrency(costEfficiency.savings)} Saved
                  </span>
                )}
                {costEfficiency.savings < 0 && (
                  <span className="text-red-600">
                    {formatCurrency(Math.abs(costEfficiency.savings))} Over Budget
                  </span>
                )}
                {costEfficiency.savings === 0 && (
                  <span className="text-muted-foreground">On target</span>
                )}
              </p>

              <div
                className={`flex items-center gap-1 ${
                  costEfficiency.status === 'over_budget'
                    ? 'text-red-600'
                    : 'text-emerald-600'
                }`}
              >
                {costEfficiency.status === 'over_budget' ? (
                  <TrendingDown className="w-4 h-4" />
                ) : (
                  <TrendingUp className="w-4 h-4" />
                )}
                {Math.abs(costEfficiency.percentage)}%
              </div>
            </div>

            <div className="text-muted-foreground text-sm">
              Target: {formatCurrency(costEfficiency.target)} ·
              Actual: {formatCurrency(costEfficiency.actual)}
            </div>

            {/* Progress */}
            <div className="h-3 w-full rounded-full bg-muted overflow-hidden">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${Math.min(Math.abs(costEfficiency.percentage), 100)}%` }}
                className={`h-full ${
                  costEfficiency.status === 'over_budget'
                    ? 'bg-red-500'
                    : 'bg-green-500'
                }`}
              />
            </div>

            <p className="text-xs text-muted-foreground">
              Using latest available pricing if current month data is missing
            </p>
          </>
        ) : (
          <p className="text-muted-foreground text-sm">No data</p>
        )}
      </div>
    </Card>
  </motion.div>


  {/* ===================== TOP VENDORS ===================== */}
  <motion.div
    initial={{ opacity: 0, y: 12 }}
    animate={{ opacity: 1, y: 0 }}
    transition={{ delay: 0.55 }}
    className="w-full min-w-0"
  >
    <Card className="p-4 shadow-sm overflow-hidden">

      <div className="flex flex-col gap-3">

        {/* 🔹 HEADER */}
        <div className="flex items-center justify-between gap-3">

          {/* Icon + Title */}
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 flex items-center justify-center rounded-lg bg-primary/10">
              <Building2 className="w-4 h-4 text-primary" />
            </div>

            <h3 className="text-foreground" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
              Top Vendors by Spend – {formatMonthYearLabel(topVendorsPeriod.month, topVendorsPeriod.year)}
            </h3>
          </div>

          {/* Controls */}
          <div className="flex items-center gap-1.5">
            <select
              value={topVendorsPeriod.month}
              onChange={(e) =>
                setTopVendorsPeriod((p) => ({ ...p, month: Number(e.target.value) }))
              }
              className="max-w-[5.75rem] rounded-md border border-border bg-background px-1.5 py-1 text-[0.65rem]"
            >
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>
                  {monthShortEn(m)}
                </option>
              ))}
            </select>

            <select
              value={topVendorsPeriod.year}
              onChange={(e) =>
                setTopVendorsPeriod((p) => ({ ...p, year: Number(e.target.value) }))
              }
              className="w-[4.25rem] rounded-md border border-border bg-background px-1.5 py-1 text-[0.65rem]"
            >
              {topVendorsYearSelectOptions.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
          </div>
        </div>

        {/* 🔹 BODY */}
        {topVendorsLoading ? (
          <Skeleton className="h-20 w-full" />
        ) : (
          <div className="space-y-3">
            {topVendors.map((v, i) => {
              const max = Math.max(...topVendors.map((x) => x.spend), 1);
              const pct = (v.spend / max) * 100;

              return (
                <div key={v.vendorId}>
                  <div className="flex justify-between text-sm mb-3">
                    <div className="flex gap-2">
                      <span className="text-muted-foreground">#{i + 1}</span>
                      <span className="font-semibold">{v.vendor}</span>
                    </div>

                    <div className="flex gap-3">
                      <span className="text-muted-foreground">{v.share}%</span>
                      <span className="font-semibold">{formatCurrency(v.spend)}</span>
                    </div>
                  </div>

                 

                  <div className="h-2 bg-muted rounded-full">
                    <div
                      className="h-2 bg-primary rounded-full"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Card>
  </motion.div>

</div>
          )}

      {sectionId === 'pendingRecent' && (
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Pending Actions */}
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 }}>
          <Card className="flex min-h-0 flex-col overflow-hidden shadow-sm">
            <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
              <div className="flex items-center gap-4">
                <div className="rounded-lg bg-amber-50 p-1.5 dark:bg-amber-900/20">
                  <Zap className="h-4 w-4 text-warning" />
                </div>
                <h3 className="text-sm font-semibold text-foreground">Pending Actions</h3>
              </div>
              <span
                className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400"
                style={{ fontSize: '0.625rem', fontWeight: 600 }}
              >
                {pendingActionsTotal} remaining
              </span>
            </div>
            <div className="max-h-[360px] overflow-y-auto">
  {actions.map((a) => {
    const contractLabel = (a.contractName ?? 'Unnamed').trim() || 'Unnamed';
    const cmLabel = (a.costModelName ?? 'Unnamed').trim() || 'Unnamed';
    const periodSuffix =
      a.type === 'cost_model' && a.period?.trim()
        ? ` – ${a.period.trim()}`
        : '';

    return (
      <button
        key={`${a.type}-${a.id}`}
        type="button"
        onClick={() => {
          if (a.type === 'contract') navigate(`/contracts/${a.id}/review`);
          else navigate(`/cost-models/${a.id}`);
        }}
        className="w-full text-left px-4 py-3 flex justify-between items-start gap-3 bg-transparent hover:bg-transparent shadow-none"
      >
        {/* LEFT SIDE */}
        <div className="flex items-start gap-3 min-w-0 flex-1">
          
          {/* ICON */}


          <div className="rounded-lg bg-amber-50 p-1.5 dark:bg-amber-900/20">
                  

                  {a.type === 'contract' ? (
            <FileText className="h-3.5 w-3.5 text-warning"/>
          ) : (
            <Package className="h-3.5 w-3.5 text-warning" />
          )}
                </div>
         

          {/* TEXT */}
          <div className="min-w-0 flex-1">
            
            {/* TITLE */}
            <p className="text-sm text-foreground font-normal">
              {a.type === 'contract' ? (
                <>
                  <span className="font-semibold">Contract :</span>{' '}
                  <span className="font-normal">{contractLabel}</span>
                </>
              ) : (
                <>
                  <span className="font-semibold">Cost Model :</span>{' '}
                  <span className="font-normal">
                    {cmLabel}
                    {periodSuffix}
                  </span>
                </>
              )}
            </p>

            {/* REASON */}
            <p className="text-xs mt-0.5">
             
              <span className="text-muted-foreground">{a.reason}</span>
            </p>
          </div>
        </div>

        {/* RIGHT ARROW */}
        <ChevronRight className="h-4 w-4 mt-0.5 text-muted-foreground shrink-0" />
      </button>
    );
  })}
</div>
          </Card>
        </motion.div>

        {/* Recent Activity */}
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.65 }}>
          <Card className="h-full shadow-sm">
            <div className="flex items-center gap-2 border-b border-border px-4 py-3">
            <div className="flex items-center gap-4">
              <div className="rounded-lg bg-muted p-1.5">
                <Activity className="h-4 w-4 text-muted-foreground" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">Recent Activity</h3>
              </div>
             
            </div>
            <div className="max-h-[360px] overflow-y-auto">
              {activity.length === 0 ? (
                <div className="px-4 py-10 text-center text-sm text-muted-foreground">No recent activity</div>
              ) : (
                activity.map((a, i) => {
                  const rowType = 'upload';
                  const Icon = activityIconMap[rowType] || Activity;
                  const colorClass = activityColorMap[rowType] || 'bg-muted text-muted-foreground';
                  return (
                    <motion.div
                      key={a.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: 0.7 + i * 0.04 }}
                      className="relative flex gap-3 px-4 py-3 transition-colors hover:bg-muted/60"
                    >
                      {i < activity.length - 1 && (
                        <div className="absolute bottom-0 left-[34px] top-[40px] w-px bg-border" />
                      )}
                      <div
                        className={`relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${colorClass}`}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-foreground" style={{ fontSize: '0.75rem', lineHeight: 1.5 }}>
                          {a.text}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2">
                          <div className="flex h-5 w-5 items-center justify-center rounded-full bg-primary">
                            <span className="text-white" style={{ fontSize: '0.5rem', fontWeight: 600 }}>
                              {activityAvatarInitials(a.user)}
                            </span>
                          </div>
                          <span className="text-primary" style={{ fontSize: '0.625rem', fontWeight: 500 }}>
                            {a.user}
                          </span>
                          <span className="text-muted-light">&middot;</span>
                          <span className="text-muted-foreground" style={{ fontSize: '0.625rem' }}>
                            {a.time}
                          </span>
                        </div>
                      </div>
                    </motion.div>
                  );
                })
              )}
            </div>
          </Card>
        </motion.div>
      </div>
          )}

      {sectionId === 'insights' && (
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.75 }}
      >
        <div className="relative overflow-hidden rounded-xl border border-border bg-card p-4 shadow-sm">
          <div className="absolute left-0 top-0 bottom-0 w-1 bg-primary rounded-l-xl" />

          <div className="relative flex items-center gap-4 pl-2">
            <div className="p-2 rounded-lg bg-muted border border-border">
              <Sparkles className="w-5 h-5 text-primary" />
            </div>
            <div className="flex-1">
              <p className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>
                {insights?.title ?? 'System Insights'}
              </p>
             
            </div>
            <Button size="sm" onClick={() => navigate(insights?.cta_path ?? '/validation')}>
              Review Now <ArrowRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
      </motion.div>
          )}
        </DashboardSectionDrop>
      ))}

    </div>
    </DndProvider>
  );
}