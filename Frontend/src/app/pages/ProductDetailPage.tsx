import { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router';
import { Edit, ChevronDown, ChevronUp, Building2, AlertTriangle, CheckCircle2, XCircle, Trash2, CalendarRange } from 'lucide-react';
import { Breadcrumbs, Card, StatusBadge, Button, TabNav, formatDate, RowActions } from '../components/ui-shared';
import {
  fetchProductFull,
  fetchProductBomCostModels,
  deleteProduct,
  type ProductFullPayload,
  type ProductFullIngredient,
  type BomCostModelRef,
} from '../services/productService';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';
import {
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { formatBomLineCostPerMasterUnit } from '../lib/unitConversion';

type RiskLevel = 'Critical' | 'High' | 'Medium' | 'Low';

/** Sort month-year keys chronologically (supports Apr-2026 and YYYY-MM). */
function sortCostPeriodKeys(keys: string[]): string[] {
  const monthMap: Record<string, number> = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
  };
  const parse = (k: string): number => {
    const s = k.trim();
    const iso = /^(\d{4})-(\d{2})$/.exec(s);
    if (iso) return parseInt(iso[1], 10) * 12 + parseInt(iso[2], 10);
    const m = /^([A-Za-z]{3})[-\s](\d{4})$/.exec(s.replace(/\s+/g, '-'));
    if (m) {
      const mon = monthMap[m[1].slice(0, 3).toLowerCase()];
      if (mon !== undefined) return parseInt(m[2], 10) * 12 + mon + 1;
    }
    return 0;
  };
  return [...keys].sort((a, b) => parse(a) - parse(b) || a.localeCompare(b));
}

function collectPeriodKeys(full: ProductFullPayload): string[] {
  const s = new Set<string>();
  const uc = full.product.unit_cost_by_period;
  if (uc) Object.keys(uc).forEach((k) => s.add(k));
  for (const v of full.vendors) {
    if (v.total_cost_by_period) Object.keys(v.total_cost_by_period).forEach((k) => s.add(k));
    for (const ing of v.ingredients) {
      if (ing.total_cost_by_period) Object.keys(ing.total_cost_by_period).forEach((k) => s.add(k));
    }
  }
  return sortCostPeriodKeys([...s]);
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

function normalizeMonthToken(m: string): string {
  const t = m.trim().slice(0, 3);
  if (t.length < 3) return t;
  return t.charAt(0).toUpperCase() + t.slice(1, 3).toLowerCase();
}

/** Parse backend period keys like `Mar-2025`. */
function parsePeriodKey(p: string): { month: string; year: string } | null {
  const m = /^([A-Za-z]{3})-(\d{4})$/.exec(p.trim());
  if (!m) return null;
  return { month: normalizeMonthToken(m[1]), year: m[2] };
}

function buildPeriodKey(month: string, year: string): string {
  return `${normalizeMonthToken(month)}-${year.trim()}`;
}

/** Supports `Apr-2024` and ISO `2024-04` style keys from the API. */
function parseAnyPeriodKey(k: string): { month: string; year: string } | null {
  const s = k.trim();
  const p = parsePeriodKey(s);
  if (p) return p;
  const iso = /^(\d{4})-(\d{2})$/.exec(s);
  if (iso) {
    const mi = parseInt(iso[2], 10) - 1;
    if (mi >= 0 && mi < 12) {
      return { month: MONTH_LABELS[mi], year: iso[1] };
    }
  }
  return null;
}

function sameMonthYear(
  a: { month: string; year: string },
  month: string,
  year: string
): boolean {
  return (
    a.year === year.trim() &&
    normalizeMonthToken(a.month) === normalizeMonthToken(month)
  );
}

/**
 * Find the JSON key that matches the selected month + year (exact string first, then semantic match).
 */
function resolveMatchingPeriodKey(
  periodMap: Record<string, number> | null | undefined,
  month: string,
  year: string
): string | null {
  if (!periodMap || typeof periodMap !== 'object') return null;
  const canonical = buildPeriodKey(month, year);
  if (canonical in periodMap) return canonical;
  for (const k of Object.keys(periodMap)) {
    const parsed = parseAnyPeriodKey(k);
    if (parsed && sameMonthYear(parsed, month, year)) return k;
  }
  return null;
}

function lineTotalForSelected(ing: ProductFullIngredient, month: string, year: string): number {
  const k = resolveMatchingPeriodKey(ing.total_cost_by_period, month, year);
  if (!k || !ing.total_cost_by_period) return 0;
  return ing.total_cost_by_period[k];
}

function ingredientHasBomCostForSelection(ing: ProductFullIngredient, month: string, year: string): boolean {
  return resolveMatchingPeriodKey(ing.total_cost_by_period, month, year) !== null;
}

/** Recent 10 calendar years ending at the current year (e.g. 2017–2026 when today is in 2026). */
function buildYearOptions(): string[] {
  const now = new Date().getFullYear();
  const out: string[] = [];
  for (let y = now - 9; y <= now; y++) out.push(String(y));
  return out;
}

type CostTargetPoint = { period: string; cost: number; target: number | null };

function CostVsTargetDotChart({ data }: { data: CostTargetPoint[] }) {
  const hasTarget = data.some((d) => d.target != null && !Number.isNaN(Number(d.target)));
  const lastIdx = data.length - 1;

  const maxY = useMemo(() => {
    let m = 1;
    for (const d of data) {
      m = Math.max(m, d.cost, d.target ?? 0);
    }
    return m * 1.12;
  }, [data]);

  if (data.length === 0) {
    return (
      <div
        className="flex flex-1 w-full min-h-[200px] items-center justify-center rounded-md border border-dashed border-border/60 bg-muted/20 text-muted-foreground"
        style={{ fontSize: '0.75rem' }}
      >
        No unit cost history by period
      </div>
    );
  }

  return (
    <div className="relative w-full min-h-[200px] flex-1" style={{ height: 'clamp(220px, 36vh, 320px)' }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={data}
          margin={{ top: 8, right: 16, left: 4, bottom: 28 }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="currentColor" className="text-border opacity-35" vertical={false} />
          <XAxis
            dataKey="period"
            tick={{ fontSize: 11 }}
            className="text-muted-foreground"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            interval={data.length > 6 ? 'preserveStartEnd' : 0}
            height={32}
            padding={{ left: 8, right: 8 }}
          />
          <YAxis
            tick={{ fontSize: 11 }}
            className="text-muted-foreground"
            width={52}
            tickLine={false}
            axisLine={false}
            tickMargin={6}
            domain={[0, maxY]}
            tickFormatter={(v) => `$${Number(v).toFixed(0)}`}
          />
          <Tooltip
            cursor={{ stroke: 'var(--border)', strokeWidth: 1 }}
            contentStyle={{
              fontSize: '0.8125rem',
              borderRadius: '0.5rem',
              background: 'var(--card)',
              border: '1px solid var(--border)',
              boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
            }}
            formatter={(value: number | string, name: string) => {
              const n = Number(value);
              if (Number.isNaN(n)) return [String(value), name];
              return [`$${n.toFixed(2)}`, name];
            }}
            labelFormatter={(label) => `Period: ${String(label)}`}
          />
          <Legend
            wrapperStyle={{ fontSize: '12px', paddingTop: 4 }}
            iconType="circle"
            formatter={(value) => <span className="text-muted-foreground">{value}</span>}
          />

          {hasTarget && (
            <Line
              name="Target Cost"
              type="linear"
              dataKey="target"
              stroke="#ea580c"
              strokeWidth={2}
              strokeDasharray="6 4"
              dot={(props: { cx?: number; cy?: number; index?: number }) => {
                const { cx = 0, cy = 0, index = 0 } = props;
                const isLast = index === lastIdx;
                return (
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isLast ? 6 : 4}
                    fill="#ea580c"
                    stroke="var(--card)"
                    strokeWidth={isLast ? 2 : 1}
                  />
                );
              }}
              activeDot={{ r: 7, fill: '#ea580c' }}
              connectNulls
            />
          )}

          <Line
            name="Actual Cost"
            type="monotone"
            dataKey="cost"
            stroke="var(--primary)"
            strokeWidth={2.5}
            dot={(props: { cx?: number; cy?: number; index?: number }) => {
              const { cx = 0, cy = 0, index = 0 } = props;
              const isLast = index === lastIdx;
              return (
                <circle
                  cx={cx}
                  cy={cy}
                  r={isLast ? 9 : 5}
                  fill="var(--primary)"
                  stroke="var(--card)"
                  strokeWidth={isLast ? 3 : 2}
                  style={isLast ? { filter: 'drop-shadow(0 2px 6px color-mix(in srgb, var(--primary) 45%, transparent))' } : undefined}
                />
              );
            }}
            activeDot={{ r: 10, stroke: 'var(--card)', strokeWidth: 2 }}
            connectNulls
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

// Risk Badge Component
function RiskBadge({ risk }: { risk: RiskLevel }) {
  const colors: Record<RiskLevel, string> = {
    Critical: 'bg-red-100 text-red-800 border-red-300 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900',
    High: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800',
    Medium: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800',
    Low: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800',
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full border ${colors[risk]}`} style={{ fontSize: '0.6875rem', fontWeight: 500 }}>
      {risk} Risk
    </span>
  );
}

// Vendor Card Component (for Product Details tab)
interface VendorIngredient {
  name: string;
  quantity: number;
  unit: string;
  status: 'Mapped' | 'Unmapped' | 'Pending';
  lineTotal: number;
}

interface VendorCardProps {
  vendorName: string;
  vendorId: string | null;
  risk: RiskLevel;
  ingredients: VendorIngredient[];
  vendorTotal: number;
  contributionPct: number;
  defaultExpanded?: boolean;
}

function VendorCard({
  vendorName,
  vendorId,
  risk,
  ingredients,
  vendorTotal,
  contributionPct,
  defaultExpanded = false,
}: VendorCardProps) {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(defaultExpanded);

  const sorted = useMemo(() => [...ingredients].sort((a, b) => b.lineTotal - a.lineTotal), [ingredients]);
  const topName = sorted[0]?.name;

  return (
    <Card className="overflow-hidden shadow-sm rounded-xl border-border/80">
      <div className="px-3 py-2.5 flex items-stretch justify-between gap-2 border-b border-border/80 bg-muted/35">
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="flex items-start gap-3 flex-1 text-left min-w-0"
        >
          <div className="p-2 rounded-lg bg-primary/10 shrink-0 mt-0.5">
            <Building2 className="w-4 h-4 text-primary" />
          </div>
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-foreground truncate" style={{ fontSize: '0.9375rem', fontWeight: 600 }}>
                {vendorName}
              </h3>
              <RiskBadge risk={risk} />
            </div>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="text-foreground tabular-nums font-semibold" style={{ fontSize: '1rem' }}>
                ${vendorTotal.toFixed(2)}
              </span>
              <span className="text-muted-foreground tabular-nums" style={{ fontSize: '0.8125rem' }}>
                {contributionPct.toFixed(0)}% of product cost
              </span>
            </div>
            <p className="text-muted-foreground" style={{ fontSize: '0.75rem' }}>
              {ingredients.length} ingredient{ingredients.length !== 1 ? 's' : ''}
            </p>
          </div>
          {expanded ? <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0 mt-1" /> : <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0 mt-1" />}
        </button>
        <div onClick={(e) => e.stopPropagation()} className="shrink-0 flex items-start pt-0.5">
          <RowActions
            actions={[
              {
                label: 'View Vendor',
                icon: <Building2 className="w-4 h-4" />,
                onClick: () => {
                  if (vendorId) navigate(`/vendors/${vendorId}`);
                  else toast.message('No vendor linked for this group');
                },
              },
            ]}
          />
        </div>
      </div>

      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="px-3 py-2.5 bg-card">
              {ingredients.length === 0 ? (
                <div className="text-center py-5 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                  No ingredients mapped
                </div>
              ) : (
                <div className="space-y-1.5">
                  <p className="text-muted-foreground uppercase tracking-wide mb-2" style={{ fontSize: '0.625rem', fontWeight: 600 }}>
                    Ingredient breakdown
                  </p>
                  {sorted.map((ing, i) => {
                    const isTop = ing.name === topName && i === 0;
                    return (
                      <div
                        key={`${ing.name}-${i}`}
                        className={`flex items-center justify-between gap-3 py-2 px-2.5 rounded-lg border transition-colors ${
                          isTop
                            ? 'border-primary/40 bg-primary/[0.06] ring-1 ring-primary/15'
                            : 'border-transparent bg-muted/25 hover:bg-muted/40'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-foreground font-medium truncate" style={{ fontSize: '0.8125rem' }}>
                              {ing.name}
                            </span>
                            {isTop ? (
                              <span
                                className="shrink-0 rounded px-1.5 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
                                style={{ fontSize: '0.625rem', fontWeight: 600 }}
                              >
                                Top cost
                              </span>
                            ) : null}
                          </div>
                          <div className="text-muted-foreground mt-0.5" style={{ fontSize: '0.75rem' }}>
                            {ing.quantity} {ing.unit}
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="text-foreground tabular-nums font-semibold" style={{ fontSize: '0.8125rem' }}>
                            ${ing.lineTotal.toFixed(2)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {ing.status === 'Mapped' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                            {ing.status === 'Unmapped' && <XCircle className="w-3.5 h-3.5 text-red-600" />}
                            {ing.status === 'Pending' && <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  );
}

// BOM Vendor Card Component (for BOM tab)
interface BOMLineRow {
  ingredientName: string;
  quantity: number;
  unit: string;
  /** e.g. ``$0.50/L`` from line total ÷ qty converted to ingredient ``catalog_unit``. */
  costPerMasterLabel: string;
  lineTotal: number;
}

interface BOMVendorCardProps {
  productId: string;
  vendorName: string;
  vendorId: string | null;
  items: BOMLineRow[];
  periodLabel: string;
  /** Month-year key aligned with Cost period (e.g. Apr-2026); used for cost model lookup. */
  costPeriodKey: string;
  defaultExpanded?: boolean;
}

function BOMVendorCard({
  productId,
  vendorName,
  vendorId,
  items,
  periodLabel,
  costPeriodKey,
  defaultExpanded = false,
}: BOMVendorCardProps) {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [bomCostModels, setBomCostModels] = useState<BomCostModelRef[]>([]);
  const [bomCmLoading, setBomCmLoading] = useState(false);

  const totalCost = items.reduce((sum, item) => sum + item.lineTotal, 0);

  useEffect(() => {
    if (!productId || !costPeriodKey.trim()) {
      setBomCostModels([]);
      return;
    }
    let cancelled = false;
    setBomCmLoading(true);
    setBomCostModels([]);
    void fetchProductBomCostModels(productId, costPeriodKey, vendorId)
      .then((rows) => {
        if (!cancelled) setBomCostModels(rows);
      })
      .catch(() => {
        if (!cancelled) setBomCostModels([]);
      })
      .finally(() => {
        if (!cancelled) setBomCmLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [productId, costPeriodKey, vendorId]);

  return (
    <Card className="overflow-hidden">
      <div className="p-3 flex items-center justify-between gap-2 border-b border-border">
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="flex items-center gap-2 sm:gap-3 flex-1 text-left min-w-0"
        >
          <div className="p-1.5 rounded-lg bg-primary/10 shrink-0">
            <Building2 className="w-4 h-4 text-primary" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-foreground truncate" style={{ fontSize: '0.875rem', fontWeight: 600 }}>{vendorName}</h3>
            <p className="text-muted-foreground mt-0.5" style={{ fontSize: '0.6875rem' }}>
              {items.length} line{items.length !== 1 ? 's' : ''} · {periodLabel} · ${totalCost.toFixed(2)}
            </p>
          </div>
          {expanded ? <ChevronUp className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />}
        </button>
        <div
          className="flex items-center gap-2 shrink-0"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <label className="sr-only" htmlFor={`bom-cm-${productId}-${vendorId ?? 'indep'}`}>
            Cost models for {vendorName}
          </label>
          <select
            id={`bom-cm-${productId}-${vendorId ?? 'indep'}`}
            disabled={
              !costPeriodKey.trim() ||
              bomCmLoading ||
              (!bomCmLoading && bomCostModels.length === 0)
            }
            defaultValue=""
            key={`${costPeriodKey}-${vendorId ?? 'indep'}`}
            onChange={(e) => {
              const v = e.target.value;
              if (!v) return;
              const q = new URLSearchParams();
              q.set('period', costPeriodKey);
              navigate(`/cost-models/${v}?${q.toString()}`);
              e.target.value = '';
            }}
            className="max-w-[11rem] rounded-md border border-border bg-card text-foreground px-2 py-1.5 text-xs shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:opacity-50"
            title="Open a cost model for this vendor and cost period"
          >
            <option value="">
              {bomCmLoading ? 'Loading…' : bomCostModels.length === 0 ? 'No cost models' : 'Cost models…'}
            </option>
            {bomCostModels.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <RowActions actions={[
            {
              label: 'View Vendor',
              icon: <Building2 className="w-4 h-4" />,
              onClick: () => {
                if (vendorId) navigate(`/vendors/${vendorId}`);
                else toast.message('No vendor linked for this BOM group');
              },
            },
          ]} />
        </div>
      </div>

      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="overflow-x-auto border-t border-border/80 bg-muted/5">
              <table className="w-full text-xs sm:text-[0.8125rem]">
                <thead>
                  <tr className="border-b border-border bg-muted/30">
                    <th className="text-left px-2 sm:px-3 py-2 text-muted-foreground font-semibold uppercase tracking-wide" style={{ fontSize: '0.625rem' }}>Ingredient</th>
                    <th className="text-left px-2 sm:px-3 py-2 text-muted-foreground font-semibold uppercase tracking-wide whitespace-nowrap" style={{ fontSize: '0.625rem' }}>Qty</th>
                    <th className="text-right px-2 sm:px-3 py-2 text-muted-foreground font-semibold uppercase tracking-wide whitespace-nowrap" style={{ fontSize: '0.625rem' }}>Cost / unit</th>
                    <th className="text-right px-2 sm:px-3 py-2 text-muted-foreground font-semibold uppercase tracking-wide whitespace-nowrap" style={{ fontSize: '0.625rem' }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {items.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-2 sm:px-3 py-6 text-center text-muted-foreground"
                        style={{ fontSize: '0.8125rem' }}
                      >
                        No ingredients with BOM cost for {periodLabel || 'this period'}.
                      </td>
                    </tr>
                  ) : (
                    items.map((item, i) => (
                      <tr key={i} className="border-b border-border/50 last:border-0 hover:bg-muted/20">
                        <td className="px-2 sm:px-3 py-1.5 text-foreground font-medium max-w-[10rem] sm:max-w-none truncate" title={item.ingredientName}>{item.ingredientName}</td>
                        <td className="px-2 sm:px-3 py-1.5 text-muted-foreground whitespace-nowrap">{item.quantity} {item.unit}</td>
                        <td
                          className="px-2 sm:px-3 py-1.5 text-right tabular-nums text-foreground"
                          title="Cost for one ingredient master (catalog) unit, from this line’s total and displayed quantity"
                        >
                          {item.costPerMasterLabel}
                        </td>
                        <td className="px-2 sm:px-3 py-1.5 text-right font-medium tabular-nums">${item.lineTotal.toFixed(2)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
                {items.length > 0 ? (
                  <tfoot>
                    <tr className="border-t border-border bg-muted/40">
                      <td colSpan={3} className="px-2 sm:px-3 py-2 text-foreground font-semibold">Subtotal</td>
                      <td className="px-2 sm:px-3 py-2 text-right font-bold tabular-nums">${totalCost.toFixed(2)}</td>
                    </tr>
                  </tfoot>
                ) : null}
              </table>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  );
}

function normalizeRisk(level: string | null | undefined): RiskLevel {
  if (level === 'Critical' || level === 'High' || level === 'Medium' || level === 'Low') return level;
  return 'Medium';
}

/** Separate month + year dropdowns (all months, full year range); `idPrefix` keeps ids unique when two instances are mounted. */
function CostPeriodRow(props: {
  idPrefix: string;
  allMonths: readonly string[];
  allYears: string[];
  costMonth: string;
  setCostMonth: (v: string) => void;
  costYear: string;
  setCostYear: (v: string) => void;
  className?: string;
}) {
  const {
    idPrefix,
    allMonths,
    allYears,
    costMonth,
    setCostMonth,
    costYear,
    setCostYear,
    className = '',
  } = props;

  return (
    <div className={`flex flex-wrap items-center gap-2 ${className}`}>
      <CalendarRange className="w-3.5 h-3.5 text-muted-foreground shrink-0" aria-hidden />
      <span className="text-muted-foreground" style={{ fontSize: '0.75rem' }}>Cost period</span>
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor={`${idPrefix}-cost-period-month`}>
          Month
        </label>
        <select
          id={`${idPrefix}-cost-period-month`}
          value={allMonths.includes(costMonth as (typeof MONTH_LABELS)[number]) ? costMonth : allMonths[0]}
          onChange={(e) => setCostMonth(e.target.value)}
          className="rounded-md border border-border bg-card text-foreground px-2.5 py-1.5 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20 min-w-[5.5rem]"
        >
          {allMonths.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor={`${idPrefix}-cost-period-year`}>
          Year
        </label>
        <select
          id={`${idPrefix}-cost-period-year`}
          value={allYears.includes(costYear) ? costYear : (allYears[allYears.length - 1] ?? '')}
          onChange={(e) => setCostYear(e.target.value)}
          className="rounded-md border border-border bg-card text-foreground px-2.5 py-1.5 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-primary/20 min-w-[4.5rem]"
        >
          {allYears.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

export function ProductDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [full, setFull] = useState<ProductFullPayload | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [tab, setTab] = useState('details');
  const [deleting, setDeleting] = useState(false);
  /** Cost period (month + year) aligned with `Mon-YYYY` keys in BOM / unit cost JSON. */
  const [costMonth, setCostMonth] = useState<string>('');
  const [costYear, setCostYear] = useState<string>('');

  useEffect(() => {
    if (!id) return;
    setLoadError(false);
    setCostMonth('');
    setCostYear('');
    fetchProductFull(id)
      .then(setFull)
      .catch(() => {
        setLoadError(true);
        setFull(null);
      });
  }, [id]);

  const periodKeys = useMemo(() => (full ? collectPeriodKeys(full) : []), [full]);

  const yearOptions = useMemo(() => buildYearOptions(), []);

  useEffect(() => {
    if (!full) return;
    const now = new Date();
    const dm = MONTH_LABELS[now.getMonth()];
    const dy = String(now.getFullYear());
    if (periodKeys.length > 0) {
      const latest = periodKeys[periodKeys.length - 1];
      const p = parsePeriodKey(latest);
      if (p) {
        setCostYear(p.year);
        setCostMonth(p.month);
        return;
      }
    }
    setCostYear(dy);
    setCostMonth(dm);
  }, [full?.product.id, periodKeys.join('|')]);

  const effectivePeriod = useMemo(() => {
    if (!costYear || !costMonth) return '';
    return buildPeriodKey(costMonth, costYear);
  }, [costYear, costMonth]);

  const costTargetChartData = useMemo((): CostTargetPoint[] => {
    const uc = full?.product.unit_cost_by_period;
    const raw = full?.product.target_cost;
    const targetNum = raw != null ? Number(raw) : null;
    const target = targetNum != null && !Number.isNaN(targetNum) ? targetNum : null;
    if (!uc || Object.keys(uc).length === 0) return [];
    return sortCostPeriodKeys(Object.keys(uc)).map((k) => ({
      period: k,
      cost: uc[k] ?? 0,
      target,
    }));
  }, [full?.product.unit_cost_by_period, full?.product.target_cost]);

  const bomVisibleLineCount = useMemo(() => {
    if (!full) return 0;
    if (!costMonth || !costYear) {
      return full.vendors.reduce((n, v) => n + v.ingredients.length, 0);
    }
    return full.vendors.reduce(
      (n, v) =>
        n +
        v.ingredients.filter((ing) => ingredientHasBomCostForSelection(ing, costMonth, costYear)).length,
      0
    );
  }, [full, costMonth, costYear]);

  if (loadError) {
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-2 text-muted-foreground">
        <p style={{ fontSize: '0.875rem' }}>Could not load product.</p>
        <Button variant="secondary" onClick={() => navigate('/products')}>Back to products</Button>
      </div>
    );
  }

  if (!full) return <div className="flex items-center justify-center h-64 text-muted-foreground">Loading...</div>;

  const { product } = full;
  const unitCostByPeriod = product.unit_cost_by_period;
  const resolvedProductPeriodKey = resolveMatchingPeriodKey(unitCostByPeriod, costMonth, costYear);
  const unitForDisplay =
    resolvedProductPeriodKey && unitCostByPeriod && resolvedProductPeriodKey in unitCostByPeriod
      ? unitCostByPeriod[resolvedProductPeriodKey]
      : 0;

  const displayProduct = {
    sku: product.sku,
    name: product.name,
    category: product.category,
    vendor: product.primary_vendor_name ?? '',
    unitCost: unitForDisplay,
    targetCost: product.target_cost ?? 0,
    margin: product.margin ?? 0,
    ingredientCount: product.ingredient_count,
    lastUpdated: product.last_updated,
    status: product.status,
    mappingType: product.mapping_type,
  };

  const periodLabelActive = effectivePeriod || 'Latest';

  const costVsTargetSummary = (() => {
    const cur = displayProduct.unitCost;
    const tgt = displayProduct.targetCost;
    if (tgt <= 0) return null;
    if (cur > tgt) {
      const pct = Math.round(((cur - tgt) / tgt) * 100);
      return { tone: 'above' as const, text: `${pct}% ABOVE TARGET` };
    }
    const headroom = Math.round(((tgt - cur) / tgt) * 100);
    return { tone: 'within' as const, text: `${headroom}% BELOW TARGET` };
  })();

  const underTarget = displayProduct.targetCost > 0 && displayProduct.unitCost <= displayProduct.targetCost;
  const progressPct =
    displayProduct.targetCost > 0
      ? Math.min(100, (displayProduct.unitCost / displayProduct.targetCost) * 100)
      : 0;

  const vendorContributions = full.vendors.map((v) => {
    const ingredients = v.ingredients.map((ing) => ({
      name: ing.name,
      quantity: ing.quantity,
      unit: ing.unit,
      status: 'Mapped' as const,
      lineTotal: lineTotalForSelected(ing, costMonth, costYear),
    }));
    const vendorTotal = ingredients.reduce((s, x) => s + x.lineTotal, 0);
    return {
      vendorId: v.vendor_id ?? null,
      name: v.vendor_name,
      risk: normalizeRisk(v.risk_level),
      ingredients,
      vendorTotal,
    };
  });
  const bomTotalForShare = vendorContributions.reduce((s, v) => s + v.vendorTotal, 0);

  const showPeriodControl =
    periodKeys.length > 0 || (product.unit_cost_by_period && Object.keys(product.unit_cost_by_period).length > 0);

  return (
    <div className="max-w-6xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-1 [&_nav]:mb-0">
        <Breadcrumbs items={[{ label: 'Products', path: '/products' }, { label: displayProduct.name }]} />
        <div className="flex items-center gap-2 shrink-0">
          <Button
            variant="ghost"
            className="text-destructive hover:text-destructive"
            disabled={deleting || !id}
            onClick={async () => {
              if (!id || !window.confirm(`Delete product "${displayProduct.name}"? This cannot be undone.`)) return;
              setDeleting(true);
              try {
                await deleteProduct(id);
                toast.success('Product deleted');
                navigate('/products');
              } catch (e) {
                toast.error(e instanceof Error ? e.message : 'Failed to delete');
              } finally {
                setDeleting(false);
              }
            }}
          >
            <Trash2 className="w-4 h-4" /> Delete
          </Button>
          <Button variant="secondary" onClick={() => navigate(`/products/${id}/edit`)}>
            <Edit className="w-4 h-4" /> Edit
          </Button>
        </div>
      </div>

      <div className="mb-4">
        <TabNav tabs={[{ key: 'details', label: 'Product Details' }, { key: 'bom', label: 'Bill of Materials', count: bomVisibleLineCount }]} activeTab={tab} onChange={setTab} />
      </div>

      {tab === 'details' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
          <div className="lg:col-span-2 flex flex-col gap-6 min-w-0">
            <Card className="p-5 h-auto border-border/80">
              <h3 className="text-foreground mb-4" style={{ fontSize: '0.9375rem', fontWeight: 600 }}>Product Information</h3>
              <div className="grid grid-cols-2 gap-3 sm:gap-4">
                {[
                  ['SKU', displayProduct.sku],
                  ['Category', displayProduct.category],
                  ['Primary Vendor', displayProduct.vendor || '—'],
                  ['Mapping', displayProduct.mappingType],
                  [`Unit cost${periodKeys.length ? ` (${periodLabelActive})` : ''}`, `$${displayProduct.unitCost.toFixed(2)}`],
                  ['Target Cost', `$${displayProduct.targetCost.toFixed(2)}`],
                  ['Margin', `${displayProduct.margin}%`],
                  ['Raw Materials', String(displayProduct.ingredientCount)],
                  ['Last Updated', formatDate(displayProduct.lastUpdated)],
                ].map(([k, v], i) => (
                  <div key={i}>
                    <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>{k}</div>
                    <div className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{v}</div>
                  </div>
                ))}
              </div>
            </Card>

            <div className="space-y-2">
              <h3 className="text-foreground" style={{ fontSize: '0.9375rem', fontWeight: 600 }}>Vendors</h3>
              {vendorContributions.length === 0 ? (
                <Card className="p-8 text-center text-muted-foreground border-dashed" style={{ fontSize: '0.8125rem' }}>
                  No vendor-mapped BOM lines for this product.
                </Card>
              ) : null}
              {vendorContributions.map((vendor, i) => (
                <VendorCard
                  key={i}
                  vendorName={vendor.name}
                  vendorId={vendor.vendorId}
                  risk={vendor.risk}
                  ingredients={vendor.ingredients}
                  vendorTotal={vendor.vendorTotal}
                  contributionPct={bomTotalForShare > 0 ? (vendor.vendorTotal / bomTotalForShare) * 100 : 0}
                  defaultExpanded={i === 0}
                />
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-6 min-w-0">
            <Card className="p-3 border-border/80 shadow-sm">
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-muted-foreground" style={{ fontSize: '0.6875rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Status</span>
                <StatusBadge status={displayProduct.status} />
              </div>
              <div className="flex justify-between gap-3 items-start">
                <div>
                  <p className="text-muted-foreground mb-0.5" style={{ fontSize: '0.625rem', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Current ({periodLabelActive})</p>
                  <p className="text-foreground tabular-nums" style={{ fontSize: '1.25rem', fontWeight: 600 }}>${displayProduct.unitCost.toFixed(2)}</p>
                </div>
                <div className="text-right">
                  <p className="text-muted-foreground mb-0.5" style={{ fontSize: '0.625rem', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Target</p>
                  <p className="text-muted-foreground tabular-nums" style={{ fontSize: '0.9375rem', fontWeight: 600 }}>${displayProduct.targetCost.toFixed(2)}</p>
                </div>
              </div>
              <div className="mt-3 pt-3 border-t border-border/60">
                <p className="text-muted-foreground mb-1" style={{ fontSize: '0.625rem', fontWeight: 500 }}>Cost vs target</p>
                {costVsTargetSummary ? (
                  <p
                    className={
                      costVsTargetSummary.tone === 'above'
                        ? 'text-amber-700 dark:text-amber-300/90'
                        : 'text-emerald-700 dark:text-emerald-300/90'
                    }
                    style={{ fontSize: '0.8125rem', fontWeight: 600 }}
                  >
                    {costVsTargetSummary.text}
                  </p>
                ) : (
                  <p className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>—</p>
                )}
              </div>
            </Card>

            <Card className="p-3 border-border/80 shadow-sm">
              <h4 className="text-muted-foreground mb-2" style={{ fontSize: '0.6875rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Cost vs target (by month)</h4>
              <div className="min-h-[200px]">
                <CostVsTargetDotChart data={costTargetChartData} />
              </div>
            </Card>
          </div>
        </div>
      )}
      
      {tab === 'bom' && (
        <div className="space-y-2">
          <CostPeriodRow
            idPrefix="bom"
            allMonths={MONTH_LABELS}
            allYears={yearOptions}
            costMonth={costMonth}
            setCostMonth={setCostMonth}
            costYear={costYear}
            setCostYear={setCostYear}
            className="mb-1 px-0.5"
          />
          {full.vendors.length === 0 ? (
            <Card className="p-8 text-center border-dashed">
              <div className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                No BOM available for this product
              </div>
            </Card>
          ) : (
            full.vendors.map((v, i) => (
              <BOMVendorCard
                key={v.vendor_id ? String(v.vendor_id) : `indep-${i}-${v.vendor_name}`}
                productId={product.id}
                vendorName={v.vendor_name || 'Independent'}
                vendorId={v.vendor_id}
                periodLabel={periodLabelActive}
                costPeriodKey={effectivePeriod}
                items={v.ingredients
                  .filter(
                    (ing) =>
                      !costMonth ||
                      !costYear ||
                      ingredientHasBomCostForSelection(ing, costMonth, costYear)
                  )
                  .map((ing) => {
                    const lineTotal = lineTotalForSelected(ing, costMonth, costYear);
                    const catalog = (ing.catalog_unit ?? '').trim();
                    return {
                      ingredientName: ing.name,
                      quantity: ing.quantity,
                      unit: ing.unit,
                      costPerMasterLabel: formatBomLineCostPerMasterUnit(
                        lineTotal,
                        ing.quantity,
                        ing.unit,
                        catalog
                      ),
                      lineTotal,
                    };
                  })}
                defaultExpanded={i === 0}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}