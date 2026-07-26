import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router';
import {
  Plus,
  FileText,
  Eye,
  Edit,
  RefreshCw,
  Trash2,
  Loader2,
} from 'lucide-react';
import {
  FilterBar,
  DataTable,
  StatusBadge,
  ConfidenceBadge,
  Button,
  Select,
  Breadcrumbs,
  formatDate,
  ViewToggle,
  Card,
  ExportCSVButton,
  RowActions,
  ConfirmDialog,
} from '../components/ui-shared';
import {
  fetchContracts,
  deleteContract,
  reprocessContract,
  type ContractResponse,
} from '../api/apiClient';                          // ← real API, unchanged
import { motion } from 'motion/react';
import { toast } from 'sonner';
import {
  agentPipelinePhaseToShortLabel,
  contractAgentHoverVisible,
  contractAgentPipelineFinishedSuccess,
} from '../utils/contractAgentPipeline';
import { ContractAgentPipelineHoverCard } from '../components/contract/ContractAgentPipelineHoverCard';

/** Contract list status filter (matches API `contracts.status`; case-insensitive). */
const CONTRACT_STATUS_FILTER_OPTIONS = [
  { value: 'Active', label: 'Active' },
  { value: 'Pending Review', label: 'Pending Review' },
  { value: 'On Hold', label: 'On Hold' },
] as const;

