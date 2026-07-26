import { useState, useEffect, useMemo } from 'react';
import { X, FileText, Download, ShieldCheck, CheckCircle2, XCircle, AlertTriangle } from 'lucide-react';
import { Card, Button, StatusBadge, formatCurrency } from './ui-shared';
import { fetchValidationReportById } from '../api/apiClient';
import { toast } from 'sonner';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';

export interface ValidationReportModalProps {
  reportId: string | null;
  open: boolean;
  onClose: () => void;
}

export function ValidationReportModal({ reportId, open, onClose }: ValidationReportModalProps) {
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !reportId) {
      setReport(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetchValidationReportById(reportId)
      .then((r) => {
        if (!cancelled) setReport(r);
      })
      .catch((e) => {
        if (!cancelled) {
          toast.error(e instanceof Error ? e.message : 'Failed to generate report');
          onClose();
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, reportId, onClose]);

  const {
    comparativeData,
    distributionData,
    coverage,
    insights,
    recommendation,
  } = useMemo(() => {
    if (!report) return { comparativeData: [], distributionData: [], coverage: { included: 0, excluded: 0 }, insights: [], recommendation: {} };
    
    const lines = report.ingredient_lines || [];
    const mfgLines = report.manufacturing_line_items || [];
    
    const compData: any[] = [];
    let included = 0;
    let excluded = 0;

    const allLines = [...lines, ...mfgLines];
    
    allLines.forEach((l) => {
      const name = l.ingredient_name || l.item;
      const prior = l.prior_cost || 0;
      const current = l.unit_cost || l.cost || 0;
      if (l.validation_status) included++;
      else excluded++;
      
      if (prior > 0 || current > 0) {
        compData.push({
          name: name?.substring(0, 15) + (name?.length > 15 ? '...' : ''),
          fullName: name,
          prior,
          current,
          variance: prior > 0 ? ((current - prior) / prior) * 100 : 0
        });
      }
    });

    const passed = report.passed_checks || 0;
    const failed = report.discrepancies || 0;
    const total = report.total_checks || 0;
    const flagged = total - passed - failed; // rough approx for pending/flagged

    const distData = [
      { name: 'Passed', value: passed, color: '#059669' },
      { name: 'Failed', value: failed, color: '#dc2626' },
      { name: 'Other', value: Math.max(0, flagged), color: '#d97706' }
    ].filter(d => d.value > 0);

    const generatedInsights = [];
    if (failed > 0) {
      generatedInsights.push(`Found ${failed} critical discrepancies requiring immediate attention.`);
    } else {
      generatedInsights.push(`No critical issues found. All core validations passed.`);
    }
    
    const maxVarianceItem = compData.reduce((prev, current) => (Math.abs(current.variance) > Math.abs(prev.variance) ? current : prev), { variance: 0, fullName: '' });
    if (Math.abs(maxVarianceItem.variance) > 5) {
      generatedInsights.push(`Significant deviation observed in ${maxVarianceItem.fullName} with a ${maxVarianceItem.variance > 0 ? 'cost increase' : 'cost decrease'} of ${Math.abs(maxVarianceItem.variance).toFixed(1)}%.`);
    }

    let rec = { text: 'Approve', reason: 'Validation passed within acceptable thresholds.', conf: 'High', color: 'text-emerald-600' };
    if (report.overall_score !== null) {
      if (report.overall_score < 60) {
        rec = { text: 'Reject', reason: 'Overall score is below acceptable minimum (60%).', conf: 'High', color: 'text-red-600' };
      } else if (report.overall_score < 80 || failed > 0) {
        rec = { text: 'Review', reason: 'Anomalies detected. Manual review recommended.', conf: 'Medium', color: 'text-amber-600' };
      }
    }

    return {
      comparativeData: compData.sort((a, b) => b.current - a.current).slice(0, 10), // Top 10 by current cost
      distributionData: distData,
      coverage: { included, excluded },
      insights: generatedInsights,
      recommendation: rec
    };
  }, [report]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div className="max-w-5xl w-full mx-4 max-h-[90vh] flex flex-col bg-background rounded-xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0 bg-muted/30">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-indigo-50 dark:bg-indigo-900/20 flex items-center justify-center">
              <FileText className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
            </div>
            <div>
              <h2 className="text-foreground text-lg font-semibold">
                Validation Report {report?.cost_model_name ? `- ${report.cost_model_name}` : ''}
              </h2>
              <p className="text-muted-foreground text-sm">
                {report?.vendor_name ? `Vendor: ${report.vendor_name}` : 'Detailed validation analysis'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => window.print()} disabled={loading}>
              <Download className="w-4 h-4 mr-2" /> Export
            </Button>
            <button
              onClick={onClose}
              className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto print:p-0 print:overflow-visible">
          {loading ? (
            <div className="flex flex-col items-center justify-center h-64 gap-4">
              <div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin"></div>
              <p className="text-muted-foreground">Generating comprehensive report...</p>
            </div>
          ) : report ? (
            <div className="space-y-8">
              
              {/* 1. Executive Summary */}
              <section>
                <h3 className="text-lg font-semibold mb-4 flex items-center gap-2"><ShieldCheck className="w-5 h-5 text-indigo-500" /> Executive Summary</h3>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <Card className="p-4 bg-muted/10">
                    <p className="text-sm text-muted-foreground mb-1">Overall Status</p>
                    <div className="mt-1"><StatusBadge status={report.status} /></div>
                  </Card>
                  <Card className="p-4 bg-muted/10">
                    <p className="text-sm text-muted-foreground mb-1">Health Score</p>
                    <div className={`text-2xl font-bold ${report.overall_score >= 80 ? 'text-emerald-600' : report.overall_score >= 60 ? 'text-amber-600' : 'text-red-600'}`}>
                      {report.overall_score ?? '—'}%
                    </div>
                  </Card>
                  <Card className="p-4 bg-muted/10">
                    <p className="text-sm text-muted-foreground mb-1">Risk Level</p>
                    <div className="text-xl font-bold text-foreground">
                      {report.discrepancies > 3 ? <span className="text-red-600 flex items-center gap-1"><AlertTriangle className="w-5 h-5"/> High</span> : report.discrepancies > 0 ? <span className="text-amber-600 flex items-center gap-1"><AlertTriangle className="w-5 h-5"/> Medium</span> : <span className="text-emerald-600 flex items-center gap-1"><CheckCircle2 className="w-5 h-5"/> Low</span>}
                    </div>
                  </Card>
                  <Card className="p-4 bg-muted/10">
                    <p className="text-sm text-muted-foreground mb-1">Critical Issues</p>
                    <div className="text-2xl font-bold text-foreground">
                      {report.discrepancies}
                    </div>
                  </Card>
                </div>
              </section>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                {/* 2. Comparative Analysis */}
                <section>
                  <h3 className="text-lg font-semibold mb-4">Comparative Analysis (Top 10)</h3>
                  <Card className="p-4 h-[300px]">
                    {comparativeData.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={comparativeData} margin={{ top: 10, right: 10, left: 0, bottom: 20 }}>
                          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e5e7eb" />
                          <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-30} textAnchor="end" />
                          <YAxis tick={{ fontSize: 12 }} width={50} />
                          <RechartsTooltip 
                            formatter={(value: number) => formatCurrency(value)}
                            labelStyle={{ color: '#000' }}
                          />
                          <Legend verticalAlign="top" height={36} />
                          <Bar dataKey="prior" name="Baseline Cost" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                          <Bar dataKey="current" name="Computed Cost" fill="#4f46e5" radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="flex items-center justify-center h-full text-muted-foreground text-sm">No comparative data available</div>
                    )}
                  </Card>
                </section>

                {/* 3. Distribution Breakdown */}
                <section>
                  <h3 className="text-lg font-semibold mb-4">Validation Outcomes</h3>
                  <Card className="p-4 h-[300px] flex items-center justify-center">
                    {distributionData.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={distributionData}
                            cx="50%"
                            cy="50%"
                            innerRadius={60}
                            outerRadius={80}
                            paddingAngle={5}
                            dataKey="value"
                          >
                            {distributionData.map((entry, index) => (
                              <Cell key={`cell-${index}`} fill={entry.color} />
                            ))}
                          </Pie>
                          <RechartsTooltip />
                          <Legend verticalAlign="bottom" />
                        </PieChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="text-muted-foreground text-sm">No checks performed</div>
                    )}
                  </Card>
                </section>
              </div>

              {/* 4. Detailed Entity-Level Analysis */}
              <section>
                <h3 className="text-lg font-semibold mb-4">Entity-Level Variance Analysis</h3>
                <Card className="overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="text-xs text-muted-foreground bg-muted/30 uppercase">
                        <tr>
                          <th className="px-6 py-3">Component Name</th>
                          <th className="px-6 py-3">Baseline Cost</th>
                          <th className="px-6 py-3">Computed Cost</th>
                          <th className="px-6 py-3">Variance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {comparativeData.map((item, idx) => (
                          <tr key={idx} className="hover:bg-muted/10">
                            <td className="px-6 py-3 font-medium text-foreground">{item.fullName}</td>
                            <td className="px-6 py-3">{formatCurrency(item.prior)}</td>
                            <td className="px-6 py-3">{formatCurrency(item.current)}</td>
                            <td className="px-6 py-3">
                              <span className={item.variance > 0 ? 'text-red-600' : item.variance < 0 ? 'text-emerald-600' : 'text-muted-foreground'}>
                                {item.variance > 0 ? '+' : ''}{item.variance.toFixed(2)}%
                              </span>
                            </td>
                          </tr>
                        ))}
                        {comparativeData.length === 0 && (
                          <tr>
                            <td colSpan={4} className="px-6 py-8 text-center text-muted-foreground">
                              No cost data available for variance calculation.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </section>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* 5. Validation Summary & 6. Coverage */}
                <div className="space-y-6">
                  <section>
                    <h3 className="text-lg font-semibold mb-3">Validation Summary</h3>
                    <Card className="p-4 space-y-3">
                      <div className="flex justify-between items-center">
                        <span className="text-muted-foreground">Total Checks</span>
                        <span className="font-semibold">{report.total_checks}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-muted-foreground">Passed</span>
                        <span className="font-semibold text-emerald-600">{report.total_checks > 0 ? Math.round((report.passed_checks / report.total_checks) * 100) : 0}%</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-muted-foreground">Failed</span>
                        <span className="font-semibold text-red-600">{report.total_checks > 0 ? Math.round((report.discrepancies / report.total_checks) * 100) : 0}%</span>
                      </div>
                    </Card>
                  </section>

                  <section>
                    <h3 className="text-lg font-semibold mb-3">Coverage</h3>
                    <Card className="p-4 space-y-3">
                      <div className="flex justify-between items-center">
                        <span className="text-muted-foreground flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-500" /> Included Components</span>
                        <span className="font-semibold">{coverage.included}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-muted-foreground flex items-center gap-2"><XCircle className="w-4 h-4 text-muted-foreground" /> Excluded Components</span>
                        <span className="font-semibold">{coverage.excluded}</span>
                      </div>
                    </Card>
                  </section>
                </div>

                {/* 7. Insights & 8. Final Recommendation */}
                <div className="space-y-6">
                  <section>
                    <h3 className="text-lg font-semibold mb-3">Key Insights</h3>
                    <Card className="p-4 space-y-3">
                      <ul className="space-y-2 list-disc list-inside text-sm text-foreground">
                        {insights.map((insight, idx) => (
                          <li key={idx} className="leading-relaxed">{insight}</li>
                        ))}
                      </ul>
                    </Card>
                  </section>

                  <section>
                    <h3 className="text-lg font-semibold mb-3">Final Recommendation</h3>
                    <Card className="p-5 border-l-4 border-indigo-500 bg-indigo-50/50 dark:bg-indigo-900/10">
                      <div className="flex items-center gap-3 mb-2">
                        <span className={`text-xl font-bold uppercase ${recommendation.color}`}>
                          {recommendation.text}
                        </span>
                        <StatusBadge status={recommendation.conf} />
                      </div>
                      <p className="text-sm text-foreground mt-2">{recommendation.reason}</p>
                    </Card>
                  </section>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>
      
      <style>{`
        @media print {
          body * {
            visibility: hidden;
          }
          .fixed, .fixed * {
            visibility: visible;
          }
          .fixed {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            background: white !important;
            box-shadow: none !important;
          }
          .print\\:hidden, button {
            display: none !important;
          }
          Card {
            break-inside: avoid;
            box-shadow: none !important;
            border: 1px solid #e5e7eb;
          }
        }
      `}</style>
    </div>
  );
}
