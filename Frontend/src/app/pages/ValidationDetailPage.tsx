import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router';
import { ShieldCheck, Package, ChevronDown } from 'lucide-react';
import {
  Breadcrumbs,
  PageHeader,
  Card,
  StatusBadge,
  Button,
  formatDate,
  formatCurrency,
} from '../components/ui-shared';
import { fetchValidationReportById } from '../api/apiClient';

type IngredientLineApi = {
  id: string;
  ingredient_name: string;
  quantity: number | null;
  unit: string | null;
  unit_cost: number | null;
  total_cost: number | null;
  prior_cost: number | null;
  rate_of_change: number | null;
  validation_status: string | null;
  violations: unknown[];
  agent_summary: string | null;
  contract_ref: string | null;
  status: string;
};

type ManufacturingLineApi = {
  id: string;
  item: string;
  cost: number | null;
  prior_cost: number | null;
  rate_of_change: number | null;
  validation_status: string | null;
  violations: unknown[];
  agent_summary: string | null;
  status: string;
};

type ValidationReportDetailApi = {
  id: string;
  cost_model_id: string;
  cost_model_name: string | null;
  vendor_name: string | null;
  status: string;
  overall_score: number | null;
  discrepancies: number;
  total_checks: number;
  passed_checks: number;
  created_at: string;
  completed_at?: string | null;
  summary_json?: Record<string, unknown> | null;
  ingredient_lines: IngredientLineApi[];
  manufacturing_line_items?: ManufacturingLineApi[];
};

function formatNum(n: number | null | undefined): string {
  if (n == null || Number.isNaN(Number(n))) return '—';
  return String(n);
}

function lineValidationLabel(vs: string | null | undefined): string {
  if (!vs) return '—';
  const u = vs.toUpperCase();
  if (u === 'PASSED') return 'Passed';
  if (u === 'FLAGGED') return 'Flagged';
  if (u === 'UNMATCHED') return 'Unmatched';
  if (u === 'PENDING') return 'Pending';
  return vs;
}

function lineValidationClass(vs: string | null | undefined): string {
  const u = (vs || '').toUpperCase();
  if (u === 'PASSED') return 'text-emerald-600';
  if (u === 'FLAGGED') return 'text-amber-600';
  if (u === 'UNMATCHED') return 'text-red-600';
  return 'text-muted-foreground';
}

