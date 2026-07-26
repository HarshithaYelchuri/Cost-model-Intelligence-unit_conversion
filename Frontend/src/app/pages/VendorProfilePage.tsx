import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router';
import { Building2, Mail, Phone, MapPin, Globe, Edit, FileText, TrendingDown, Trash2 } from 'lucide-react';
import { Breadcrumbs, PageHeader, Card, StatusBadge, Button, TabNav, formatCurrency, formatDate, ConfirmDialog } from '../components/ui-shared';
import {
  fetchVendorById,
  fetchVendorContracts,
  fetchVendorCostModels,
  sumVendorSpendByPeriod,
  type VendorResponse,
  type ContractResponse,
} from '../api/apiClient';
import { toast } from 'sonner';

export function VendorProfilePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [vendor, setVendor] = useState<VendorResponse | null>(null);
  const [contracts, setContracts] = useState<ContractResponse[]>([]);
  const [models, setModels] = useState<any[]>([]);
  const [activeTab, setActiveTab] = useState('overview');
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [loadingVendor, setLoadingVendor] = useState(true);

  const loadVendor = () => {
    if (!id) return;
    setLoadingVendor(true);
    fetchVendorById(id)
      .then((v) => {
        if (v) setVendor(v);
        else {
          toast.error('Vendor not found');
          setVendor(null);
        }
      })
      .catch((e) => {
        toast.error(e instanceof Error ? e.message : 'Failed to load vendor');
        setVendor(null);
      })
      .finally(() => setLoadingVendor(false));
  };

  const loadContracts = () => {
    if (!id) return;
    fetchVendorContracts(id)
      .then(setContracts)
      .catch((e) => {
        toast.error(e instanceof Error ? e.message : 'Failed to load contracts');
        setContracts([]);
      });
  };

  const loadCostModels = () => {
    if (!id) return;
    fetchVendorCostModels(id)
      .then(setModels)
      .catch((e) => {
        toast.error(e instanceof Error ? e.message : 'Failed to load cost models');
        setModels([]);
      });
  };

  useEffect(() => {
    if (!id) return;
    loadVendor();
    loadContracts();
    loadCostModels();
  }, [id]);

  useEffect(() => {
    if (!id) return;
    if (activeTab === 'contracts') loadContracts();
    if (activeTab === 'costmodels') loadCostModels();
  }, [activeTab, id]);

  const handleDeleteVendor = () => {
    setShowDeleteDialog(false);
    toast.success('Vendor deleted successfully');
    navigate('/vendors');
  };

  if (loadingVendor || !vendor) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground">
        {loadingVendor ? 'Loading…' : 'Vendor not found'}
      </div>
    );
  }

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Vendors', path: '/vendors' }, { label: vendor.name }]} />
      <PageHeader
        title={vendor.name}
        subtitle={`${vendor.code} · ${vendor.category}`}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => navigate(`/vendors/${id}/edit`)}><Edit className="w-4 h-4" /> Edit</Button>
            <Button variant="secondary" onClick={() => setShowDeleteDialog(true)}><Trash2 className="w-4 h-4" /> Delete Vendor</Button>
          </div>
        }
      />

      <TabNav
        tabs={[
          { key: 'overview', label: 'Overview' },
          { key: 'contracts', label: 'Contracts', count: contracts.length },
          { key: 'costmodels', label: 'Cost Models', count: models.length },
        ]}
        activeTab={activeTab}
        onChange={setActiveTab}
      />

      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="p-5 lg:col-span-2">
            <h3 className="text-foreground mb-4" style={{ fontSize: '0.9375rem' }}>Vendor Information</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                { icon: Building2, label: 'Company', value: vendor.name },
                { icon: Globe, label: 'Country', value: vendor.country },
                { icon: Mail, label: 'Contact Email', value: vendor.contact_email },
                { icon: Phone, label: 'Phone', value: vendor.phone },
                { icon: MapPin, label: 'Address', value: vendor.address },
              ].map((item, i) => (
                <div key={i} className="flex items-start gap-3">
                  <div className="p-2 rounded-lg bg-muted"><item.icon className="w-4 h-4 text-muted-foreground" /></div>
                  <div>
                    <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>{item.label}</div>
                    <div className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{item.value}</div>
                  </div>
                </div>
              ))}
            </div>
          </Card>
          <div className="space-y-4">
            <Card className="p-5">
              <div className="flex items-center justify-between mb-3">
                <span className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>Status</span>
                <StatusBadge status={vendor.status} />
              </div>
              <div className="space-y-3">
                <div className="flex justify-between"><span className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>Total Spend</span><span className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>{formatCurrency(sumVendorSpendByPeriod(vendor.total_spend))}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>Contracts</span><span className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>{vendor.contract_count}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>Risk Score</span><span className={`${vendor.risk_score > 25 ? 'text-red-600' : vendor.risk_score > 15 ? 'text-amber-600' : 'text-emerald-600'}`} style={{ fontSize: '0.8125rem', fontWeight: 600 }}>{vendor.risk_score}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>Member Since</span><span className="text-foreground" style={{ fontSize: '0.8125rem' }}>{formatDate(vendor.created_at)}</span></div>
              </div>
            </Card>
          </div>
        </div>
      )}

      {activeTab === 'contracts' && (
        <Card>
          <div className="divide-y divide-muted">
            {contracts.map(c => (
              <div key={c.id} className="px-5 py-4 hover:bg-muted/60 cursor-pointer flex items-center gap-4" onClick={() => navigate(`/contracts/${c.id}`)}>
                <FileText className="w-5 h-5 text-primary" />
                <div className="flex-1">
                  <div className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{c.title}</div>
                  <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>{c.type} · {formatCurrency(c.total_value || 0)}</div>
                </div>
                <StatusBadge status={c.status} />
              </div>
            ))}
            {contracts.length === 0 && <div className="px-5 py-8 text-center text-muted-foreground" style={{ fontSize: '0.8125rem' }}>No contracts found</div>}
          </div>
        </Card>
      )}

      {activeTab === 'costmodels' && (
        <Card>
          <div className="divide-y divide-muted">
            {models.map(m => {
              const total = m.total_cost ?? m.totalCost;
              const ver = m.version ?? '';
              return (
              <div key={m.id} className="px-5 py-4 hover:bg-muted/60 cursor-pointer flex items-center gap-4" onClick={() => navigate(`/cost-models/${m.id}`)}>
                <TrendingDown className="w-5 h-5 text-ai-purple" />
                <div className="flex-1">
                  <div className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{m.name}</div>
                  <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>{ver}{total != null ? ` · $${Number(total).toFixed(2)}/unit` : ''}</div>
                </div>
                <StatusBadge status={m.status} />
              </div>
            );})}
            {models.length === 0 && <div className="px-5 py-8 text-center text-muted-foreground" style={{ fontSize: '0.8125rem' }}>No cost models found</div>}
          </div>
        </Card>
      )}

      <ConfirmDialog
        open={showDeleteDialog}
        title="Delete Vendor"
        message={`Are you sure you want to delete this vendor?\nProducts and ingredients associated with this vendor will NOT be deleted.`}
        onConfirm={handleDeleteVendor}
        onCancel={() => setShowDeleteDialog(false)}
        variant="danger"
      />
    </div>
  );
}