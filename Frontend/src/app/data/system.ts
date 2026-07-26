export interface SystemMetric {
  name: string;
  value: number;
  max: number;
  unit: string;
  status: 'healthy' | 'warning' | 'critical';
}

export const systemMetrics: SystemMetric[] = [
  { name: 'API Response Time', value: 145, max: 500, unit: 'ms', status: 'healthy' },
  { name: 'AI Pipeline Queue', value: 3, max: 50, unit: 'jobs', status: 'healthy' },
  { name: 'Database Connections', value: 42, max: 100, unit: 'active', status: 'healthy' },
  { name: 'Storage Usage', value: 72, max: 100, unit: '%', status: 'warning' },
  { name: 'CPU Utilization', value: 38, max: 100, unit: '%', status: 'healthy' },
  { name: 'Memory Usage', value: 65, max: 100, unit: '%', status: 'healthy' },
];

export interface Alert {
  id: string;
  type: 'error' | 'warning' | 'info' | 'success';
  title: string;
  message: string;
  source: string;
  timestamp: string;
  resolved: boolean;
}

export const alerts: Alert[] = [
  { id: 'AL001', type: 'error', title: 'AI Extraction Failed', message: 'Contract C007 (Symrise) extraction failed after 3 retries. LLM token limit exceeded.', source: 'AI Pipeline', timestamp: '2026-03-12T15:30:00', resolved: false },
  { id: 'AL002', type: 'warning', title: 'Storage Threshold Reached', message: 'Blob storage at 72% capacity. Consider archiving expired contracts.', source: 'Infrastructure', timestamp: '2026-03-12T12:00:00', resolved: false },
  { id: 'AL003', type: 'info', title: 'Scheduled Maintenance', message: 'Planned downtime on March 15, 2026, 2:00-4:00 AM EST for database migration.', source: 'System', timestamp: '2026-03-12T09:00:00', resolved: false },
  { id: 'AL004', type: 'warning', title: 'High Variance Detected', message: 'Cost model CM004 (Kerry Strawberry) shows 12.5% variance from contract terms.', source: 'Validation Engine', timestamp: '2026-03-11T16:45:00', resolved: true },
  { id: 'AL005', type: 'success', title: 'Batch Validation Complete', message: '5 cost models successfully validated. 4 passed, 1 failed.', source: 'Validation Engine', timestamp: '2026-03-11T14:00:00', resolved: true },
  { id: 'AL006', type: 'error', title: 'SSO Connection Timeout', message: 'Azure AD connection timed out for 12 seconds. Service restored automatically.', source: 'Authentication', timestamp: '2026-03-11T08:15:00', resolved: true },
  { id: 'AL007', type: 'info', title: 'New Vendor Onboarded', message: 'Olam International (V008) has been added to the vendor registry.', source: 'Vendor Management', timestamp: '2026-03-10T09:30:00', resolved: true },
];

export interface JobLog {
  id: string;
  type: 'extraction' | 'validation' | 'sync' | 'report' | 'backup';
  name: string;
  status: 'completed' | 'running' | 'failed' | 'queued';
  startTime: string;
  endTime: string | null;
  duration: string | null;
  triggeredBy: string;
}

export const jobLogs: JobLog[] = [
  { id: 'JOB001', type: 'extraction', name: 'Contract C007 AI Extraction', status: 'failed', startTime: '2026-03-12T15:00:00', endTime: '2026-03-12T15:30:00', duration: '30m', triggeredBy: 'System' },
  { id: 'JOB002', type: 'validation', name: 'CM007 Batch Validation', status: 'running', startTime: '2026-03-12T14:00:00', endTime: null, duration: null, triggeredBy: 'Mike Wilson' },
  { id: 'JOB003', type: 'sync', name: 'Market Price Data Sync', status: 'completed', startTime: '2026-03-12T06:00:00', endTime: '2026-03-12T06:15:00', duration: '15m', triggeredBy: 'Scheduler' },
  { id: 'JOB004', type: 'report', name: 'Monthly Analytics Report', status: 'completed', startTime: '2026-03-12T05:00:00', endTime: '2026-03-12T05:45:00', duration: '45m', triggeredBy: 'Scheduler' },
  { id: 'JOB005', type: 'backup', name: 'Database Backup', status: 'completed', startTime: '2026-03-12T02:00:00', endTime: '2026-03-12T02:30:00', duration: '30m', triggeredBy: 'Scheduler' },
  { id: 'JOB006', type: 'extraction', name: 'Contract C008 AI Extraction', status: 'completed', startTime: '2026-03-11T10:00:00', endTime: '2026-03-11T10:22:00', duration: '22m', triggeredBy: 'Emily Davis' },
  { id: 'JOB007', type: 'validation', name: 'CM008 Batch Validation', status: 'completed', startTime: '2026-03-11T11:00:00', endTime: '2026-03-11T11:35:00', duration: '35m', triggeredBy: 'John Smith' },
  { id: 'JOB008', type: 'sync', name: 'Vendor Data Sync', status: 'queued', startTime: '2026-03-12T18:00:00', endTime: null, duration: null, triggeredBy: 'Scheduler' },
];
