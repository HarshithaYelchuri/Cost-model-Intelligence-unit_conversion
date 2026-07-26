export interface KPIData {
  label: string;
  value: string;
  change: number;
  changeLabel: string;
  icon: string;
  path: string;
  sparkline: number[];
}

export const kpiData: KPIData[] = [
  { label: 'Cost Models Pending', value: '12', change: -8.3, changeLabel: 'vs last month', icon: 'clock', path: '/cost-models', sparkline: [18, 16, 20, 15, 14, 12] },
  { label: 'Approved This Month', value: '34', change: 15.2, changeLabel: 'vs last month', icon: 'check-circle', path: '/validation', sparkline: [22, 25, 28, 29, 31, 34] },
  { label: 'Flagged Issues', value: '7', change: -22.2, changeLabel: 'vs last month', icon: 'alert-triangle', path: '/validation', sparkline: [12, 10, 9, 11, 8, 7] },
  { label: 'Avg Validation Time', value: '2.4d', change: -12.5, changeLabel: 'vs last month', icon: 'timer', path: '/validation', sparkline: [3.8, 3.5, 3.2, 2.9, 2.7, 2.4] },
];

export interface PendingAction {
  id: string;
  type: 'contract' | 'cost_model';
  /** Display name for contracts (from contract title). */
  contractName?: string;
  /** Display name for cost models (from cost_models.name). */
  costModelName?: string;
  period?: string;
  reason: string;
}

export const pendingActions: PendingAction[] = [
  {
    id: '00000000-0000-0000-0000-000000000001',
    type: 'contract',
    contractName: 'ABC Foods Contract',
    reason: 'Please verify the contract terms',
  },
  {
    id: '00000000-0000-0000-0000-000000000002',
    type: 'cost_model',
    costModelName: 'Barry',
    period: 'Apr-2026',
    reason: 'Please confirm this cost model for the period',
  },
];

export interface ActivityItem {
  id: string;
  text: string;
  time: string;
  user: string;
}

export const recentActivity: ActivityItem[] = [
  {
    id: 'A001',
    text: 'System extracted 13 terms and 9 ingredients',
    time: '9h ago',
    user: 'System',
  },
  {
    id: 'A002',
    text: 'System completed contract review',
    time: '1d ago',
    user: 'System',
  },
];

export const validationStatusData = [
  { name: 'Passed', value: 34, color: '#86EFAC' },
  { name: 'Failed', value: 7, color: '#FCA5A5' },
  { name: 'Pending', value: 12, color: '#FCD34D' },
  { name: 'In Progress', value: 5, color: '#93C5FD' },
];

export const monthlyTrendData = [
  { month: 'Oct', approved: 28, rejected: 5, pending: 8 },
  { month: 'Nov', approved: 32, rejected: 3, pending: 6 },
  { month: 'Dec', approved: 25, rejected: 7, pending: 10 },
  { month: 'Jan', approved: 30, rejected: 4, pending: 9 },
  { month: 'Feb', approved: 35, rejected: 6, pending: 7 },
  { month: 'Mar', approved: 34, rejected: 2, pending: 12 },
];

// NEW: Quick shortcuts for dashboard
export interface QuickShortcut {
  id: string;
  label: string;
  description: string;
  icon: string;
  path: string;
  color: string;
}

export const quickShortcuts: QuickShortcut[] = [
  { id: 'qs1', label: 'Upload Model', description: 'Import new cost model', icon: 'upload', path: '/cost-models/upload', color: '#A5B4FC' },
  { id: 'qs2', label: 'Add Vendor', description: 'Register a new vendor', icon: 'building', path: '/vendors/new', color: '#5EEAD4' },
  { id: 'qs3', label: 'Add Product', description: 'Create a new product', icon: 'package', path: '/products/new', color: '#C4B5FD' },
  { id: 'qs4', label: 'Validation', description: 'Cost model validations', icon: 'shield', path: '/validation', color: '#FCD34D' },

];

// NEW: Cost savings tracker
export interface SavingsData {
  label: string;
  current: number;
  target: number;
  color: string;
}

export const costSavingsData: SavingsData[] = [
  { label: 'Q1 Negotiation Savings', current: 340000, target: 500000, color: '#A5B4FC' },
  { label: 'Waste Reduction', current: 128000, target: 200000, color: '#5EEAD4' },
  { label: 'Supplier Consolidation', current: 89000, target: 150000, color: '#C4B5FD' },
];

export interface TopVendorSpend {
  vendorId: string;
  vendor: string;
  spend: number;
  share: number;
  products: number;
}

// Vendor Risk Bubble Chart
export type RiskLevel = 'Critical' | 'High' | 'Medium' | 'Low';

export interface VendorRiskBubble {
  vendor: string;
  costVariance: number;       // X-axis: % cost deviation from benchmark
  validationScore: number;    // Y-axis: validation pass rate (0–100)
  spend: number;              // Bubble size (annual spend $)
  findings: number;           // Number of flagged findings
  risk: RiskLevel;
}

export const vendorRiskBubbles: VendorRiskBubble[] = [
  { vendor: 'Cargill Inc.', costVariance: 105, validationScore: 62, spend: 4250000, findings: 89, risk: 'Critical' },
  { vendor: 'Givaudan SA', costVariance: 92, validationScore: 55, spend: 3180000, findings: 67, risk: 'High' },
  { vendor: 'ADM', costVariance: 78, validationScore: 45, spend: 2740000, findings: 52, risk: 'High' },
  { vendor: 'Ingredion Inc.', costVariance: 65, validationScore: 42, spend: 1920000, findings: 38, risk: 'Medium' },
  { vendor: 'Kerry Group', costVariance: 58, validationScore: 35, spend: 1560000, findings: 28, risk: 'Medium' },
  { vendor: 'Symrise AG', costVariance: 52, validationScore: 28, spend: 1340000, findings: 22, risk: 'Medium' },
  { vendor: 'DSM', costVariance: 45, validationScore: 48, spend: 980000, findings: 18, risk: 'Low' },
  { vendor: 'BASF', costVariance: 38, validationScore: 22, spend: 870000, findings: 12, risk: 'Low' },
  { vendor: 'Olam Intl.', costVariance: 42, validationScore: 50, spend: 1100000, findings: 30, risk: 'Medium' },
  { vendor: 'Tate & Lyle', costVariance: 88, validationScore: 40, spend: 2100000, findings: 45, risk: 'High' },
];

export const riskColorMap: Record<RiskLevel, string> = {
  Critical: '#FCA5A5',
  High: '#FDBA74',
  Medium: '#FCD34D',
  Low: '#86EFAC',
};

export const vendorRiskSummary = {
  criticalHigh: { count: 4, findings: 253 },
  medium: { count: 4, findings: 118 },
  low: { count: 2, findings: 30 },
  totalFindings: 401,
};

export const topVendorSpend: TopVendorSpend[] = [
  { vendorId: '1', vendor: 'Cargill Inc.', spend: 4250000, share: 28, products: 12 },
  { vendorId: '2', vendor: 'Givaudan SA', spend: 3180000, share: 21, products: 9 },
];

/** Month labels for dashboard interactive charts (matches `cost_models.period` month prefix, e.g. Jan-2025). */
export const DASHBOARD_MONTH_OPTIONS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

export type DashboardMonthOption = (typeof DASHBOARD_MONTH_OPTIONS)[number];

/** First three letters, lowercased — aligns with API `normalize_month_prefix` (Jan / January / jan → jan). */
export function normalizeDashboardMonthToken(input: string): string {
  const s = String(input ?? '').trim();
  if (!s) return '';
  return s.slice(0, 3).toLowerCase();
}