function contractMatchesStatusFilter(status: string | undefined, filter: string): boolean {
  if (!filter) return true;
  const t = (status ?? '').trim().toLowerCase();
  switch (filter) {
    case 'Active':
      return t === 'active';
    case 'Pending Review':
      return t === 'pending review';
    case 'On Hold':
      return t === 'on hold';
    default:
      return (status ?? '') === filter;
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function ContractListPage() {
  const navigate = useNavigate();

  // ── Existing state (backend-connected) ──────────────────────────────────
  const [contracts, setContracts] = useState<ContractResponse[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [archiveScope, setArchiveScope] = useState<'unarchived' | 'archived'>('unarchived');
  const [viewMode, setViewMode] = useState<'list' | 'card'>('list');
  const [confirmDelete, setConfirmDelete] = useState<ContractResponse | null>(null);
  const [confirmReprocess, setConfirmReprocess] = useState<ContractResponse | null>(null);

  // ── Data fetching (unchanged) ────────────────────────────────────────────
  const refreshList = useCallback(() => {
    fetchContracts({ archived: archiveScope === 'archived' }).then(setContracts);
  }, [archiveScope]);

  useEffect(() => {
    refreshList();
  }, [refreshList]);

  // ── Filtering (uses snake_case API fields) ───────────────────────────────
  const filtered = contracts.filter((c) => {
    const s =
      c.title.toLowerCase().includes(search.toLowerCase()) ||
      (c.vendor_name || '').toLowerCase().includes(search.toLowerCase());
    const st = contractMatchesStatusFilter(c.status, statusFilter);
    const tp = !typeFilter || c.type === typeFilter;
    return s && st && tp;
  });

  const isArchived = (c: ContractResponse) => c.is_archived === true;

  // ── Delete / reprocess handlers (unchanged, call real API) ───────────────
  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    try {
      const res = await deleteContract(confirmDelete.id);
      toast.success(res.message || 'Contract archived');
      setConfirmDelete(null);
      refreshList();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Failed to archive contract');
    }
  };

  const handleConfirmReprocess = async () => {
    if (!confirmReprocess) return;
    try {
      const res = await reprocessContract(confirmReprocess.id);
      toast.success(res.message || 'Contract reprocessed');
      setConfirmReprocess(null);
      refreshList();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Reprocess failed');
    }
  };

  // ── Table columns (uses snake_case API fields from Cursor) ───────────────
  const columns = [
    {
      key: 'title',
      label: 'Contract',
      sortable: true,
      render: (c: ContractResponse) => (
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-muted border border-border flex items-center justify-center shrink-0">
            <FileText className="w-4 h-4 text-primary" />
          </div>
          <div>
            <div className="text-foreground" style={{ fontWeight: 500 }}>{c.title}</div>
            <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>{c.vendor_name}</div>
          </div>
        </div>
      ),
    },
    { key: 'type', label: 'Type', sortable: true },
    {
      key: 'status',
      label: 'Status',
      render: (c: ContractResponse) =>
        c.status === 'AI Processing' ? (
          <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>
            —
          </span>
        ) : (
          <StatusBadge status={c.status} />
        ),
    },
    {
      key: 'agent_status',
      label: 'Agent Status',
      render: (c: ContractResponse) => {
        const phase =
          typeof c.contract_metadata?.agent_pipeline_phase === 'string'
            ? c.contract_metadata.agent_pipeline_phase
            : undefined;
        if (c.status === 'AI Processing') {
          return (
            <ContractAgentPipelineHoverCard contract={c} align="start">
              <div className="flex flex-col gap-0.5" style={{ minWidth: '10rem' }}>
                <div className="inline-flex items-center gap-1.5">
                  <Loader2
                    className="h-3.5 w-3.5 shrink-0 animate-spin text-primary"
                    aria-hidden
                  />
                  <StatusBadge status={c.status} />
                </div>
                <span className="text-muted-foreground" style={{ fontSize: '0.625rem' }}>
                  Stage: {agentPipelinePhaseToShortLabel(phase)}
                </span>
              </div>
            </ContractAgentPipelineHoverCard>
          );
        }
        if (contractAgentPipelineFinishedSuccess(c)) {
          return <StatusBadge status="Done" />;
        }
        if (!contractAgentHoverVisible(c)) {
          return (
            <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>
              —
            </span>
          );
        }
        return (
          <ContractAgentPipelineHoverCard contract={c} align="start">
            <div className="flex flex-col gap-0.5" style={{ minWidth: '7rem' }}>
              <span className="text-muted-foreground" style={{ fontSize: '0.625rem' }}>
                Stage: {agentPipelinePhaseToShortLabel(phase)}
              </span>
            </div>
          </ContractAgentPipelineHoverCard>
        );
      },
    },
    {
      key: 'end_date',
      label: 'Expires',
      sortable: true,
      render: (c: ContractResponse) => (
        <span className="text-muted-foreground">{formatDate(c.end_date)}</span>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      width: '60px',
      render: (c: ContractResponse) => {
        const arch = isArchived(c);
        return (
          <RowActions
            actions={[
              {
                label: 'View details',
                icon: <Eye className="w-4 h-4" />,
                onClick: () => navigate(`/contracts/${c.id}`),
              },
              // {
              //   label: 'Reprocess',
              //   icon: <RefreshCw className="w-4 h-4" />,
              //   onClick: () => setConfirmReprocess(c),
              //   disabled: arch,
              //   disabledTitle: 'Archived contracts cannot be reprocessed',
              // },
              {
                label: 'Delete',
                icon: <Trash2 className="w-4 h-4" />,
                onClick: () => setConfirmDelete(c),
                variant: 'danger',
                disabled: arch,
                disabledTitle: 'This contract is already archived',
              },
            ]}
          />
        );
      },
    },
  ];

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div>
      {/* ── Header ── */}
      <div className="flex items-center justify-between mb-3">
        <Breadcrumbs items={[{ label: 'Contracts' }]} />
        <div className="flex items-center gap-2">
          <ExportCSVButton
            data={filtered}
            columns={[
              { key: 'title', label: 'Contract' },
              { key: 'vendor_name', label: 'Vendor' },
              { key: 'type', label: 'Type' },
              { key: 'status', label: 'Status' },
              { key: 'end_date', label: 'End Date' },
            ]}
            filename="contracts"
          />
          <Button onClick={() => navigate('/contracts/upload')}>
            <Plus className="w-4 h-4" /> Upload Contract
          </Button>
        </div>
      </div>

      {/* ── Filter Bar ── */}
      <FilterBar
        searchValue={search}
        onSearchChange={setSearch}
        placeholder="Search contracts by name, vendor, or type..."
        totalCount={contracts.length}
        filteredCount={filtered.length}
        entityName="contracts"
        filters={
          <div className="flex items-center gap-2">
            <Select
              options={[...CONTRACT_STATUS_FILTER_OPTIONS]}
              value={statusFilter}
              onChange={setStatusFilter}
              placeholder="All Statuses"
            />
            <Select
              options={[
                { value: 'Master Agreement', label: 'Master Agreement' },
                { value: 'Purchase Order', label: 'Purchase Order' },
                { value: 'Amendment', label: 'Amendment' },
                { value: 'Renewal', label: 'Renewal' },
              ]}
              value={typeFilter}
              onChange={setTypeFilter}
              placeholder="All Types"
            />
            <Select
              hidePlaceholderOption
              options={[
                { value: 'unarchived', label: 'Unarchived' },
                { value: 'archived', label: 'Archived' },
              ]}
              value={archiveScope}
              onChange={(v) => setArchiveScope(v as 'unarchived' | 'archived')}
              placeholder="Unarchived"
            />
          </div>
        }
        rightContent={<ViewToggle mode={viewMode} onChange={setViewMode} />}
      />

      {/* ── List / Card View ── */}
      {viewMode === 'list' ? (
        <DataTable
          columns={columns}
          data={filtered}
          onRowClick={(c) => navigate(`/contracts/${c.id}`)}
          pageSize={10}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((c, i) => (
            <motion.div
              key={c.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.04 }}
            >
              <Card
                className="p-5 hover:shadow-lg transition-all cursor-pointer"
                onClick={() => navigate(`/contracts/${c.id}`)}
              >
                <div className="flex items-start justify-between mb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-muted border border-border flex items-center justify-center">
                      <FileText className="w-5 h-5 text-primary" />
                    </div>
                    <div>
                      <div className="text-foreground" style={{ fontWeight: 500, fontSize: '0.875rem' }}>
                        {c.title}
                      </div>
                      <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>
                        {c.vendor_name}
                      </div>
                    </div>
                  </div>
                </div>
                <div className="flex flex-col gap-1 mb-3">
                  <div className="flex items-center gap-2">
                    {c.status === 'AI Processing' ? (
                      <span className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                        —
                      </span>
                    ) : (
                      <>
                        <StatusBadge status={c.status} />
                        {c.ai_confidence != null && c.ai_confidence > 0 && (
                          <ConfidenceBadge value={c.ai_confidence} />
                        )}
                      </>
                    )}
                  </div>
                  {c.status === 'AI Processing' ? (
                    <ContractAgentPipelineHoverCard contract={c} align="center">
                      <div className="flex flex-col gap-0.5">
                        <div className="inline-flex items-center gap-2">
                          <Loader2
                            className="h-4 w-4 shrink-0 animate-spin text-primary"
                            aria-hidden
                          />
                          <StatusBadge status={c.status} />
                          {c.ai_confidence != null && c.ai_confidence > 0 && (
                            <ConfidenceBadge value={c.ai_confidence} />
                          )}
                        </div>
                        <span className="text-muted-foreground" style={{ fontSize: '0.625rem' }}>
                          Stage:{' '}
                          {agentPipelinePhaseToShortLabel(
                            typeof c.contract_metadata?.agent_pipeline_phase === 'string'
                              ? c.contract_metadata.agent_pipeline_phase
                              : undefined,
                          )}
                        </span>
                      </div>
                    </ContractAgentPipelineHoverCard>
                  ) : contractAgentPipelineFinishedSuccess(c) ? (
                    <StatusBadge status="Done" />
                  ) : contractAgentHoverVisible(c) ? (
                    <ContractAgentPipelineHoverCard contract={c} align="center">
                      <span className="text-muted-foreground" style={{ fontSize: '0.625rem' }}>
                        Stage:{' '}
                        {agentPipelinePhaseToShortLabel(
                          typeof c.contract_metadata?.agent_pipeline_phase === 'string'
                            ? c.contract_metadata.agent_pipeline_phase
                            : undefined,
                        )}
                      </span>
                    </ContractAgentPipelineHoverCard>
                  ) : null}
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-border">
                  <div>
                    <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Type</span>
                    <div className="text-foreground" style={{ fontSize: '0.8125rem' }}>{c.type}</div>
                  </div>
                  <div className="text-right">
                    <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Expires</span>
                    <div className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                      {formatDate(c.end_date)}
                    </div>
                  </div>
                </div>
              </Card>
            </motion.div>
          ))}
        </div>
      )}

      {/* ── Delete / Reprocess Confirm Dialogs (unchanged) ── */}
      <ConfirmDialog
        open={!!confirmDelete}
        title="Archive contract?"
        message={
          confirmDelete
            ? `Archive "${confirmDelete.title}"? It will move to archived contracts and can no longer be edited or reprocessed.`
            : ''
        }
        onConfirm={handleConfirmDelete}
        onCancel={() => setConfirmDelete(null)}
        variant="danger"
      />

      <ConfirmDialog
        open={!!confirmReprocess}
        title="Reprocess contract?"
        message={
          confirmReprocess
            ? `Re-run AI extraction for "${confirmReprocess.title}"? Existing extracted terms and ingredients will be removed and recreated from the uploaded PDF.`
            : ''
        }
        onConfirm={handleConfirmReprocess}
        onCancel={() => setConfirmReprocess(null)}
        variant="primary"
      />
    </div>
  );
}
