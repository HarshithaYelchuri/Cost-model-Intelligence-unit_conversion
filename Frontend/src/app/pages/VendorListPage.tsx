import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router';
import {
  Plus,
  Building2,
  Trash2,
  MapPin,
  Mail,
  Eye,
  Edit,
  Download,
  X,
  Cloud,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Key,
  ShieldAlert,
} from 'lucide-react';
import {
  PageHeader,
  FilterBar,
  DataTable,
  StatusBadge,
  Button,
  Select,
  formatCurrency,
  formatDate,
  Breadcrumbs,
  ViewToggle,
  Card,
  ConfirmDialog,
  ExportCSVButton,
  RowActions,
} from '../components/ui-shared';
import { fetchVendors, deleteVendor, sumVendorSpendByPeriod, type VendorResponse } from '../api/apiClient';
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
    id: 'archer-grc',
    name: 'Archer GRC',
    description: 'Connect to Archer GRC to import vendor risk data',
    icon: ShieldAlert,
    iconColor: 'text-purple-600',
    iconBg: 'bg-purple-50 dark:bg-purple-900/20',
  },
  {
    id: 'vendor-api',
    name: 'Vendor API (Nutrisource)',
    description: 'Connect to Nutrisource API to sync vendor information',
    icon: Building2,
    iconColor: 'text-emerald-600',
    iconBg: 'bg-emerald-50 dark:bg-emerald-900/20',
  },
];

