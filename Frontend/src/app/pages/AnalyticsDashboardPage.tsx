import { useState, useEffect } from 'react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  PieChart, Pie, Cell, ScatterChart, Scatter, ZAxis, BarChart, Bar,
} from 'recharts';
import { PageHeader, Card, Breadcrumbs, formatCurrency, Select } from '../components/ui-shared';
import { fetchComplianceTrend, fetchVendorPerformance, fetchVarianceHeatmap, fetchSpendByCategory } from '../api/mockApi';
import { Download, Filter } from 'lucide-react';
import { motion } from 'motion/react';

export function AnalyticsDashboardPage() {
  const [complianceData, setComplianceData] = useState<any[]>([]);
  const [vendorPerf, setVendorPerf] = useState<any[]>([]);
  const [heatmapData, setHeatmapData] = useState<any[]>([]);
  const [spendData, setSpendData] = useState<any[]>([]);
  const [compliancePeriod, setCompliancePeriod] = useState('9m');
  const [vendorMetric, setVendorMetric] = useState('score');

  useEffect(() => {
    fetchComplianceTrend().then(setComplianceData);
    fetchVendorPerformance().then(setVendorPerf);
    fetchVarianceHeatmap().then(setHeatmapData);
    fetchSpendByCategory().then(setSpendData);
  }, []);

  // Prepare scatter data from vendor performance - ensure unique keys
  const scatterData = vendorPerf.map((v, idx) => ({
    x: v.contracts,
    y: v.score,
    z: Math.abs(v.variance) * 50 + 100,
    name: v.vendor,
    onTime: v.onTime,
    variance: v.variance,
    id: `scatter-${idx}`,
  }));

  // Prepare horizontal bar data from heatmap
  const horizontalBarData = heatmapData.map(row => ({
    vendor: row.vendor,
    'Raw Material': row.rawMaterial,
    'Processing': row.processing,
    'Packaging': row.packaging,
    'Logistics': row.logistics,
    'Overhead': row.overhead,
    total: row.rawMaterial + row.processing + row.packaging + row.logistics + row.overhead,
  })).sort((a, b) => b.total - a.total);

  // Donut chart for variance distribution
  const varianceDistribution = [
    { name: 'Low (<3%)', value: heatmapData.reduce((acc, r) => acc + [r.rawMaterial, r.processing, r.packaging, r.logistics, r.overhead].filter(v => v < 3).length, 0), color: '#16A34A' },
    { name: 'Medium (3-8%)', value: heatmapData.reduce((acc, r) => acc + [r.rawMaterial, r.processing, r.packaging, r.logistics, r.overhead].filter(v => v >= 3 && v < 8).length, 0), color: '#F59E0B' },
    { name: 'High (8-15%)', value: heatmapData.reduce((acc, r) => acc + [r.rawMaterial, r.processing, r.packaging, r.logistics, r.overhead].filter(v => v >= 8 && v < 15).length, 0), color: '#F97316' },
    { name: 'Critical (>15%)', value: heatmapData.reduce((acc, r) => acc + [r.rawMaterial, r.processing, r.packaging, r.logistics, r.overhead].filter(v => v >= 15).length, 0), color: '#DC2626' },
  ];

  const ChartHeader = ({ title, children }: { title: string; children?: React.ReactNode }) => (
    <div className="flex items-center justify-between mb-4">
      <h3 className="text-foreground" style={{ fontSize: '0.9375rem' }}>{title}</h3>
      <div className="flex items-center gap-2">
        {children}
        <button className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary-light transition-colors" title="Export">
          <Download className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  return (
    <div>
      <div className="mb-3">
        <Breadcrumbs items={[{ label: 'Analytics' }]} />
      </div>
      <PageHeader title="Analytics Dashboard" subtitle="Compliance trends, vendor performance, and cost variance analysis" />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-6">
        {/* Compliance Trend */}
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="lg:col-span-2">
          <Card className="p-5">
            <ChartHeader title="Compliance Trend">
              <select
                value={compliancePeriod}
                onChange={e => setCompliancePeriod(e.target.value)}
                className="px-2 py-1 bg-secondary rounded text-muted-foreground border-0" style={{ fontSize: '0.6875rem' }}
              >
                <option value="6m">6 Months</option>
                <option value="9m">9 Months</option>
                <option value="12m">12 Months</option>
              </select>
            </ChartHeader>
            <div className="h-64">
              {complianceData.length > 0 && (
                <ResponsiveContainer width="100%" height={256}>
                  <LineChart data={complianceData}>
                    <defs>
                      <linearGradient id="complianceGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#4F46E5" stopOpacity={0.1} />
                        <stop offset="95%" stopColor="#4F46E5" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid key="grid" strokeDasharray="3 3" stroke="#F1F5F9" />
                    <XAxis key="xaxis" dataKey="month" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                    <YAxis key="yaxis" domain={[70, 100]} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} />
                    <Tooltip key="tooltip" contentStyle={{ fontSize: '0.75rem', borderRadius: '8px', border: '1px solid #E2E8F0', boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }} />
                    <Legend key="legend" wrapperStyle={{ fontSize: '0.6875rem' }} />
                    <Line key="line-compliance" type="monotone" dataKey="compliance" stroke="#4F46E5" strokeWidth={2.5} dot={{ r: 4, fill: '#4F46E5', strokeWidth: 2, stroke: '#fff' }} activeDot={{ r: 6 }} name="Compliance %" fill="url(#complianceGrad)" />
                    <Line key="line-target" type="monotone" dataKey="target" stroke="#DC2626" strokeDasharray="5 5" strokeWidth={1.5} dot={false} name="Target" />
                  </LineChart>
                </ResponsiveContainer>
              )}
            </div>
          </Card>
        </motion.div>

        {/* Spend by Category Donut */}
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
          <Card className="p-5">
            <ChartHeader title="Spend by Category" />
            <div className="h-48">
              {spendData.length > 0 && (
                <ResponsiveContainer width="100%" height={192}>
                  <PieChart>
                    <Pie key="pie-spend" data={spendData} cx="50%" cy="50%" innerRadius={50} outerRadius={75} dataKey="value" paddingAngle={3} strokeWidth={0} nameKey="name">
                      {spendData.map((entry: any, i: number) => <Cell key={`spend-${i}`} fill={entry.color} />)}
                    </Pie>
                    <Tooltip key="tooltip-spend" formatter={(v: any) => formatCurrency(v)} contentStyle={{ fontSize: '0.75rem', borderRadius: '8px', border: '1px solid #E2E8F0' }} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
            <div className="space-y-1.5 mt-2">
              {spendData.map((entry: any, i: number) => (
                <div key={i} className="flex items-center justify-between group hover:bg-background px-2 py-0.5 rounded transition-colors">
                  <div className="flex items-center gap-2"><div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: entry.color }} /><span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>{entry.name}</span></div>
                  <span className="text-foreground" style={{ fontSize: '0.6875rem', fontWeight: 500 }}>{formatCurrency(entry.value)}</span>
                </div>
              ))}
            </div>
          </Card>
        </motion.div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
        {/* Vendor Performance Scatter Plot */}
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }}>
          <Card className="p-5">
            <ChartHeader title="Vendor Performance Scatter">
              <select className="px-2 py-1 bg-secondary rounded text-muted-foreground border-0" style={{ fontSize: '0.6875rem' }}>
                <option>Score vs Contracts</option>
                <option>On-Time vs Variance</option>
              </select>
            </ChartHeader>
            <div className="h-64">
              {scatterData.length > 0 && (
                <ResponsiveContainer width="100%" height={256}>
                  <ScatterChart>
                    <CartesianGrid key="scatter-grid" strokeDasharray="3 3" stroke="#F1F5F9" />
                    <XAxis key="scatter-xaxis" dataKey="x" name="Contracts" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} label={{ value: 'Contracts', position: 'bottom', fontSize: 11, fill: '#94A3B8' }} />
                    <YAxis key="scatter-yaxis" dataKey="y" name="Score" domain={[60, 100]} tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} label={{ value: 'Score', angle: -90, position: 'insideLeft', fontSize: 11, fill: '#94A3B8' }} />
                    <ZAxis key="scatter-zaxis" dataKey="z" range={[80, 400]} />
                    <Tooltip
                      key="scatter-tooltip"
                      cursor={{ strokeDasharray: '3 3' }}
                      content={({ payload }) => {
                        if (!payload?.length) return null;
                        const d = payload[0].payload;
                        return (
                          <div className="bg-popover border border-border rounded-lg px-3 py-2 shadow-lg" style={{ fontSize: '0.75rem' }}>
                            <p style={{ fontWeight: 600 }} className="text-foreground">{d.name}</p>
                            <p className="text-muted-foreground">Score: {d.y} · Contracts: {d.x}</p>
                            <p className="text-muted-foreground">On-Time: {d.onTime}% · Variance: {d.variance > 0 ? '+' : ''}{d.variance}%</p>
                          </div>
                        );
                      }}
                    />
                    <Scatter key="scatter-data" data={scatterData} fill="#4F46E5" fillOpacity={0.7} stroke="#4F46E5" strokeWidth={1} />
                  </ScatterChart>
                </ResponsiveContainer>
              )}
            </div>
          </Card>
        </motion.div>

        {/* Variance Distribution Donut */}
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}>
          <Card className="p-5">
            <ChartHeader title="Variance Distribution" />
            <div className="h-52">
              {varianceDistribution.some(d => d.value > 0) && (
                <ResponsiveContainer width="100%" height={208}>
                  <PieChart>
                    <Pie key="pie-variance" data={varianceDistribution} cx="50%" cy="50%" innerRadius={55} outerRadius={85} dataKey="value" paddingAngle={3} strokeWidth={0} nameKey="name">
                      {varianceDistribution.map((entry, i) => <Cell key={`var-${i}`} fill={entry.color} />)}
                    </Pie>
                    <Tooltip key="tooltip-variance" contentStyle={{ fontSize: '0.75rem', borderRadius: '8px', border: '1px solid #E2E8F0' }} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>
            <div className="flex flex-wrap gap-3 mt-2 justify-center">
              {varianceDistribution.map((entry, i) => (
                <div key={i} className="flex items-center gap-1.5">
                  <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: entry.color }} />
                  <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>{entry.name} ({entry.value})</span>
                </div>
              ))}
            </div>
          </Card>
        </motion.div>
      </div>

      {/* Cost Variance by Vendor - Horizontal Bar */}
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }}>
        <Card className="p-5 mb-6">
          <ChartHeader title="Cost Variance by Vendor (Stacked)" />
          <div className="h-72">
            {horizontalBarData.length > 0 && (
              <ResponsiveContainer width="100%" height={288}>
                <BarChart data={horizontalBarData} layout="vertical" barSize={20}>
                  <CartesianGrid key="bar-grid" strokeDasharray="3 3" stroke="#F1F5F9" horizontal={false} />
                  <XAxis key="bar-xaxis" type="number" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} unit="%" />
                  <YAxis key="bar-yaxis" dataKey="vendor" type="category" tick={{ fontSize: 11, fill: '#94A3B8' }} axisLine={false} tickLine={false} width={80} />
                  <Tooltip key="bar-tooltip" contentStyle={{ fontSize: '0.75rem', borderRadius: '8px', border: '1px solid #E2E8F0', boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }} formatter={(v: any) => `${v.toFixed(1)}%`} />
                  <Legend key="bar-legend" wrapperStyle={{ fontSize: '0.6875rem' }} />
                  <Bar key="bar-raw" dataKey="Raw Material" stackId="a" fill="#4F46E5" radius={[0, 0, 0, 0]} />
                  <Bar key="bar-processing" dataKey="Processing" stackId="a" fill="#14B8A6" />
                  <Bar key="bar-packaging" dataKey="Packaging" stackId="a" fill="#8B5CF6" />
                  <Bar key="bar-logistics" dataKey="Logistics" stackId="a" fill="#F59E0B" />
                  <Bar key="bar-overhead" dataKey="Overhead" stackId="a" fill="#EF4444" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Card>
      </motion.div>

      {/* Vendor Performance Table */}
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }}>
        <Card className="mb-6">
          <div className="px-5 py-4 border-b border-border flex items-center justify-between">
            <h3 className="text-foreground" style={{ fontSize: '0.9375rem' }}>Vendor Performance</h3>
            <button className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary-light transition-colors" title="Export">
              <Download className="w-4 h-4" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead><tr className="border-b border-border bg-background">
                {['Vendor', 'Score', 'Contracts', 'On-Time %', 'Avg Variance'].map(h => (
                  <th key={h} className="text-left px-4 py-3"><span className="text-muted-foreground" style={{ fontSize: '0.75rem', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em' }}>{h}</span></th>
                ))}
              </tr></thead>
              <tbody>
                {vendorPerf.map(v => (
                  <tr key={v.vendor} className="border-b border-secondary dark:border-muted hover:bg-background transition-colors">
                    <td className="px-4 py-3 text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{v.vendor}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="w-16 bg-border rounded-full h-2"><div className={`h-2 rounded-full ${v.score >= 90 ? 'bg-emerald-500' : v.score >= 80 ? 'bg-amber-500' : 'bg-red-500'}`} style={{ width: `${v.score}%` }} /></div>
                        <span className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{v.score}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>{v.contracts}</td>
                    <td className="px-4 py-3 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>{v.onTime}%</td>
                    <td className="px-4 py-3"><span className={Math.abs(v.variance) > 5 ? 'text-red-600' : Math.abs(v.variance) > 2 ? 'text-amber-600' : 'text-emerald-600'} style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{v.variance > 0 ? '+' : ''}{v.variance}%</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </motion.div>
    </div>
  );
}