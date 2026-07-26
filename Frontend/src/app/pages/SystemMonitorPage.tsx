import { useState, useEffect, useCallback } from 'react';
import { AlertCircle, AlertTriangle, Info, CheckCircle2, RefreshCw, Clock, Loader2, XCircle, Database, Cpu, HardDrive, Activity, GripVertical, Maximize2, Minimize2 } from 'lucide-react';
import { PageHeader, Card, Breadcrumbs, TabNav, formatDate } from '../components/ui-shared';
import { fetchSystemMetrics, fetchAlerts, fetchJobLogs } from '../api/mockApi';
import type { SystemMetric, Alert, JobLog } from '../data/system';
import { motion, AnimatePresence } from 'motion/react';

interface TileConfig {
  id: string;
  title: string;
  type: 'metric' | 'alerts' | 'jobs' | 'chart';
  size: 'small' | 'medium' | 'large';
}

const defaultTiles: TileConfig[] = [
  { id: 'metrics', title: 'System Metrics', type: 'metric', size: 'large' },
  { id: 'active-alerts', title: 'Active Alerts', type: 'alerts', size: 'medium' },
  { id: 'active-jobs', title: 'Active Jobs', type: 'jobs', size: 'medium' },
  { id: 'health', title: 'Health Overview', type: 'chart', size: 'small' },
];

