import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router';
import {
  Plus,
  Calculator,
  Eye,
  Edit,
  Download,
  X,
  Cloud,
  Mail,
  ArrowLeft,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import {
  PageHeader,
  FilterBar,
  DataTable,
  StatusBadge,
  Button,
  Select,
  Breadcrumbs,
  ViewToggle,
  Card,
  ExportCSVButton,
  RowActions,
} from '../components/ui-shared';
import { fetchCostModels } from '../api/apiClient';   // ← real API, unchanged
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';

// ---------------------------------------------------------------------------
// Types & static data (UI-only, no backend impact)
// ---------------------------------------------------------------------------

interface Connector {
  id: string;
  name: string;
  description: string;
  icon: any;
  iconColor: string;
  iconBg: string;
}

interface ImportFile {
  id: string;
  name: string;
  date: string;
  size: string;
}

const connectors: Connector[] = [
  {
    id: 'google-drive',
    name: 'Google Drive',
    description: 'Import cost model files from your Google Drive folders',
    icon: Cloud,
    iconColor: 'text-blue-600',
    iconBg: 'bg-blue-50 dark:bg-blue-900/20',
  },
  {
    id: 'onedrive',
    name: 'OneDrive',
    description: 'Connect to Microsoft OneDrive to import cost models',
    icon: Cloud,
    iconColor: 'text-sky-600',
    iconBg: 'bg-sky-50 dark:bg-sky-900/20',
  },
];

const mockFiles: Record<string, ImportFile[]> = {
  'google-drive': [
    { id: 'gd-1', name: 'Cost_Model_Cargill_Q1_2024.xlsx', date: '2024-03-15', size: '2.4 MB' },
    { id: 'gd-2', name: 'Kerry_Product_Costing.csv', date: '2024-03-14', size: '1.8 MB' },
    { id: 'gd-3', name: 'ADM_Cost_Breakdown_March.xlsx', date: '2024-03-10', size: '892 KB' },
    { id: 'gd-4', name: 'Ingredion_Pricing_Model.xlsx', date: '2024-03-08', size: '3.2 MB' },
    { id: 'gd-5', name: 'Tate_Lyle_Cost_Analysis.csv', date: '2024-03-05', size: '1.5 MB' },
  ],
  onedrive: [
    { id: 'od-1', name: 'Annual_Cost_Model_2024.xlsx', date: '2024-03-12', size: '2.1 MB' },
    { id: 'od-2', name: 'Supplier_Cost_Comparison.csv', date: '2024-03-11', size: '1.2 MB' },
    { id: 'od-3', name: 'Q1_2024_Cost_Models.xlsx', date: '2024-03-09', size: '4.5 MB' },
  ],
};

/** Status filter buckets for the list (matches API `cost_models.status` case-insensitively). */
const COST_MODEL_STATUS_FILTER_OPTIONS = [
  { value: 'EXTRACTED', label: 'Extracted' },
  { value: 'VALIDATED', label: 'Validated' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'APPROVED', label: 'Approved' },
] as const;

function costModelMatchesStatusFilter(status: string | undefined, filter: string): boolean {
  if (!filter) return true;
  const t = (status ?? '').trim().toLowerCase();
  switch (filter) {
    case 'EXTRACTED':
      return t === 'extracted';
    case 'VALIDATED':
      return t === 'validated';
    case 'PENDING':
      return t === 'pending' || t === 'pending validation' || t === 'pending_review';
    case 'APPROVED':
      return t === 'approved';
    default:
      return false;
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function CostModelListPage() {
  const navigate = useNavigate();

  // ── Existing state (backend-connected) ──────────────────────────────────
  const [models, setModels] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'card'>('list');

  // ── Import modal state (UI-only) ─────────────────────────────────────────
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [currentStep, setCurrentStep] = useState<
    'select' | 'setup' | 'connecting' | 'files' | 'importing' | 'success'
  >('select');
  const [selectedConnector, setSelectedConnector] = useState<string | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const [importedCount, setImportedCount] = useState(0);
  const [importProgress, setImportProgress] = useState(0);

  // ── Data fetching (unchanged) ────────────────────────────────────────────
  useEffect(() => {
    fetchCostModels()
      .then((r) => setModels(r.items))
      .catch((err) => toast.error(err instanceof Error ? err.message : 'Failed to load cost models'))
      .finally(() => setLoading(false));
  }, []);

  // ── Filtering (uses snake_case API fields) ───────────────────────────────
  const filtered = models.filter((m) => {
    const s =
      m.name?.toLowerCase().includes(search.toLowerCase()) ||
      m.vendor_name?.toLowerCase().includes(search.toLowerCase()) ||
      m.product_name?.toLowerCase().includes(search.toLowerCase());
    const st = costModelMatchesStatusFilter(m.status, statusFilter);
    return s && st;
  });

  // ── Import modal handlers (UI-only, no real API calls) ───────────────────
  const handleConnectorSelect = (connectorId: string) => {
    setSelectedConnector(connectorId);
    setCurrentStep('setup');
  };

  const handleBackToSelection = () => {
    setCurrentStep('select');
    setSelectedConnector(null);
  };

  const handleGoogleAuth = () => {
    setCurrentStep('connecting');
    setTimeout(() => setCurrentStep('files'), 2000);
  };

  const handleMicrosoftAuth = () => {
    setCurrentStep('connecting');
    setTimeout(() => setCurrentStep('files'), 2000);
  };

  const handleFileToggle = (fileId: string) => {
    const newSelected = new Set(selectedFiles);
    if (newSelected.has(fileId)) {
      newSelected.delete(fileId);
    } else {
      newSelected.add(fileId);
    }
    setSelectedFiles(newSelected);
  };

  const handleSelectAll = () => {
    if (!selectedConnector) return;
    const files = mockFiles[selectedConnector] || [];
    if (selectedFiles.size === files.length) {
      setSelectedFiles(new Set());
    } else {
      setSelectedFiles(new Set(files.map((f) => f.id)));
    }
  };

  const handleImportSelected = () => {
    setCurrentStep('importing');
    setImportedCount(selectedFiles.size);
    let progress = 0;
    const interval = setInterval(() => {
      progress += 10;
      setImportProgress(progress);
      if (progress >= 100) {
        clearInterval(interval);
        setCurrentStep('success');
        // Re-fetch from real API after simulated import
        fetchCostModels().then((r) => setModels(r.items));
        toast.success(
          `Successfully imported ${selectedFiles.size} cost ${selectedFiles.size === 1 ? 'model' : 'models'}`,
        );
      }
    }, 300);
  };

  const handleCloseModal = () => {
    setImportModalOpen(false);
    setCurrentStep('select');
    setSelectedConnector(null);
    setSelectedFiles(new Set());
  };

  const handleViewCostModels = () => {
    handleCloseModal();
  };

  // ── Derived values for modal ─────────────────────────────────────────────
  const availableFiles = selectedConnector ? mockFiles[selectedConnector] || [] : [];
  const selectedConnectorData = connectors.find((c) => c.id === selectedConnector);

  // ── Table columns (uses snake_case API fields from Cursor) ───────────────
  const columns = [
    {
      key: 'name',
      label: 'Cost Model',
      sortable: true,
      render: (m: any) => (
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-muted border border-border flex items-center justify-center shrink-0">
            <Calculator className="w-4 h-4 text-primary" />
          </div>
          <div>
            <div className="text-foreground" style={{ fontWeight: 500 }}>{m.name}</div>
            <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>{m.vendor_name} · {m.period || 'N/A'}</div>
          </div>
        </div>
      ),
    },
    { key: 'product_name', label: 'Product', sortable: true },
    { key: 'status', label: 'Status', render: (m: any) => <StatusBadge status={m.status || 'Draft'} /> },
    {
      key: 'total_fob_price',
      label: 'Total FOB',
      sortable: true,
      render: (m: any) => (
        <span className="text-foreground" style={{ fontWeight: 500 }}>
          ${(m.total_fob_price || 0).toFixed(2)}
        </span>
      ),
    },
    { key: 'period', label: 'Period', sortable: true },
    {
      key: 'actions',
      label: 'Actions',
      width: '60px',
      render: (m: any) => (
        <RowActions
          actions={[
            { label: 'View Details', icon: <Eye className="w-4 h-4" />, onClick: () => navigate(`/cost-models/${m.id}`) },
            { label: 'Edit Model', icon: <Edit className="w-4 h-4" />, onClick: () => navigate(`/cost-models/${m.id}`) },
          ]}
        />
      ),
    },
  ];

  // ── Loading state (unchanged) ────────────────────────────────────────────
  if (loading) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground">
        Loading cost models...
      </div>
    );
  }

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div>
      {/* ── Header ── */}
      <div className="flex items-center justify-between mb-3">
        <Breadcrumbs items={[{ label: 'Cost Models' }]} />
        <div className="flex items-center gap-2">
          <ExportCSVButton
            data={filtered}
            columns={[
              { key: 'name', label: 'Cost Model' },
              { key: 'vendor_name', label: 'Vendor' },
              { key: 'product_name', label: 'Product' },
              { key: 'status', label: 'Status' },
              { key: 'total_fob_price', label: 'Total FOB' },
              { key: 'period', label: 'Period' },
            ]}
            filename="cost-models"
          />
          <Button onClick={() => navigate('/cost-models/upload')}>
            <Plus className="w-4 h-4" /> Upload Model
          </Button>
          <Button onClick={() => setImportModalOpen(true)}>
            <Download className="w-4 h-4" /> Import From
          </Button>
        </div>
      </div>

      {/* ── Filter Bar ── */}
      <FilterBar
        searchValue={search}
        onSearchChange={setSearch}
        placeholder="Search cost models by name, vendor, or product..."
        totalCount={models.length}
        filteredCount={filtered.length}
        entityName="cost models"
        filters={
          <Select
            options={[...COST_MODEL_STATUS_FILTER_OPTIONS]}
            value={statusFilter}
            onChange={setStatusFilter}
            placeholder="All Statuses"
          />
        }
        rightContent={<ViewToggle mode={viewMode} onChange={setViewMode} />}
      />

      {/* ── List / Card View ── */}
      {viewMode === 'list' ? (
        <DataTable
          columns={columns}
          data={filtered}
          onRowClick={(m) => navigate(`/cost-models/${m.id}`)}
          pageSize={10}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((m) => (
            <Card
              key={m.id}
              className="p-5 hover:shadow-lg transition-all cursor-pointer"
              onClick={() => navigate(`/cost-models/${m.id}`)}
            >
              <div className="flex items-start justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-muted border border-border flex items-center justify-center">
                    <Calculator className="w-5 h-5 text-primary" />
                  </div>
                  <div>
                    <div className="text-foreground" style={{ fontWeight: 500, fontSize: '0.875rem' }}>{m.name}</div>
                    <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>{m.vendor_name}</div>
                  </div>
                </div>
                <StatusBadge status={m.status || 'Draft'} />
              </div>
              <div className="grid grid-cols-2 gap-4 pt-3 border-t border-border">
                <div>
                  <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>FOB</span>
                  <div className="text-foreground" style={{ fontWeight: 600 }}>${(m.total_fob_price || 0).toFixed(2)}</div>
                </div>
                <div className="text-right">
                  <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Period</span>
                  <div className="text-foreground" style={{ fontWeight: 600 }}>{m.period || 'N/A'}</div>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* ── Import Modal ── */}
      <AnimatePresence>
        {importModalOpen && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50"
              onClick={currentStep === 'importing' ? undefined : handleCloseModal}
            />

            {/* Modal panel */}
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ duration: 0.2 }}
              className="fixed inset-0 z-50 flex items-center justify-center p-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="bg-card rounded-xl shadow-2xl border border-border w-full max-w-3xl max-h-[85vh] overflow-hidden">

                {/* ── Step 1: Connector Selection ── */}
                {currentStep === 'select' && (
                  <>
                    <div className="px-6 py-4 border-b border-border">
                      <div className="flex items-center justify-between">
                        <div>
                          <h3 className="text-foreground font-semibold mb-1" style={{ fontSize: '1.125rem' }}>
                            Import Cost Models
                          </h3>
                          <p className="text-muted-foreground" style={{ fontSize: '0.875rem' }}>
                            Choose a source to import cost model files
                          </p>
                        </div>
                        <button onClick={handleCloseModal} className="p-2 rounded-lg hover:bg-muted transition-colors">
                          <X className="w-5 h-5 text-muted-foreground" />
                        </button>
                      </div>
                    </div>

                    <div className="p-6 overflow-y-auto max-h-[calc(85vh-120px)]">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {connectors.map((connector) => {
                          const Icon = connector.icon;
                          return (
                            <motion.div
                              key={connector.id}
                              whileHover={{ y: -2, boxShadow: '0 8px 24px rgba(77,174,201,0.15)' }}
                              className="p-5 rounded-xl border-2 border-border hover:border-primary/50 bg-card cursor-pointer transition-all"
                              onClick={() => handleConnectorSelect(connector.id)}
                            >
                              <div className="flex items-start gap-4">
                                <div className={`p-3 rounded-lg ${connector.iconBg} shrink-0`}>
                                  <Icon className={`w-6 h-6 ${connector.iconColor}`} />
                                </div>
                                <div className="flex-1">
                                  <h4 className="text-foreground font-semibold mb-1" style={{ fontSize: '0.9375rem' }}>
                                    {connector.name}
                                  </h4>
                                  <p className="text-muted-foreground leading-relaxed mb-3" style={{ fontSize: '0.8125rem' }}>
                                    {connector.description}
                                  </p>
                                  <button
                                    className="px-3 py-1.5 rounded-lg font-medium bg-muted text-foreground hover:bg-border transition-colors"
                                    style={{ fontSize: '0.8125rem' }}
                                  >
                                    Connect
                                  </button>
                                </div>
                              </div>
                            </motion.div>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}

                {/* ── Step 2: Connector Setup ── */}
                {currentStep === 'setup' && selectedConnectorData && (
                  <>
                    <div className="px-6 py-4 border-b border-border">
                      <div className="flex items-center gap-3">
                        <button onClick={handleBackToSelection} className="p-2 rounded-lg hover:bg-muted transition-colors">
                          <ArrowLeft className="w-5 h-5 text-muted-foreground" />
                        </button>
                        <div className="flex-1">
                          <h3 className="text-foreground font-semibold mb-1" style={{ fontSize: '1.125rem' }}>
                            Connect to {selectedConnectorData.name}
                          </h3>
                          <p className="text-muted-foreground" style={{ fontSize: '0.875rem' }}>
                            Authorize access to import cost models
                          </p>
                        </div>
                        <button onClick={handleCloseModal} className="p-2 rounded-lg hover:bg-muted transition-colors">
                          <X className="w-5 h-5 text-muted-foreground" />
                        </button>
                      </div>
                    </div>

                    <div className="p-6 overflow-y-auto max-h-[calc(85vh-120px)]">
                      <div className="max-w-md mx-auto">
                        {/* Google Drive */}
                        {selectedConnector === 'google-drive' && (
                          <div className="space-y-4">
                            <div className="text-center">
                              <div className={`w-16 h-16 rounded-xl ${selectedConnectorData.iconBg} mx-auto mb-4 flex items-center justify-center`}>
                                <selectedConnectorData.icon className={`w-8 h-8 ${selectedConnectorData.iconColor}`} />
                              </div>
                              <p className="text-muted-foreground mb-6" style={{ fontSize: '0.875rem' }}>
                                Sign in with your Google account to access {selectedConnectorData.name}
                              </p>
                              <Button onClick={handleGoogleAuth} className="w-full justify-center">
                                <Mail className="w-4 h-4" /> Sign in with Google
                              </Button>
                            </div>
                          </div>
                        )}

                        {/* OneDrive */}
                        {selectedConnector === 'onedrive' && (
                          <div className="space-y-4">
                            <div className="text-center">
                              <div className={`w-16 h-16 rounded-xl ${selectedConnectorData.iconBg} mx-auto mb-4 flex items-center justify-center`}>
                                <selectedConnectorData.icon className={`w-8 h-8 ${selectedConnectorData.iconColor}`} />
                              </div>
                              <p className="text-muted-foreground mb-6" style={{ fontSize: '0.875rem' }}>
                                Sign in with your Microsoft account to access {selectedConnectorData.name}
                              </p>
                              <Button onClick={handleMicrosoftAuth} className="w-full justify-center">
                                <Cloud className="w-4 h-4" /> Sign in with Microsoft
                              </Button>
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </>
                )}

                {/* ── Step 3: Connecting State ── */}
                {currentStep === 'connecting' && selectedConnectorData && (
                  <div className="p-12">
                    <div className="text-center">
                      <div className={`w-16 h-16 rounded-xl ${selectedConnectorData.iconBg} mx-auto mb-6 flex items-center justify-center relative`}>
                        <selectedConnectorData.icon className={`w-8 h-8 ${selectedConnectorData.iconColor}`} />
                        <div className="absolute -bottom-1 -right-1">
                          <Loader2 className="w-6 h-6 text-primary animate-spin" />
                        </div>
                      </div>
                      <h3 className="text-foreground font-semibold mb-2" style={{ fontSize: '1.125rem' }}>
                        Connecting to {selectedConnectorData.name}...
                      </h3>
                      <p className="text-muted-foreground" style={{ fontSize: '0.875rem' }}>
                        Authenticating and retrieving your cost model files
                      </p>
                    </div>
                  </div>
                )}

                {/* ── Step 4: File Selection ── */}
                {currentStep === 'files' && (
                  <>
                    <div className="px-6 py-4 border-b border-border">
                      <div className="flex items-center gap-3">
                        <button onClick={handleBackToSelection} className="p-2 rounded-lg hover:bg-muted transition-colors">
                          <ArrowLeft className="w-5 h-5 text-muted-foreground" />
                        </button>
                        <div className="flex-1">
                          <h3 className="text-foreground font-semibold mb-1" style={{ fontSize: '1.125rem' }}>
                            Select Cost Models to Import
                          </h3>
                          <p className="text-muted-foreground" style={{ fontSize: '0.875rem' }}>
                            {selectedFiles.size} of {availableFiles.length} files selected
                          </p>
                        </div>
                        <button onClick={handleCloseModal} className="p-2 rounded-lg hover:bg-muted transition-colors">
                          <X className="w-5 h-5 text-muted-foreground" />
                        </button>
                      </div>
                    </div>

                    <div className="px-6 py-4 border-b border-border bg-muted/30">
                      <div className="flex items-center justify-between">
                        <button
                          onClick={handleSelectAll}
                          className="text-primary hover:text-primary-dark font-medium transition-colors"
                          style={{ fontSize: '0.875rem' }}
                        >
                          {selectedFiles.size === availableFiles.length ? 'Deselect All' : 'Select All'}
                        </button>
                        <Button onClick={handleImportSelected} disabled={selectedFiles.size === 0}>
                          <Download className="w-4 h-4" /> Import Selected ({selectedFiles.size})
                        </Button>
                      </div>
                    </div>

                    <div className="overflow-y-auto max-h-[calc(85vh-220px)]">
                      {availableFiles.length === 0 ? (
                        <div className="p-12 text-center">
                          <Calculator className="w-12 h-12 text-muted-light mx-auto mb-4" />
                          <h3 className="text-foreground font-semibold mb-2" style={{ fontSize: '1rem' }}>
                            No cost models found
                          </h3>
                          <p className="text-muted-foreground" style={{ fontSize: '0.875rem' }}>
                            No cost model files were found in this source
                          </p>
                        </div>
                      ) : (
                        <div className="divide-y divide-border">
                          {availableFiles.map((file) => (
                            <div
                              key={file.id}
                              className="px-6 py-4 hover:bg-muted/30 transition-colors cursor-pointer"
                              onClick={() => handleFileToggle(file.id)}
                            >
                              <div className="flex items-center gap-4">
                                <input
                                  type="checkbox"
                                  checked={selectedFiles.has(file.id)}
                                  onChange={() => handleFileToggle(file.id)}
                                  className="w-4 h-4 rounded border-border text-primary focus:ring-2 focus:ring-primary/30 cursor-pointer"
                                  onClick={(e) => e.stopPropagation()}
                                />
                                <div className="w-10 h-10 rounded-lg bg-muted border border-border flex items-center justify-center shrink-0">
                                  <Calculator className="w-5 h-5 text-primary" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="text-foreground font-medium truncate" style={{ fontSize: '0.875rem' }}>
                                    {file.name}
                                  </div>
                                  <div className="text-muted-foreground flex items-center gap-2" style={{ fontSize: '0.75rem' }}>
                                    <span>{file.date}</span>
                                    <span>•</span>
                                    <span>{file.size}</span>
                                  </div>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* ── Step 5: Importing Progress ── */}
                {currentStep === 'importing' && (
                  <div className="p-12">
                    <div className="text-center">
                      <div className="w-16 h-16 mx-auto mb-6 relative">
                        <Loader2 className="w-16 h-16 text-primary animate-spin" />
                      </div>
                      <h3 className="text-foreground font-semibold mb-2" style={{ fontSize: '1.125rem' }}>
                        Importing cost models...
                      </h3>
                      <p className="text-muted-foreground mb-6" style={{ fontSize: '0.875rem' }}>
                        Processing {importedCount} {importedCount === 1 ? 'file' : 'files'}. This may take a moment.
                      </p>
                      <div className="w-full max-w-md mx-auto">
                        <div className="w-full bg-muted/30 h-2.5 rounded-full overflow-hidden">
                          <motion.div
                            className="h-2.5 bg-primary rounded-full"
                            initial={{ width: 0 }}
                            animate={{ width: `${importProgress}%` }}
                            transition={{ duration: 0.3 }}
                          />
                        </div>
                        <div className="mt-2 text-muted-foreground" style={{ fontSize: '0.75rem' }}>
                          {importProgress}% complete
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* ── Step 6: Success ── */}
                {currentStep === 'success' && (
                  <>
                    <div className="px-6 py-4 border-b border-border">
                      <div className="flex items-center justify-between">
                        <h3 className="text-foreground font-semibold" style={{ fontSize: '1.125rem' }}>
                          Import Complete
                        </h3>
                        <button onClick={handleCloseModal} className="p-2 rounded-lg hover:bg-muted transition-colors">
                          <X className="w-5 h-5 text-muted-foreground" />
                        </button>
                      </div>
                    </div>
                    <div className="p-12">
                      <div className="text-center">
                        <div className="w-16 h-16 rounded-full bg-success/10 mx-auto mb-6 flex items-center justify-center">
                          <CheckCircle2 className="w-8 h-8 text-success" />
                        </div>
                        <h3 className="text-foreground font-semibold mb-2" style={{ fontSize: '1.25rem' }}>
                          Cost models imported successfully
                        </h3>
                        <p className="text-muted-foreground mb-8" style={{ fontSize: '0.875rem' }}>
                          {importedCount} {importedCount === 1 ? 'model has' : 'models have'} been added to your list
                        </p>
                        <div className="flex justify-center gap-3">
                          <Button variant="secondary" onClick={handleCloseModal}>
                            Close
                          </Button>
                          <Button onClick={handleViewCostModels}>
                            <Eye className="w-4 h-4" /> View Cost Models
                          </Button>
                        </div>
                      </div>
                    </div>
                  </>
                )}

              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