export function ValidationDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [report, setReport] = useState<ValidationReportDetailApi | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Which ingredient row has Summary expanded (one at a time). */
  const [summaryOpenLineId, setSummaryOpenLineId] = useState<string | null>(null);
  const [summaryOpenMfgLineId, setSummaryOpenMfgLineId] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchValidationReportById(id)
      .then((r) => {
        if (!cancelled) setReport(r as ValidationReportDetailApi);
      })
      .catch((e) => {
        if (!cancelled)
          setError(e instanceof Error ? e.message : 'Failed to load validation report');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground">
        Loading validation report...
      </div>
    );
  }

  if (error || !report) {
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-3 text-muted-foreground">
        <p>{error || 'Report not found.'}</p>
        <Button variant="secondary" onClick={() => navigate('/validation')}>
          Back to list
        </Button>
      </div>
    );
  }

  const lines = report.ingredient_lines ?? [];
  const mfgLines = report.manufacturing_line_items ?? [];
  const title = report.cost_model_name || 'Cost model validation';
  const subtitle = report.vendor_name || undefined;
  const overallSummary =
    typeof report.summary_json?.overall_summary === 'string'
      ? report.summary_json.overall_summary.trim()
      : '';

  const score = report.overall_score;
  const scoreClass =
    score != null
      ? score >= 80
        ? 'text-emerald-600'
        : score >= 60
          ? 'text-amber-600'
          : 'text-red-600'
      : 'text-muted-foreground';

  return (
    <div>
      <Breadcrumbs
        items={[{ label: 'Validation', path: '/validation' }, { label: title }]}
      />
      <PageHeader
        title={`Validation: ${title}`}
        subtitle={subtitle}
        actions={
          <Button
            variant="secondary"
            onClick={() => navigate(`/cost-models/${report.cost_model_id}`)}
          >
            <Package className="w-4 h-4" /> Open cost model
          </Button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-2">
        {[
          {
            label: 'Overall score',
            node:
              score != null ? (
                <div className={`mt-1 ${scoreClass}`} style={{ fontSize: '1.25rem', fontWeight: 600 }}>
                  {score}%
                </div>
              ) : (
                <div className="mt-1 text-muted-foreground" style={{ fontSize: '1.25rem', fontWeight: 600 }}>
                  —
                </div>
              ),
          },
          {
            label: 'Validation status',
            node: (
              <div className="mt-1">
                <StatusBadge status={report.status} />
              </div>
            ),
          },
          {
            label: 'Discrepancies',
            node: (
              <div className="mt-1 text-foreground" style={{ fontSize: '1.25rem', fontWeight: 600 }}>
                {report.discrepancies}
              </div>
            ),
          },
          {
            label: 'Checks passed',
            node: (
              <div className="mt-1 text-foreground" style={{ fontSize: '1.25rem', fontWeight: 600 }}>
                {report.passed_checks}/{report.total_checks}
              </div>
            ),
          },
        ].map((item, i) => (
          <Card key={i} className="p-4">
            <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>
              {item.label}
            </div>
            {item.node}
          </Card>
        ))}
      </div>
      <p className="text-muted-foreground mb-6" style={{ fontSize: '0.75rem', lineHeight: 1.5 }}>
        Metrics above come from the last validation run: one check per raw-material and manufacturing line. Pass =
        line passed contract rules; fail = unmatched or flagged. Score = passed ÷ total checks × 100. Discrepancies =
        failed checks.
      </p>

      {overallSummary ? (
        <Card className="p-5 mb-6">
          <div className="text-muted-foreground mb-2" style={{ fontSize: '0.6875rem' }}>
            Summary
          </div>
          <p className="text-foreground" style={{ fontSize: '0.875rem', lineHeight: 1.6 }}>
            {overallSummary}
          </p>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6">
        <Card className="p-4">
          <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>
            Created
          </div>
          <div className="mt-1 text-foreground" style={{ fontSize: '0.875rem' }}>
            {formatDate(report.created_at)}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>
            Completed
          </div>
          <div className="mt-1 text-foreground" style={{ fontSize: '0.875rem' }}>
            {report.completed_at ? formatDate(report.completed_at) : '—'}
          </div>
        </Card>
      </div>

      <Card>
        <div className="px-5 py-4 border-b border-border flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-indigo-600" />
          <h3 className="text-foreground" style={{ fontSize: '0.9375rem' }}>
            Raw materials (ingredient lines)
          </h3>
        </div>
        <div className="divide-y divide-secondary">
          {lines.map((line) => {
            const viols = Array.isArray(line.violations) ? line.violations : [];
            const summaryText = (line.agent_summary || '').trim();
            const hasSummaryContent = summaryText.length > 0 || viols.length > 0;
            const summaryExpanded = summaryOpenLineId === line.id;
            return (
              <div key={line.id} className="border-l-4 border-border px-5 py-5 space-y-3">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-[12rem]">
                    <div className="text-foreground" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
                      {line.ingredient_name}
                    </div>
                    <div
                      className={`${lineValidationClass(line.validation_status)}`}
                      style={{ fontSize: '0.75rem', fontWeight: 500 }}
                    >
                      {lineValidationLabel(line.validation_status)}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-2 text-sm flex-1">
                    <div>
                      <div className="text-muted-foreground" style={{ fontSize: '0.625rem' }}>
                        Unit cost
                      </div>
                      <div className="text-foreground font-medium">
                        {line.unit_cost != null ? formatCurrency(Number(line.unit_cost)) : '—'}
                        {line.unit ? ` / ${line.unit}` : ''}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground" style={{ fontSize: '0.625rem' }}>
                        Qty / Total
                      </div>
                      <div className="text-foreground">
                        {formatNum(line.quantity)}
                        {line.total_cost != null ? (
                          <span className="text-muted-foreground">
                            {' '}
                            · {formatCurrency(Number(line.total_cost))}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground" style={{ fontSize: '0.625rem' }}>
                        Prior cost
                      </div>
                      <div className="text-foreground">
                        {line.prior_cost != null ? formatCurrency(Number(line.prior_cost)) : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground" style={{ fontSize: '0.625rem' }}>
                        Rate of change
                      </div>
                      <div className="text-foreground">
                        {line.rate_of_change != null ? `${formatNum(line.rate_of_change)}%` : '—'}
                      </div>
                    </div>
                  </div>
                </div>

                {hasSummaryContent ? (
                  <div className="rounded-lg border border-border bg-muted/20">
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-muted/40 transition-colors"
                      onClick={() =>
                        setSummaryOpenLineId(summaryExpanded ? null : line.id)
                      }
                      aria-expanded={summaryExpanded}
                    >
                      <span className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>
                        Summary
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${summaryExpanded ? 'rotate-180' : ''}`}
                      />
                    </button>
                    {summaryExpanded ? (
                      <div className="border-t border-border px-4 pb-4 pt-1 space-y-3">
                        {summaryText ? (
                          <p className="text-foreground" style={{ fontSize: '0.8125rem', lineHeight: 1.6 }}>
                            {summaryText}
                          </p>
                        ) : null}
                        {viols.length > 0 ? (
                          <div>
                            <div className="text-muted-foreground mb-1" style={{ fontSize: '0.6875rem' }}>
                              Flags / violations
                            </div>
                            <ul className="list-disc pl-5 text-foreground" style={{ fontSize: '0.8125rem' }}>
                              {viols.map((v, idx) => (
                                <li key={idx}>
                                  {typeof v === 'object' && v !== null && 'message' in v
                                    ? String((v as { message: unknown }).message)
                                    : JSON.stringify(v)}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {line.contract_ref ? (
                  <p className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                    <span className="font-medium text-foreground">Contract ref: </span>
                    {line.contract_ref}
                  </p>
                ) : null}
              </div>
            );
          })}
          {lines.length === 0 && (
            <div className="p-8 text-center text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
              No ingredient lines on this cost model.
            </div>
          )}
        </div>
      </Card>

      <Card className="mt-6">
        <div className="px-5 py-4 border-b border-border flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-indigo-600" />
          <h3 className="text-foreground" style={{ fontSize: '0.9375rem' }}>
            Manufacturing (conversion & burden lines)
          </h3>
        </div>
        <div className="divide-y divide-secondary">
          {mfgLines.map((line) => {
            const viols = Array.isArray(line.violations) ? line.violations : [];
            const summaryText = (line.agent_summary || '').trim();
            const hasSummaryContent = summaryText.length > 0 || viols.length > 0;
            const summaryExpanded = summaryOpenMfgLineId === line.id;
            return (
              <div key={line.id} className="border-l-4 border-border px-5 py-5 space-y-3">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-[12rem]">
                    <div className="text-foreground" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
                      {line.item}
                    </div>
                    <div
                      className={`${lineValidationClass(line.validation_status)}`}
                      style={{ fontSize: '0.75rem', fontWeight: 500 }}
                    >
                      {lineValidationLabel(line.validation_status)}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-2 text-sm flex-1">
                    <div>
                      <div className="text-muted-foreground" style={{ fontSize: '0.625rem' }}>
                        Cost
                      </div>
                      <div className="text-foreground font-medium">
                        {line.cost != null ? formatCurrency(Number(line.cost)) : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground" style={{ fontSize: '0.625rem' }}>
                        Prior cost
                      </div>
                      <div className="text-foreground">
                        {line.prior_cost != null ? formatCurrency(Number(line.prior_cost)) : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted-foreground" style={{ fontSize: '0.625rem' }}>
                        Rate of change
                      </div>
                      <div className="text-foreground">
                        {line.rate_of_change != null ? `${formatNum(line.rate_of_change)}%` : '—'}
                      </div>
                    </div>
                  </div>
                </div>

                {hasSummaryContent ? (
                  <div className="rounded-lg border border-border bg-muted/20">
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left hover:bg-muted/40 transition-colors"
                      onClick={() =>
                        setSummaryOpenMfgLineId(summaryExpanded ? null : line.id)
                      }
                      aria-expanded={summaryExpanded}
                    >
                      <span className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>
                        Summary
                      </span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${summaryExpanded ? 'rotate-180' : ''}`}
                      />
                    </button>
                    {summaryExpanded ? (
                      <div className="border-t border-border px-4 pb-4 pt-1 space-y-3">
                        {summaryText ? (
                          <p className="text-foreground" style={{ fontSize: '0.8125rem', lineHeight: 1.6 }}>
                            {summaryText}
                          </p>
                        ) : null}
                        {viols.length > 0 ? (
                          <div>
                            <div className="text-muted-foreground mb-1" style={{ fontSize: '0.6875rem' }}>
                              Flags / violations
                            </div>
                            <ul className="list-disc pl-5 text-foreground" style={{ fontSize: '0.8125rem' }}>
                              {viols.map((v, idx) => (
                                <li key={idx}>
                                  {typeof v === 'object' && v !== null && 'message' in v
                                    ? String((v as { message: unknown }).message)
                                    : JSON.stringify(v)}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
          {mfgLines.length === 0 && (
            <div className="p-8 text-center text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
              No manufacturing lines on this cost model.
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