export function SystemMonitorPage() {
  const [metrics, setMetrics] = useState<SystemMetric[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [jobLogs, setJobLogs] = useState<JobLog[]>([]);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [alertFilter, setAlertFilter] = useState<'all' | 'active' | 'resolved'>('all');
  const [tiles, setTiles] = useState<TileConfig[]>(defaultTiles);
  const [draggedTile, setDraggedTile] = useState<string | null>(null);
  const [dragOverTile, setDragOverTile] = useState<string | null>(null);

  useEffect(() => {
    fetchSystemMetrics().then(setMetrics);
    fetchAlerts().then(setAlerts);
    fetchJobLogs().then(setJobLogs);
  }, []);

  const filteredAlerts = alerts.filter(a => {
    if (alertFilter === 'active') return !a.resolved;
    if (alertFilter === 'resolved') return a.resolved;
    return true;
  });

  const activeAlertCount = alerts.filter(a => !a.resolved).length;

  // Drag and Drop handlers
  const handleDragStart = (tileId: string) => setDraggedTile(tileId);
  const handleDragOver = (e: React.DragEvent, tileId: string) => { e.preventDefault(); setDragOverTile(tileId); };
  const handleDragEnd = () => { setDraggedTile(null); setDragOverTile(null); };
  const handleDrop = (targetId: string) => {
    if (!draggedTile || draggedTile === targetId) return;
    const newTiles = [...tiles];
    const dragIdx = newTiles.findIndex(t => t.id === draggedTile);
    const dropIdx = newTiles.findIndex(t => t.id === targetId);
    const [removed] = newTiles.splice(dragIdx, 1);
    newTiles.splice(dropIdx, 0, removed);
    setTiles(newTiles);
    setDraggedTile(null);
    setDragOverTile(null);
  };

  const toggleTileSize = (id: string) => {
    setTiles(prev => prev.map(t => {
      if (t.id !== id) return t;
      const sizes: ('small' | 'medium' | 'large')[] = ['small', 'medium', 'large'];
      const idx = sizes.indexOf(t.size);
      return { ...t, size: sizes[(idx + 1) % sizes.length] };
    }));
  };

  const sizeClasses = { small: 'col-span-1', medium: 'col-span-1 lg:col-span-2', large: 'col-span-1 lg:col-span-3' };

  const alertIcon = (type: string) => {
    switch (type) {
      case 'error': return <AlertCircle className="w-4 h-4 text-red-600" />;
      case 'warning': return <AlertTriangle className="w-4 h-4 text-amber-600" />;
      case 'success': return <CheckCircle2 className="w-4 h-4 text-emerald-600" />;
      default: return <Info className="w-4 h-4 text-blue-600" />;
    }
  };

  const alertBg = (type: string) => {
    switch (type) {
      case 'error': return 'border-l-red-500 bg-red-50/50 dark:bg-red-900/10';
      case 'warning': return 'border-l-amber-500 bg-amber-50/50 dark:bg-amber-900/10';
      case 'success': return 'border-l-emerald-500 bg-emerald-50/50 dark:bg-emerald-900/10';
      default: return 'border-l-blue-500 bg-blue-50/50 dark:bg-blue-900/10';
    }
  };

  const statusColor = (status: string) => {
    switch (status) {
      case 'healthy': return 'text-emerald-600 bg-emerald-50 dark:bg-emerald-900/30';
      case 'warning': return 'text-amber-600 bg-amber-50 dark:bg-amber-900/30';
      case 'critical': return 'text-red-600 bg-red-50 dark:bg-red-900/30';
      default: return 'text-muted-foreground bg-secondary dark:bg-muted';
    }
  };

  const progressColor = (status: string) => {
    switch (status) {
      case 'healthy': return 'bg-emerald-500';
      case 'warning': return 'bg-amber-500';
      case 'critical': return 'bg-red-500';
      default: return 'bg-muted-foreground';
    }
  };

  const metricIcon = (name: string) => {
    if (name.includes('CPU')) return <Cpu className="w-5 h-5" />;
    if (name.includes('Memory') || name.includes('Storage')) return <HardDrive className="w-5 h-5" />;
    if (name.includes('Database')) return <Database className="w-5 h-5" />;
    return <Activity className="w-5 h-5" />;
  };

  const jobStatusIcon = (status: string) => {
    switch (status) {
      case 'completed': return <CheckCircle2 className="w-4 h-4 text-emerald-600" />;
      case 'running': return <Loader2 className="w-4 h-4 text-blue-600 animate-spin" />;
      case 'failed': return <XCircle className="w-4 h-4 text-red-600" />;
      default: return <Clock className="w-4 h-4 text-muted-foreground" />;
    }
  };

  const jobStatusBadge: Record<string, string> = {
    completed: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800',
    running: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-400 dark:border-blue-800',
    failed: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800',
    queued: 'bg-secondary text-muted-foreground border-border dark:bg-muted dark:text-muted-foreground dark:border-border',
  };

  const jobTypeColor: Record<string, string> = {
    extraction: 'bg-purple-100 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400',
    validation: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400',
    sync: 'bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400',
    report: 'bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400',
    backup: 'bg-secondary text-muted-foreground dark:bg-muted dark:text-muted-foreground',
  };

  const healthyCount = metrics.filter(m => m.status === 'healthy').length;
  const warningCount = metrics.filter(m => m.status === 'warning').length;

  const renderTileContent = (tile: TileConfig) => {
    switch (tile.type) {
      case 'metric':
        return (
          <div className={`grid gap-3 ${tile.size === 'small' ? 'grid-cols-1' : tile.size === 'medium' ? 'grid-cols-2' : 'grid-cols-3'}`}>
            {metrics.map((m, i) => (
              <motion.div key={i} initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.05 }}
                className="p-3 rounded-lg border border-[#F1F5F9] dark:border-[#1F2937] hover:border-[#E2E8F0] dark:hover:border-[#334155] transition-colors">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <div className={`p-1.5 rounded-lg ${statusColor(m.status)}`}>{metricIcon(m.name)}</div>
                    <span className="text-[#0F172A] dark:text-white" style={{ fontSize: '0.75rem', fontWeight: 500 }}>{m.name}</span>
                  </div>
                  <span className={`px-1.5 py-0.5 rounded-full capitalize ${statusColor(m.status)}`} style={{ fontSize: '0.5625rem', fontWeight: 500 }}>{m.status}</span>
                </div>
                <div className="flex items-end gap-1 mb-1.5">
                  <span className="text-[#0F172A] dark:text-white" style={{ fontSize: '1.25rem', fontWeight: 600 }}>{m.value}</span>
                  <span className="text-[#94A3B8] mb-0.5" style={{ fontSize: '0.6875rem' }}>/ {m.max} {m.unit}</span>
                </div>
                <div className="w-full bg-[#F1F5F9] dark:bg-[#334155] rounded-full h-1.5">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${(m.value / m.max) * 100}%` }}
                    transition={{ duration: 0.8, delay: i * 0.1 }}
                    className={`h-1.5 rounded-full ${progressColor(m.status)}`}
                  />
                </div>
              </motion.div>
            ))}
          </div>
        );
      case 'alerts':
        return (
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {alerts.filter(a => !a.resolved).length === 0 ? (
              <div className="py-6 text-center text-[#94A3B8]" style={{ fontSize: '0.8125rem' }}>No active alerts</div>
            ) : alerts.filter(a => !a.resolved).map(a => (
              <div key={a.id} className={`p-3 rounded-lg border-l-3 ${alertBg(a.type)} flex items-start gap-2`}>
                {alertIcon(a.type)}
                <div className="flex-1 min-w-0">
                  <p className="text-[#0F172A] dark:text-white" style={{ fontSize: '0.75rem', fontWeight: 500 }}>{a.title}</p>
                  <p className="text-[#64748B] dark:text-[#94A3B8] truncate" style={{ fontSize: '0.6875rem' }}>{a.message}</p>
                </div>
              </div>
            ))}
          </div>
        );
      case 'jobs':
        return (
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {jobLogs.filter(j => j.status === 'running' || j.status === 'queued').length === 0 ? (
              <div className="py-6 text-center text-[#94A3B8]" style={{ fontSize: '0.8125rem' }}>No active jobs</div>
            ) : jobLogs.filter(j => j.status === 'running' || j.status === 'queued').map(j => (
              <div key={j.id} className="p-3 rounded-lg border border-[#F1F5F9] dark:border-[#1F2937] flex items-center gap-3">
                {jobStatusIcon(j.status)}
                <div className="flex-1 min-w-0">
                  <p className="text-[#0F172A] dark:text-white truncate" style={{ fontSize: '0.75rem', fontWeight: 500 }}>{j.name}</p>
                  <p className="text-[#94A3B8]" style={{ fontSize: '0.6875rem' }}>{j.triggeredBy}</p>
                </div>
                <span className={`px-2 py-0.5 rounded-full border capitalize ${jobStatusBadge[j.status]}`} style={{ fontSize: '0.5625rem', fontWeight: 500 }}>{j.status}</span>
              </div>
            ))}
          </div>
        );
      case 'chart':
        return (
          <div className="flex items-center justify-center py-4">
            <div className="flex items-center gap-6">
              <div className="text-center">
                <div className="relative w-20 h-20">
                  <svg className="w-20 h-20 -rotate-90" viewBox="0 0 36 36">
                    <circle cx="18" cy="18" r="15.9" fill="none" stroke="#F1F5F9" strokeWidth="3" className="dark:stroke-[#334155]" />
                    <motion.circle
                      cx="18" cy="18" r="15.9" fill="none" stroke="#16A34A" strokeWidth="3"
                      strokeDasharray={`${(healthyCount / metrics.length) * 100} 100`}
                      initial={{ strokeDasharray: '0 100' }}
                      animate={{ strokeDasharray: `${(healthyCount / metrics.length) * 100} 100` }}
                      transition={{ duration: 1, delay: 0.3 }}
                    />
                  </svg>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="text-[#0F172A] dark:text-white" style={{ fontSize: '1rem', fontWeight: 700 }}>{healthyCount}/{metrics.length}</span>
                  </div>
                </div>
                <span className="text-[#64748B] dark:text-[#94A3B8]" style={{ fontSize: '0.6875rem' }}>Healthy</span>
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-2"><div className="w-3 h-3 rounded-full bg-emerald-500" /><span className="text-[#64748B] dark:text-[#94A3B8]" style={{ fontSize: '0.6875rem' }}>Healthy ({healthyCount})</span></div>
                <div className="flex items-center gap-2"><div className="w-3 h-3 rounded-full bg-amber-500" /><span className="text-[#64748B] dark:text-[#94A3B8]" style={{ fontSize: '0.6875rem' }}>Warning ({warningCount})</span></div>
                <div className="flex items-center gap-2"><div className="w-3 h-3 rounded-full bg-red-500" /><span className="text-[#64748B] dark:text-[#94A3B8]" style={{ fontSize: '0.6875rem' }}>Critical (0)</span></div>
              </div>
            </div>
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <Breadcrumbs items={[{ label: 'System' }]} />
        <button className="inline-flex items-center gap-2 px-4 py-2 bg-card text-foreground border border-border rounded-lg hover:bg-secondary transition-colors" style={{ fontSize: '0.875rem' }}>
          <RefreshCw className="w-4 h-4" /> Refresh
        </button>
      </div>

      <TabNav
        tabs={[
          { key: 'dashboard', label: 'Dashboard' },
          { key: 'alerts', label: 'Alerts', count: activeAlertCount },
          { key: 'jobs', label: 'Job Logs', count: jobLogs.length },
        ]}
        activeTab={activeTab}
        onChange={setActiveTab}
      />

      {activeTab === 'dashboard' && (
        <>
          <div className="mb-3 flex items-center gap-2">
            <GripVertical className="w-4 h-4 text-[#94A3B8]" />
            <span className="text-[#94A3B8]" style={{ fontSize: '0.6875rem' }}>Drag tiles to rearrange · Click resize icon to change tile size</span>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {tiles.map(tile => (
              <div
                key={tile.id}
                className={`${sizeClasses[tile.size]} ${dragOverTile === tile.id ? 'ring-2 ring-[#4F46E5] ring-offset-2 dark:ring-offset-[#0B1220]' : ''} ${draggedTile === tile.id ? 'opacity-50' : ''}`}
                draggable
                onDragStart={() => handleDragStart(tile.id)}
                onDragOver={(e) => handleDragOver(e, tile.id)}
                onDragEnd={handleDragEnd}
                onDrop={() => handleDrop(tile.id)}
              >
                <Card className="p-4 h-full transition-all hover:shadow-md">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <GripVertical className="w-4 h-4 text-[#94A3B8] cursor-grab active:cursor-grabbing" />
                      <h3 className="text-[#0F172A] dark:text-white" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>{tile.title}</h3>
                    </div>
                    <button
                      onClick={() => toggleTileSize(tile.id)}
                      className="p-1 rounded hover:bg-[#F1F5F9] dark:hover:bg-[#374151] text-[#94A3B8] transition-colors"
                      title="Resize"
                    >
                      {tile.size === 'large' ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  {renderTileContent(tile)}
                </Card>
              </div>
            ))}
          </div>
        </>
      )}

      {activeTab === 'alerts' && (
        <div>
          <div className="flex items-center gap-2 mb-4">
            {(['all', 'active', 'resolved'] as const).map(f => (
              <button
                key={f}
                onClick={() => setAlertFilter(f)}
                className={`px-3 py-1.5 rounded-lg capitalize transition-all ${
                  alertFilter === f ? 'bg-primary text-primary-foreground shadow-sm' : 'bg-card text-muted-foreground border border-border hover:bg-secondary'
                }`}
                style={{ fontSize: '0.8125rem' }}
              >
                {f}
              </button>
            ))}
          </div>
          <div className="space-y-2">
            <AnimatePresence>
              {filteredAlerts.map(a => (
                <motion.div key={a.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                  <Card className={`p-4 border-l-4 ${alertBg(a.type)} ${a.resolved ? 'opacity-60' : ''}`}>
                    <div className="flex items-start gap-3">
                      {alertIcon(a.type)}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[#0F172A] dark:text-white" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{a.title}</span>
                          {a.resolved && <span className="px-1.5 py-0.5 rounded bg-secondary text-muted-foreground" style={{ fontSize: '0.625rem' }}>Resolved</span>}
                        </div>
                        <p className="text-[#64748B] dark:text-[#94A3B8] mt-0.5" style={{ fontSize: '0.8125rem' }}>{a.message}</p>
                        <div className="flex items-center gap-3 mt-2">
                          <span className="text-[#94A3B8]" style={{ fontSize: '0.6875rem' }}>{a.source}</span>
                          <span className="text-[#94A3B8]" style={{ fontSize: '0.6875rem' }}>{formatDate(a.timestamp)}</span>
                        </div>
                      </div>
                      {!a.resolved && (
                        <button className="px-2 py-1 text-[#4F46E5] hover:bg-[#EEF2FF] dark:hover:bg-[#312E81]/30 rounded transition-colors" style={{ fontSize: '0.75rem' }}>Resolve</button>
                      )}
                    </div>
                  </Card>
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        </div>
      )}

      {activeTab === 'jobs' && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-border bg-muted/30">{['Job', 'Type', 'Status', 'Started', 'Duration', 'Triggered By'].map(h => (
                  <th key={h} className="text-left px-4 py-3" style={{ fontSize: '0.75rem', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#64748B' }}>{h}</th>
                ))}
                </tr>
              </thead>
              <tbody>
                {jobLogs.map((j, i) => (
                  <motion.tr key={j.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: i * 0.03 }}
                    className="border-b border-[#F1F5F9] dark:border-[#1F2937] last:border-0 hover:bg-[#F8FAFC] dark:hover:bg-[#1F2937]/60 transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        {jobStatusIcon(j.status)}
                        <span className="text-[#0F172A] dark:text-white" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{j.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded capitalize ${jobTypeColor[j.type]}`} style={{ fontSize: '0.6875rem', fontWeight: 500 }}>{j.type}</span></td>
                    <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-full border capitalize ${jobStatusBadge[j.status]}`} style={{ fontSize: '0.6875rem', fontWeight: 500 }}>{j.status}</span></td>
                    <td className="px-4 py-3 text-[#64748B] dark:text-[#94A3B8]" style={{ fontSize: '0.8125rem' }}>{formatDate(j.startTime)}</td>
                    <td className="px-4 py-3 text-[#64748B] dark:text-[#94A3B8]" style={{ fontSize: '0.8125rem' }}>{j.duration || '—'}</td>
                    <td className="px-4 py-3 text-[#64748B] dark:text-[#94A3B8]" style={{ fontSize: '0.8125rem' }}>{j.triggeredBy}</td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}