import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useState,
} from 'react';
import { Search } from 'lucide-react';
import {
  fetchCostModelById,
  fetchCostModels,
  patchIngredientLineItem,
  postManualNextMonthIngredients,
} from '../../api/apiClient';
import { isUnitCostEditableByContractModelCount } from '../../utils/unitCostEditability';

export type CostModelIngredientRow = {
  lineId: string;
  ingredientId: string | null;
  ingredientName: string;
  unit: string;
  quantity: number;
  unitCost: number;
  unitsPerCase: number;
  totalCost: number;
  /** From CEI.rules (via API `allowable_change_period_months`). Typical values: 1, 3, 6, 12 (months). */
  allowableChangePeriod: number | null;
  unitCostEditable: boolean;
};

function safeNum(v: unknown): number {
  if (v === '' || v === null || v === undefined) return 0;
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  return Number.isFinite(n) ? n : 0;
}

/** Allows in-progress decimals like "0." or "." while typing (plain Number() collapses those). */
const DECIMAL_TYPING = /^-?\d*\.?\d*$/;

function parseAllowableChangePeriod(row: Record<string, unknown>): number | null {
  const v = row.allowable_change_period_months;
  if (v == null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.floor(n);
}

/** Maps CEI `allowable_change_period_months` to a short UI label (column cadence). */
function changePeriodCadenceLabel(months: number): string {
  switch (months) {
    case 1:
      return 'Monthly';
    case 3:
      return 'Quarterly';
    case 6:
      return 'Semi-annual';
    case 12:
      return 'Annually';
    default:
      return `${months} mo.`;
  }
}

function mapLineItem(row: Record<string, unknown>): CostModelIngredientRow {
  const quantity = safeNum(row.quantity);
  const unitCost = safeNum(row.unit_cost);
  const upcRaw = row.units_per_case;
  const unitsPerCase =
    upcRaw === '' || upcRaw === null || upcRaw === undefined
      ? 0
      : Math.round(safeNum(upcRaw));
  const totalCost = quantity * unitCost;
  return {
    lineId: String(row.id),
    ingredientId: row.ingredient_id != null ? String(row.ingredient_id) : null,
    ingredientName: String(row.ingredient_name ?? ''),
    unit: String(row.unit ?? '—'),
    quantity,
    unitCost,
    unitsPerCase,
    totalCost,
    allowableChangePeriod: parseAllowableChangePeriod(row),
    unitCostEditable: true,
  };
}

export type CostModelIngredientsGridHandle = {
  saveEdits: () => Promise<string | undefined>;
  getValidationIngredientPayload: () => Array<{
    ingredient_id: string | null;
    qty: number;
    unit_cost: number;
    units_per_case: number;
    total_cost: number;
    id: string;
  }>;
};

type Props = {
  costModelId: string;
  reloadKey?: number;
  manualNextMonthSourceId?: string;
};

export const CostModelIngredientsGrid = forwardRef<CostModelIngredientsGridHandle, Props>(
  function CostModelIngredientsGrid({ costModelId, reloadKey = 0, manualNextMonthSourceId }, ref) {
    const [rows, setRows] = useState<CostModelIngredientRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [search, setSearch] = useState('');
    /** Raw unit-cost string while editing so values like "0." are not collapsed by Number(). */
    const [unitCostDraftByLine, setUnitCostDraftByLine] = useState<Record<string, string>>({});

    const load = useCallback(async () => {
      if (!costModelId) return;
      setLoading(true);
      setLoadError(null);
      try {
        const m = await fetchCostModelById(costModelId);
        const raw = Array.isArray(m?.ingredient_line_items) ? m!.ingredient_line_items : [];

        const contractId = (m as { contract_id?: string | null })?.contract_id;
        let contractCostModelCount = 0;
        if (contractId) {
          try {
            const { total, items } = await fetchCostModels({
              contractId: String(contractId),
              pageSize: 500,
              showAllVersions: true,
            });
            contractCostModelCount = total > 0 ? total : items.length;
          } catch {
            contractCostModelCount = 0;
          }
        }

        const nextRows = (raw as Record<string, unknown>[]).map((r) => mapLineItem(r)).map((r) => ({
          ...r,
          unitCostEditable: isUnitCostEditableByContractModelCount(
            contractCostModelCount,
            r.allowableChangePeriod
          ),
        }));

        setRows(nextRows);
      } catch (e) {
        setLoadError(e instanceof Error ? e.message : 'Failed to load ingredients');
        setRows([]);
      } finally {
        setLoading(false);
      }
    }, [costModelId]);

    useEffect(() => {
      load().catch(() => {});
    }, [load, reloadKey]);

    useEffect(() => {
      setUnitCostDraftByLine({});
    }, [reloadKey, costModelId]);

    const updateRow = useCallback(
      (lineId: string, patch: Partial<Pick<CostModelIngredientRow, 'quantity' | 'unitCost' | 'unitsPerCase'>>) => {
        setRows((prev) =>
          prev.map((r) => {
            if (r.lineId !== lineId) return r;
            const next = { ...r, ...patch };
            const q = patch.quantity !== undefined ? patch.quantity : r.quantity;
            const uc = patch.unitCost !== undefined ? patch.unitCost : r.unitCost;
            const upc = patch.unitsPerCase !== undefined ? patch.unitsPerCase : r.unitsPerCase;
            const totalCost = safeNum(q) * safeNum(uc);
            return {
              ...next,
              quantity: safeNum(q),
              unitCost: safeNum(uc),
              unitsPerCase: Math.round(safeNum(upc)),
              totalCost,
            };
          })
        );
      },
      []
    );

    const onNumberInput = (
      lineId: string,
      field: 'quantity' | 'unitCost' | 'unitsPerCase',
      raw: string
    ) => {
      if (field === 'unitCost') {
        const row = rows.find((x) => x.lineId === lineId);
        if (row && !row.unitCostEditable) return;
      }
      const n = raw.trim() === '' ? 0 : Number(raw);
      const val = Number.isFinite(n) ? n : 0;
      if (field === 'unitsPerCase') {
        updateRow(lineId, { unitsPerCase: Math.round(val) });
      } else if (field === 'quantity') {
        updateRow(lineId, { quantity: val });
      } else {
        updateRow(lineId, { unitCost: val });
      }
    };

    const onUnitCostInput = (lineId: string, raw: string) => {
      const row = rows.find((x) => x.lineId === lineId);
      if (row && !row.unitCostEditable) return;

      const normalized = raw.replace(/,/g, '.');
      if (normalized !== '' && !DECIMAL_TYPING.test(normalized)) return;

      setUnitCostDraftByLine((prev) => ({ ...prev, [lineId]: normalized }));

      const t = normalized.trim();
      let num = 0;
      if (t === '' || t === '-' || t === '.' || t === '-.') {
        num = 0;
      } else if (/^-?\d+\.$/.test(t)) {
        num = Number(t.slice(0, -1));
      } else {
        num = Number(t);
      }
      if (!Number.isFinite(num)) num = 0;
      updateRow(lineId, { unitCost: num });
    };

    const clearUnitCostDraft = (lineId: string) => {
      setUnitCostDraftByLine((prev) => {
        if (!(lineId in prev)) return prev;
        const next = { ...prev };
        delete next[lineId];
        return next;
      });
    };

    const saveEdits = useCallback(async (): Promise<string | undefined> => {
      if (manualNextMonthSourceId) {
        const res = await postManualNextMonthIngredients(manualNextMonthSourceId, {
          ingredients: rows.map((r) => ({
            ingredient_name: r.ingredientName,
            quantity: r.quantity,
            unit_cost: r.unitCost,
            units_per_case: r.unitsPerCase,
            total_cost: r.totalCost,
            unit: r.unit === '—' || !r.unit?.trim() ? undefined : r.unit,
          })),
        });
        return res.cost_model_id;
      }
      await Promise.all(
        rows.map((r) =>
          patchIngredientLineItem(r.lineId, {
            quantity: r.quantity,
            unit_cost: r.unitCost,
            units_per_case: r.unitsPerCase,
            total_cost: r.totalCost,
          })
        )
      );
      return undefined;
    }, [rows, manualNextMonthSourceId]);

    const getValidationIngredientPayload = useCallback(() => {
      return rows.map((r) => ({
        id: r.lineId,
        ingredient_id: r.ingredientId,
        qty: r.quantity,
        unit_cost: r.unitCost,
        units_per_case: r.unitsPerCase,
        total_cost: r.totalCost,
      }));
    }, [rows]);

    useImperativeHandle(
      ref,
      () => ({
        saveEdits,
        getValidationIngredientPayload,
      }),
      [saveEdits, getValidationIngredientPayload]
    );

    const filtered = useMemo(() => {
      const q = search.trim().toLowerCase();
      if (!q) return rows;
      return rows.filter((r) => r.ingredientName.toLowerCase().includes(q));
    }, [rows, search]);

    const footerTotal = useMemo(
      () => rows.reduce((sum, r) => sum + (Number.isFinite(r.totalCost) ? r.totalCost : 0), 0),
      [rows]
    );

    if (loading) {
      return (
        <div
          className="flex flex-1 flex-col items-center justify-center py-12 text-center text-muted-foreground"
          style={{ fontSize: '0.8125rem' }}
        >
          Loading ingredients…
        </div>
      );
    }

    if (loadError) {
      return (
        <div
          className="flex flex-1 flex-col items-center justify-center py-8 text-center text-red-600 dark:text-red-400"
          style={{ fontSize: '0.8125rem' }}
        >
          {loadError}
        </div>
      );
    }

    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="mb-3 flex shrink-0 items-center gap-2">
          <div className="relative max-w-xs flex-1">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <input
              type="search"
              placeholder="Search…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-border bg-background text-foreground placeholder:text-muted-foreground"
              style={{ fontSize: '0.8125rem' }}
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-auto rounded-lg border border-border">
          <table className="w-full min-w-0 table-fixed border-collapse">
            <thead className="sticky top-0 z-[1] bg-background shadow-[0_1px_0_0_hsl(var(--border))]">
              <tr className="border-b border-border bg-background">
                {[
                  { key: 'ingredient', label: 'RAW MATERIALS', className: 'w-[20%] min-w-0' },
                  { key: 'cadence', label: 'CHANGE FREQUENCY', className: 'w-[14%] whitespace-nowrap' },
                  { key: 'unit', label: 'UNIT', className: 'w-[8%]' },
                  { key: 'qty', label: 'QTY', className: 'w-[11%]' },
                  { key: 'uc', label: 'UNIT COST', className: 'w-[13%]' },
                  { key: 'upc', label: 'UNITS / CASE', className: 'w-[11%]' },
                  { key: 'tot', label: 'TOTAL', className: 'w-[12%]' },
                ].map((col) => (
                  <th
                    key={col.key}
                    className={`bg-background py-2 text-left align-bottom ${
                      col.key === 'cadence' ? 'pl-0 pr-2' : 'px-2'
                    } ${col.className ?? ''}`}
                  >
                    <span
                      className="text-muted-foreground"
                      style={{
                        fontSize: '0.5625rem',
                        fontWeight: 600,
                        letterSpacing: col.key === 'cadence' ? 'normal' : '0.04em',
                      }}
                    >
                      {col.label}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-2 py-8 text-center text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                    No ingredient lines for this cost model.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.lineId} className="border-b border-border hover:bg-muted/40 transition-colors">
                    <td className="min-w-0 px-2 py-2 align-middle">
                      <span
                        className="text-foreground block truncate"
                        style={{ fontSize: '0.8125rem', fontWeight: 500 }}
                      >
                        {r.ingredientName}
                      </span>
                    </td>
                    <td
                      className="pl-0 pr-2 py-2 text-muted-foreground align-middle text-left"
                      style={{ fontSize: '0.75rem' }}
                      title={
                        r.allowableChangePeriod != null
                          ? `Allowable change period: every ${r.allowableChangePeriod} month(s)`
                          : undefined
                      }
                    >
                      {r.allowableChangePeriod != null
                        ? changePeriodCadenceLabel(r.allowableChangePeriod)
                        : '—'}
                    </td>
                    <td className="px-2 py-2 text-muted-foreground align-middle" style={{ fontSize: '0.75rem' }}>
                      {r.unit}
                    </td>
                    <td className="px-2 py-1.5 align-middle">
                      <input
                        type="text"
                        inputMode="decimal"
                        className="w-full min-w-0 max-w-full px-1.5 py-1 rounded border border-border bg-background text-foreground"
                        style={{ fontSize: '0.75rem' }}
                        value={r.quantity === 0 ? '' : String(r.quantity)}
                        onChange={(e) => onNumberInput(r.lineId, 'quantity', e.target.value)}
                      />
                    </td>
                    <td className="px-2 py-1.5 align-middle">
                      <input
                        type="text"
                        inputMode="decimal"
                        readOnly={!r.unitCostEditable}
                        title={
                          r.unitCostEditable
                            ? undefined
                            : r.allowableChangePeriod != null
                              ? 'Unit cost can be edited when the number of cost models for this contract is divisible by the ingredient allowable change period.'
                              : undefined
                        }
                        className={
                          'w-full min-w-0 max-w-full px-1.5 py-1 rounded border ' +
                          (r.unitCostEditable
                            ? 'border-border bg-background text-foreground'
                            : 'border-gray-200 bg-gray-50 text-gray-300 cursor-not-allowed dark:border-zinc-900 dark:bg-zinc-900/40 dark:text-zinc-400')
                        }
                        style={{ fontSize: '0.75rem' }}
                        value={
                          r.lineId in unitCostDraftByLine
                            ? unitCostDraftByLine[r.lineId]
                            : r.unitCost === 0
                              ? ''
                              : String(r.unitCost)
                        }
                        onChange={(e) => onUnitCostInput(r.lineId, e.target.value)}
                        onBlur={() => clearUnitCostDraft(r.lineId)}
                      />
                    </td>
                    <td className="px-2 py-1.5 align-middle">
                      <input
                        type="text"
                        inputMode="numeric"
                        className="w-full min-w-0 max-w-full px-1.5 py-1 rounded border border-border bg-background text-foreground"
                        style={{ fontSize: '0.75rem' }}
                        value={r.unitsPerCase === 0 ? '' : String(r.unitsPerCase)}
                        onChange={(e) => onNumberInput(r.lineId, 'unitsPerCase', e.target.value)}
                      />
                    </td>
                    <td
                      className="px-2 py-2 align-middle tabular-nums text-foreground"
                      style={{ fontSize: '0.8125rem', fontWeight: 600 }}
                    >
                      {(Number.isFinite(r.totalCost) ? r.totalCost : 0).toFixed(2)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-3 flex shrink-0 items-center justify-end gap-3 border-t border-border px-1 pt-3">
          <span className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>
            Total Ingredient Cost
          </span>
          <span className="text-foreground tabular-nums" style={{ fontSize: '0.9375rem', fontWeight: 700 }}>
            ${footerTotal.toFixed(2)}
          </span>
        </div>
      </div>
    );
  }
);
