import { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router';
import { ShieldCheck, Eye, FileText } from 'lucide-react';
import {
  FilterBar,
  DataTable,
  StatusBadge,
  Select,
  Breadcrumbs,
  formatDate,
  ExportCSVButton,
  RowActions,
} from '../components/ui-shared';
import { ValidationReportModal } from '../components/ValidationReportModal';
import { fetchValidationReports } from '../api/apiClient';
import { toast } from 'sonner';

/** Row from GET /validations — report fields plus joined cost model fields (snake_case). */
export type ValidationReportApiRow = {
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
  reviewed_by?: string | null;
  period?: string | null;
  product_name?: string | null;
  cost_model_status?: string | null;
};

export function ValidationListPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [reports, setReports] = useState<ValidationReportApiRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);

  const handleGenerateReport = (reportId: string) => {
    setSelectedReportId(reportId);
    setReportModalOpen(true);
  };

  const refresh = useCallback(() => {
    setLoading(true);
    fetchValidationReports({ page: 1, pageSize: 100 })
      .then(setReports)
      .catch((e) => {
        toast.error(e instanceof Error ? e.message : 'Failed to load validation reports');
        setReports([]);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const statusParam = params.get('status');
    if (statusParam) {
      setStatusFilter(statusParam);
    }
  }, [location.search]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const filtered = reports.filter((r) => {
    const name = (r.cost_model_name || '').toLowerCase();
    const vendor = (r.vendor_name || '').toLowerCase();
    const product = (r.product_name || '').toLowerCase();
    const q = search.toLowerCase();
    const s = !q || name.includes(q) || vendor.includes(q) || product.includes(q);
    const st = !statusFilter || r.status === statusFilter;
    return s && st;
  });

  const columns = [
    {
      key: 'cost_model_name',
      label: 'Cost Model',
      sortable: true,
      render: (r: ValidationReportApiRow) => {
        const meta = [r.period, r.product_name].filter(Boolean).join(' · ');
        return (
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-900/20 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            </div>
            <div>
              <div className="text-foreground" style={{ fontWeight: 500 }}>
                {r.cost_model_name || '—'}
              </div>
              <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>
                {r.vendor_name || '—'}
              </div>
              {meta ? (
                <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>
                  {meta}
                </div>
              ) : null}
            </div>
          </div>
        );
      },
    },
    {
      key: 'cost_model_status',
      label: 'Model status',
      sortable: true,
      render: (r: ValidationReportApiRow) =>
        r.cost_model_status ? (
          <StatusBadge status={r.cost_model_status} />
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: 'status',
      label: 'Validation',
      sortable: true,
      render: (r: ValidationReportApiRow) => <StatusBadge status={r.status} />,
    },
    {
      key: 'overall_score',
      label: 'Score',
      sortable: true,
      render: (r: ValidationReportApiRow) =>
        r.overall_score != null ? (
          <span
            className={`${r.overall_score >= 80 ? 'text-emerald-600' : r.overall_score >= 60 ? 'text-amber-600' : 'text-red-600'}`}
            style={{ fontWeight: 600 }}
          >
            {r.overall_score}%
          </span>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      key: 'discrepancies',
      label: 'Discrepancies',
      sortable: true,
      render: (r: ValidationReportApiRow) => (
        <span
          className={
            r.discrepancies > 3
              ? 'text-red-600'
              : r.discrepancies > 0
                ? 'text-amber-600'
                : 'text-emerald-600'
          }
          style={{ fontWeight: 500 }}
        >
          {r.discrepancies}
        </span>
      ),
    },
    {
      key: 'passed_checks',
      label: 'Checks',
      sortable: true,
      render: (r: ValidationReportApiRow) => (
        <span className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
          {r.passed_checks}/{r.total_checks}
        </span>
      ),
    },
    {
      key: 'created_at',
      label: 'Created',
      sortable: true,
      render: (r: ValidationReportApiRow) => (
        <span className="text-muted-foreground">{formatDate(r.created_at)}</span>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      width: '60px',
      render: (r: ValidationReportApiRow) => (
        <RowActions
          actions={[
            {
              label: 'View details',
              icon: <Eye className="w-4 h-4" />,
              onClick: () => navigate(`/validation/${r.id}`),
            },
            {
              label: 'Generate Report',
              icon: <FileText className="w-4 h-4" />,
              onClick: () => handleGenerateReport(r.id),
            },
          ]}
        />
      ),
    },
  ];

  if (loading && reports.length === 0) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground">
        Loading validation reports...
      </div>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <Breadcrumbs items={[{ label: 'Validation' }]} />
        <ExportCSVButton
          data={filtered}
          columns={[
            { key: 'id', label: 'ID' },
            { key: 'cost_model_name', label: 'Cost Model' },
            { key: 'vendor_name', label: 'Vendor' },
            { key: 'period', label: 'Period' },
            { key: 'product_name', label: 'Product' },
            { key: 'cost_model_status', label: 'Model Status' },
            { key: 'status', label: 'Validation Status' },
            { key: 'overall_score', label: 'Score' },
            { key: 'discrepancies', label: 'Discrepancies' },
            { key: 'passed_checks', label: 'Passed Checks' },
            { key: 'total_checks', label: 'Total Checks' },
            { key: 'created_at', label: 'Created' },
          ]}
          filename="validation-reports"
        />
      </div>
      <FilterBar
        searchValue={search}
        onSearchChange={setSearch}
        placeholder="Search by cost model, vendor, or product..."
        totalCount={reports.length}
        filteredCount={filtered.length}
        entityName="reports"
        filters={
          <Select
            options={[
              { value: 'Passed', label: 'Passed' },
              { value: 'Failed', label: 'Failed' },
              { value: 'Pending', label: 'Pending' },
              { value: 'In Progress', label: 'In Progress' },
            ]}
            value={statusFilter}
            onChange={(v) => {
              setStatusFilter(v);
              if (location.search) {
                navigate('/validation', { replace: true });
              }
            }}
            placeholder="All Statuses"
          />
        }
      />
      <DataTable
        columns={columns}
        data={filtered}
        onRowClick={(r) => navigate(`/validation/${r.id}`)}
        pageSize={10}
        emptyMessage="No validation reports yet. Run validation from a cost model."
      />
      <ValidationReportModal 
        open={reportModalOpen} 
        onClose={() => setReportModalOpen(false)} 
        reportId={selectedReportId} 
      />
    </div>
  );
}