const mockFiles: Record<string, ImportFile[]> = {
  'archer-grc': [
    { id: 'ag-1', name: 'Archer_Vendor_Risk_Report_2024.xlsx', date: '2024-03-16', size: '1.9 MB' },
    { id: 'ag-2', name: 'Archer_Compliance_Assessment.xlsx', date: '2024-03-15', size: '2.2 MB' },
    { id: 'ag-3', name: 'Archer_Third_Party_Risk.xlsx', date: '2024-03-14', size: '1.7 MB' },
  ],
  'vendor-api': [
    { id: 'va-1', name: 'Nutrisource_Vendor_Data_Export.json', date: '2024-03-16', size: '1.9 MB' },
    { id: 'va-2', name: 'Nutrisource_Supplier_Catalog.json', date: '2024-03-15', size: '2.2 MB' },
    { id: 'va-3', name: 'Nutrisource_Vendor_Contacts.json', date: '2024-03-14', size: '1.7 MB' },
  ],
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function VendorListPage() {
  const navigate = useNavigate();

  // ── Existing state (backend-connected) ──────────────────────────────────
  const [vendors, setVendors] = useState<VendorResponse[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'card'>('list');
  const [deleteTarget, setDeleteTarget] = useState<VendorResponse | null>(null);

  // ── Import modal state (UI-only) ─────────────────────────────────────────
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [currentStep, setCurrentStep] = useState<
    'select' | 'setup' | 'connecting' | 'files' | 'importing' | 'success'
  >('select');
  const [selectedConnector, setSelectedConnector] = useState<string | null>(null);
  const [selectedFiles, setSelectedFiles] = useState<Set<string>>(new Set());
  const [importedCount, setImportedCount] = useState(0);
  const [importProgress, setImportProgress] = useState(0);

  // Archer GRC form state
  const [archerBaseUrl, setArcherBaseUrl] = useState('');
  const [archerUsername, setArcherUsername] = useState('');
  const [archerPassword, setArcherPassword] = useState('');

  // Vendor API form state
  const [vendorApiUrl, setVendorApiUrl] = useState('');
  const [vendorApiKey, setVendorApiKey] = useState('');

  // ── Data fetching (unchanged) ────────────────────────────────────────────
  useEffect(() => {
    fetchVendors().then(setVendors);
  }, []);

  // ── Filtering (uses snake_case API fields) ───────────────────────────────
  const categories = [...new Set(vendors.map((v) => v.category))];

  const filtered = vendors.filter((v) => {
    const matchesSearch =
      v.name.toLowerCase().includes(search.toLowerCase()) ||
      v.code.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = !statusFilter || v.status === statusFilter;
    const matchesCategory = !categoryFilter || v.category === categoryFilter;
    return matchesSearch && matchesStatus && matchesCategory;
  });

  // ── Active filters (unchanged) ───────────────────────────────────────────
  const activeFilters = [];
  if (statusFilter) {
    activeFilters.push({ label: 'Status', value: statusFilter, onClear: () => setStatusFilter('') });
  }
  if (categoryFilter) {
    activeFilters.push({ label: 'Category', value: categoryFilter, onClear: () => setCategoryFilter('') });
  }

  const clearAllFilters = () => {
    setStatusFilter('');
    setCategoryFilter('');
  };

  // ── Delete handler (unchanged, calls real API) ───────────────────────────
  const handleDelete = async () => {
    if (deleteTarget) {
      await deleteVendor(deleteTarget.id);
      setVendors((prev) => prev.filter((v) => v.id !== deleteTarget.id));
      toast.success(`Vendor "${deleteTarget.name}" deleted successfully`);
      setDeleteTarget(null);
    }
  };

  // ── Import modal handlers (UI-only, no real API calls) ───────────────────
  const handleConnectorSelect = (connectorId: string) => {
    setSelectedConnector(connectorId);
    setCurrentStep('setup');
  };

  const handleBackToSelection = () => {
    setCurrentStep('select');
    setSelectedConnector(null);
    setArcherBaseUrl('');
    setArcherUsername('');
    setArcherPassword('');
    setVendorApiUrl('');
    setVendorApiKey('');
  };

  const handleConnect = () => {
    setCurrentStep('connecting');
    setTimeout(() => setCurrentStep('files'), 2000);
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
        fetchVendors().then(setVendors);
        toast.success(
          `Successfully imported ${selectedFiles.size} vendor ${selectedFiles.size === 1 ? 'record' : 'records'}`,
        );
      }
    }, 300);
  };

  const handleCloseModal = () => {
    setImportModalOpen(false);
    setCurrentStep('select');
    setSelectedConnector(null);
    setSelectedFiles(new Set());
    setArcherBaseUrl('');
    setArcherUsername('');
    setArcherPassword('');
    setVendorApiUrl('');
    setVendorApiKey('');
  };

  const handleViewVendors = () => {
    handleCloseModal();
  };

  // ── Derived values for modal ─────────────────────────────────────────────
  const availableFiles = selectedConnector ? mockFiles[selectedConnector] || [] : [];
  const selectedConnectorData = connectors.find((c) => c.id === selectedConnector);

  // ── Table columns (uses snake_case API fields) ───────────────────────────
  const columns = [
    {
      key: 'name',
      label: 'Vendor',
      render: (v: VendorResponse) => (
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-muted border border-border flex items-center justify-center shrink-0">
            <Building2 className="w-4 h-4 text-primary" />
          </div>
          <div>
            <div className="text-foreground" style={{ fontWeight: 500 }}>{v.name}</div>
            <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>{v.code}</div>
          </div>
        </div>
      ),
    },
    { key: 'category', label: 'Category' },
    {
      key: 'status',
      label: 'Status',
      render: (v: VendorResponse) => <StatusBadge status={v.status} />,
    },
    {
      key: 'contract_count',
      label: 'Contracts',
      render: (v: VendorResponse) => v.contract_count,
    },
    // {
    //   key: 'total_spend',
    //   label: 'Total Spend',
    //   render: (v: VendorResponse) => (
    //     <span className="text-foreground" style={{ fontWeight: 500 }}>
    //       {formatCurrency(v.total_spend)}
    //     </span>
    //   ),
    // },
    // {
    //   key: 'risk_score',
    //   label: 'Risk',
    //   sortable: true,
    //   render: (v: VendorResponse) => (
    //     <span
    //       className={`${
    //         v.risk_score > 25 ? 'text-red-600' : v.risk_score > 15 ? 'text-amber-600' : 'text-emerald-600'
    //       }`}
    //       style={{ fontWeight: 500 }}
    //     >
    //       {v.risk_score}
    //     </span>
    //   ),
    // },
    {
      key: 'last_activity',
      label: 'Last Activity',
      render: (v: VendorResponse) => (
        <span className="text-muted-foreground">{formatDate(v.last_activity)}</span>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      width: '60px',
      render: (v: VendorResponse) => (
        <RowActions
          actions={[
            { label: 'View Profile', icon: <Eye className="w-4 h-4" />, onClick: () => navigate(`/vendors/${v.id}`) },
            { label: 'Edit Vendor', icon: <Edit className="w-4 h-4" />, onClick: () => navigate(`/vendors/${v.id}/edit`) },
            { label: 'Delete Vendor', icon: <Trash2 className="w-4 h-4" />, onClick: () => setDeleteTarget(v), variant: 'danger' },
          ]}
        />
      ),
    },
  ];

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div>
      {/* ── Header ── */}
      <div className="flex items-center justify-between mb-3">
        <Breadcrumbs items={[{ label: 'Vendors' }]} />
        <div className="flex items-center gap-2">
          <ExportCSVButton
            data={filtered.map((v) => ({
              ...v,
              total_spend: sumVendorSpendByPeriod(v.total_spend),
            }))}
            columns={[
              { key: 'name', label: 'Vendor' },
              { key: 'code', label: 'Code' },
              { key: 'category', label: 'Category' },
              { key: 'status', label: 'Status' },
              { key: 'total_spend', label: 'Total Spend' },
              { key: 'contract_count', label: 'Contracts' },
              { key: 'risk_score', label: 'Risk Score' },
            ]}
            filename="vendors.csv"
          />
          <Button onClick={() => navigate('/vendors/new')}>
            <Plus className="w-4 h-4" /> Add Vendor
          </Button>
          <Button onClick={() => setImportModalOpen(true)}>
            <Download className="w-4 h-4" /> Import Vendors
          </Button>
        </div>
      </div>

      {/* ── Filter Bar ── */}
      <FilterBar
        searchValue={search}
        onSearchChange={setSearch}
        placeholder="Search vendors by name, code, or category..."
        totalCount={vendors.length}
        filteredCount={filtered.length}
        entityName="vendors"
        filters={
          <div className="flex items-center gap-2">
            <Select
              options={[
                { value: 'Active', label: 'Active' },
                { value: 'Inactive', label: 'Inactive' },
                { value: 'Pending', label: 'Pending' },
              ]}
              value={statusFilter}
              onChange={setStatusFilter}
              placeholder="All Statuses"
            />
            <Select
              options={categories.map((c) => ({ value: c, label: c }))}
              value={categoryFilter}
              onChange={setCategoryFilter}
              placeholder="All Categories"
            />
          </div>
        }
        rightContent={<ViewToggle mode={viewMode} onChange={setViewMode} />}
        activeFilters={activeFilters}
        onClearAll={clearAllFilters}
      />

      {/* ── List / Card View ── */}
      {viewMode === 'list' ? (
        <DataTable
          columns={columns}
          data={filtered}
          onRowClick={(v) => navigate(`/vendors/${v.id}`)}
          pageSize={10}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((v, i) => (
            <motion.div
              key={v.id}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.04 }}
            >
              <Card className="p-5 hover:shadow-lg transition-all cursor-pointer group relative">
                <div onClick={() => navigate(`/vendors/${v.id}`)}>
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-muted border border-border flex items-center justify-center">
                        <Building2 className="w-5 h-5 text-primary" />
                      </div>
                      <div>
                        <div className="text-foreground" style={{ fontWeight: 500, fontSize: '0.875rem' }}>
                          {v.name}
                        </div>
                        <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>
                          {v.code}
                        </div>
                      </div>
                    </div>
                    <StatusBadge status={v.status} />
                  </div>
                  <div className="space-y-2 mb-3">
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <MapPin className="w-3.5 h-3.5" />
                      <span style={{ fontSize: '0.75rem' }}>{v.country}</span>
                    </div>
                    <div className="flex items-center gap-2 text-muted-foreground">
                      <Mail className="w-3.5 h-3.5" />
                      <span style={{ fontSize: '0.75rem' }}>{v.contact_email}</span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-border">
                    <div>
                      <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Spend</span>
                      <div className="text-foreground" style={{ fontWeight: 600, fontSize: '0.875rem' }}>
                        {formatCurrency(sumVendorSpendByPeriod(v.total_spend))}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Contracts</span>
                      <div className="text-foreground" style={{ fontWeight: 600, fontSize: '0.875rem' }}>
                        {v.contract_count}
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Risk</span>
                      <div
                        className={`${
                          v.risk_score > 25 ? 'text-red-600' : v.risk_score > 15 ? 'text-amber-600' : 'text-emerald-600'
                        }`}
                        style={{ fontWeight: 600, fontSize: '0.875rem' }}
                      >
                        {v.risk_score}
                      </div>
                    </div>
                  </div>
                </div>
                <button
                  onClick={(e) => { e.stopPropagation(); setDeleteTarget(v); }}
                  className="absolute top-3 right-3 p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-red-50 dark:hover:bg-red-900/20 transition-all opacity-0 group-hover:opacity-100"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </Card>
            </motion.div>
          ))}
        </div>
      )}

      {/* ── Delete Confirm Dialog (unchanged) ── */}
      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete Vendor"
        message={`Are you sure you want to delete "${deleteTarget?.name}"? Associated products and ingredients will not be deleted.`}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
        variant="danger"
      />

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
                            Import Vendor Data
                          </h3>
                          <p className="text-muted-foreground" style={{ fontSize: '0.875rem' }}>
                            Choose a source to import vendor data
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
                            Authorize access to import vendor data
                          </p>
                        </div>
                        <button onClick={handleCloseModal} className="p-2 rounded-lg hover:bg-muted transition-colors">
                          <X className="w-5 h-5 text-muted-foreground" />
                        </button>
                      </div>
                    </div>

                    <div className="p-6 overflow-y-auto max-h-[calc(85vh-120px)]">
                      <div className="max-w-md mx-auto">

                        {/* Google Drive (kept for extensibility) */}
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

                        {/* OneDrive (kept for extensibility) */}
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

                        {/* Archer GRC */}
                        {selectedConnector === 'archer-grc' && (
                          <div className="space-y-4">
                            <div>
                              <label className="block text-foreground font-medium mb-2" style={{ fontSize: '0.875rem' }}>
                                Base URL
                              </label>
                              <input
                                type="text"
                                value={archerBaseUrl}
                                onChange={(e) => setArcherBaseUrl(e.target.value)}
                                placeholder="https://your-instance.archer.com"
                                className="w-full px-4 py-2.5 bg-background border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                                style={{ fontSize: '0.875rem' }}
                              />
                            </div>
                            <div>
                              <label className="block text-foreground font-medium mb-2" style={{ fontSize: '0.875rem' }}>
                                Username
                              </label>
                              <input
                                type="text"
                                value={archerUsername}
                                onChange={(e) => setArcherUsername(e.target.value)}
                                placeholder="Enter your Archer GRC username"
                                className="w-full px-4 py-2.5 bg-background border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                                style={{ fontSize: '0.875rem' }}
                              />
                            </div>
                            <div>
                              <label className="block text-foreground font-medium mb-2" style={{ fontSize: '0.875rem' }}>
                                Password
                              </label>
                              <input
                                type="password"
                                value={archerPassword}
                                onChange={(e) => setArcherPassword(e.target.value)}
                                placeholder="Enter your Archer GRC password"
                                className="w-full px-4 py-2.5 bg-background border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                                style={{ fontSize: '0.875rem' }}
                              />
                            </div>
                            <Button
                              onClick={handleConnect}
                              className="w-full justify-center"
                              disabled={!archerBaseUrl || !archerUsername || !archerPassword}
                            >
                              <Key className="w-4 h-4" /> Connect to Archer GRC
                            </Button>
                          </div>
                        )}

                        {/* Vendor API */}
                        {selectedConnector === 'vendor-api' && (
                          <div className="space-y-4">
                            <div>
                              <label className="block text-foreground font-medium mb-2" style={{ fontSize: '0.875rem' }}>
                                API URL
                              </label>
                              <input
                                type="text"
                                value={vendorApiUrl}
                                onChange={(e) => setVendorApiUrl(e.target.value)}
                                placeholder="https://api.nutrisource.com"
                                className="w-full px-4 py-2.5 bg-background border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                                style={{ fontSize: '0.875rem' }}
                              />
                            </div>
                            <div>
                              <label className="block text-foreground font-medium mb-2" style={{ fontSize: '0.875rem' }}>
                                API Key
                              </label>
                              <input
                                type="password"
                                value={vendorApiKey}
                                onChange={(e) => setVendorApiKey(e.target.value)}
                                placeholder="Enter your Nutrisource API key"
                                className="w-full px-4 py-2.5 bg-background border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 focus:border-primary transition-all"
                                style={{ fontSize: '0.875rem' }}
                              />
                            </div>
                            <Button
                              onClick={handleConnect}
                              className="w-full justify-center"
                              disabled={!vendorApiUrl || !vendorApiKey}
                            >
                              <Key className="w-4 h-4" /> Connect to Vendor API
                            </Button>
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
                        Authenticating and retrieving your vendor files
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
                            Select Vendor Files to Import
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
                          <Building2 className="w-12 h-12 text-muted-light mx-auto mb-4" />
                          <h3 className="text-foreground font-semibold mb-2" style={{ fontSize: '1rem' }}>
                            No vendor files found
                          </h3>
                          <p className="text-muted-foreground" style={{ fontSize: '0.875rem' }}>
                            No vendor data files were found in this source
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
                                  <Building2 className="w-5 h-5 text-primary" />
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
                        Importing vendor data...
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
                          Vendor data imported successfully
                        </h3>
                        <p className="text-muted-foreground mb-8" style={{ fontSize: '0.875rem' }}>
                          {importedCount} {importedCount === 1 ? 'record has' : 'records have'} been added to your list
                        </p>
                        <div className="flex justify-center gap-3">
                          <Button variant="secondary" onClick={handleCloseModal}>
                            Close
                          </Button>
                          <Button onClick={handleViewVendors}>
                            <Eye className="w-4 h-4" /> View Vendors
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
