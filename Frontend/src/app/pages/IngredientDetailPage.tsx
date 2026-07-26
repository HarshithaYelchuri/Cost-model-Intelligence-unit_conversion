import { useState, useEffect, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router';
import { Edit, Leaf, TrendingUp, TrendingDown, Building2, Star, Clock, Package, FileText, AlertTriangle, ShieldCheck, Trash2, Plus, Link2 } from 'lucide-react';
import { Breadcrumbs, Card, StatusBadge, Button, TabNav, formatDate, ConfirmDialog, Select } from '../components/ui-shared';
import {
  fetchIngredientById,
  fetchIngredientDetailApi,
  fetchIngredientVendorSources,
  fetchVendors,
  updateIngredientVendorSource,
  createIngredientVendorSource,
  fetchLinkableContractsForVendorSource,
  type IngredientDetailApiResponse,
  type IngredientVendorSourceRow,
  type LinkableContractOption,
  type VendorResponse,
} from '../api/apiClient';
import { fetchIngredientProductUsages, type IngredientProductUsage } from '../services/ingredientService';
import { motion } from 'motion/react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';

type IngredientVM = {
  id: string;
  code: string;
  name: string;
  category: string;
  unit: string;
  currentPrice: number;
  previousPrice: number;
  priceChange: number;
  vendor: string;
  status: string;
  lastUpdated: string;
};

function mapIngredientApi(x: Record<string, unknown>): IngredientVM {
  return {
    id: String(x.id),
    code: String(x.code ?? ''),
    name: String(x.name ?? ''),
    category: String(x.category ?? ''),
    unit: String(x.unit ?? ''),
    currentPrice: Number(x.current_price ?? 0),
    previousPrice: Number(x.previous_price ?? 0),
    priceChange: Number(x.price_change_pct ?? x.price_change ?? 0),
    vendor: String(x.primary_vendor_name ?? x.primary_vendor ?? ''),
    status: String(x.status ?? ''),
    lastUpdated: String(x.last_updated ?? ''),
  };
}

export function IngredientDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [ingredient, setIngredient] = useState<IngredientVM | null>(null);
  const [detailMeta, setDetailMeta] = useState<IngredientDetailApiResponse | null>(null);
  const [usedInProducts, setUsedInProducts] = useState<IngredientProductUsage[]>([]);
  const [vendorSources, setVendorSources] = useState<IngredientVendorSourceRow[]>([]);
  const [tab, setTab] = useState('details');
  const [editSource, setEditSource] = useState<IngredientVendorSourceRow | null>(null);
  const [deactivateSource, setDeactivateSource] = useState<IngredientVendorSourceRow | null>(null);
  const [vendorActionSaving, setVendorActionSaving] = useState(false);
  const [formPrice, setFormPrice] = useState('');
  const [formLeadDays, setFormLeadDays] = useState('');
  const [formMoq, setFormMoq] = useState('');
  const [formMoqUnit, setFormMoqUnit] = useState('');
  const [formStatus, setFormStatus] = useState<'Active' | 'Inactive'>('Active');
  const [vendorCatalog, setVendorCatalog] = useState<VendorResponse[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [createVendorId, setCreateVendorId] = useState('');
  const [createPrice, setCreatePrice] = useState('');
  const [createUnit, setCreateUnit] = useState('');
  const [createLeadDays, setCreateLeadDays] = useState('0');
  const [createMoq, setCreateMoq] = useState('0');
  const [createMoqUnit, setCreateMoqUnit] = useState('');
  const [createPrimary, setCreatePrimary] = useState(false);
  const [linkContractTarget, setLinkContractTarget] = useState<IngredientVendorSourceRow | null>(null);
  const [linkContractOptions, setLinkContractOptions] = useState<LinkableContractOption[]>([]);
  const [linkContractSelectedId, setLinkContractSelectedId] = useState('');
  const [linkContractLoading, setLinkContractLoading] = useState(false);

  const reloadIngredientAndVendors = useCallback(async () => {
    if (!id) return;
    const [detail, sources] = await Promise.all([
      fetchIngredientDetailApi(id),
      fetchIngredientVendorSources(id).catch(() => [] as IngredientVendorSourceRow[]),
    ]);
    if (detail?.ingredient) {
      setDetailMeta(detail);
      setIngredient(mapIngredientApi(detail.ingredient));
    }
    setVendorSources(sources);
  }, [id]);

  useEffect(() => {
    if (!id) return;
    (async () => {
      const [detail, sources, usages] = await Promise.all([
        fetchIngredientDetailApi(id),
        fetchIngredientVendorSources(id).catch(() => []),
        fetchIngredientProductUsages(id).catch(() => []),
      ]);
      if (detail?.ingredient) {
        setDetailMeta(detail);
        setIngredient(mapIngredientApi(detail.ingredient));
      } else {
        setDetailMeta(null);
        const ing = await fetchIngredientById(id);
        if (ing) setIngredient(mapIngredientApi(ing as Record<string, unknown>));
      }
      setVendorSources(sources);
      setUsedInProducts(usages);
    })();
  }, [id]);

  useEffect(() => {
    fetchVendors().then(setVendorCatalog).catch(() => setVendorCatalog([]));
  }, []);

  useEffect(() => {
    if (!editSource) return;
    setFormPrice(String(editSource.price));
    setFormLeadDays(String(editSource.leadTimeDays));
    setFormMoq(String(editSource.moq));
    setFormMoqUnit(editSource.moqUnit ?? '');
    setFormStatus(editSource.status === 'Inactive' ? 'Inactive' : 'Active');
  }, [editSource]);

  if (!ingredient) return <div className="flex items-center justify-center h-64 text-muted-foreground">Loading...</div>;

  const activeSources = vendorSources.filter(vs => vs.status === 'Active');
  const lowestPrice = activeSources.length > 0 ? Math.min(...activeSources.map(vs => vs.price)) : ingredient.currentPrice;
  const highestPrice = activeSources.length > 0 ? Math.max(...activeSources.map(vs => vs.price)) : ingredient.currentPrice;
  const apiLow = detailMeta?.sourcing.lowest_price;
  const apiHigh = detailMeta?.sourcing.highest_price;
  const displayLow = apiLow != null ? apiLow : lowestPrice;
  const displayHigh = apiHigh != null ? apiHigh : highestPrice;
  const displaySpread =
    detailMeta?.sourcing.price_spread_pct != null
      ? detailMeta.sourcing.price_spread_pct
      : displayLow > 0
        ? (((displayHigh - displayLow) / displayLow) * 100)
        : 0;
  const priceTrend = detailMeta?.price_trend;
  const displayPriceChange = priceTrend?.change_pct ?? ingredient.priceChange;
  const displayCurrent = priceTrend?.current_price ?? ingredient.currentPrice;
  const displayPrevious = priceTrend?.previous_price ?? ingredient.previousPrice;
  const tabVendorCount = detailMeta?.tab_counts.vendor_sources ?? vendorSources.length;
  const tabUsageCount = detailMeta?.tab_counts.product_usages ?? usedInProducts.length;

  const handleSaveVendorSource = async () => {
    if (!id || !editSource) return;
    const price = parseFloat(formPrice);
    const lead = parseInt(formLeadDays, 10);
    const moq = parseFloat(formMoq);
    if (Number.isNaN(price) || price < 0) {
      toast.error('Enter a valid price');
      return;
    }
    if (Number.isNaN(lead) || lead < 0) {
      toast.error('Enter a valid lead time (days)');
      return;
    }
    if (Number.isNaN(moq) || moq < 0) {
      toast.error('Enter a valid minimum order quantity');
      return;
    }
    setVendorActionSaving(true);
    try {
      await updateIngredientVendorSource(id, editSource.id, {
        price,
        lead_time_days: lead,
        moq,
        moq_unit: formMoqUnit.trim() || null,
        status: formStatus,
      });
      toast.success('Vendor source updated');
      setEditSource(null);
      await reloadIngredientAndVendors();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Update failed');
    } finally {
      setVendorActionSaving(false);
    }
  };

  const handleConfirmDeactivate = async () => {
    if (!id || !deactivateSource) return;
    setVendorActionSaving(true);
    try {
      await updateIngredientVendorSource(id, deactivateSource.id, { status: 'Inactive' });
      toast.success('Vendor source marked inactive');
      setDeactivateSource(null);
      await reloadIngredientAndVendors();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Could not deactivate');
    } finally {
      setVendorActionSaving(false);
    }
  };

  const openCreateVendorSource = () => {
    setCreateVendorId('');
    setCreatePrice('');
    setCreateUnit(ingredient.unit || 'kg');
    setCreateLeadDays('0');
    setCreateMoq('0');
    setCreateMoqUnit('');
    setCreatePrimary(false);
    setCreateOpen(true);
  };

  const openLinkContractDialog = async (vs: IngredientVendorSourceRow) => {
    if (vs.contractId) return;
    setLinkContractTarget(vs);
    setLinkContractSelectedId('');
    setLinkContractOptions([]);
    setLinkContractLoading(true);
    try {
      const opts = await fetchLinkableContractsForVendorSource(vs.vendorId, ingredient.name);
      setLinkContractOptions(opts);
      if (opts.length === 1) {
        setLinkContractSelectedId(opts[0].id);
      }
    } catch {
      toast.error('Could not load contracts for this vendor');
      setLinkContractTarget(null);
    } finally {
      setLinkContractLoading(false);
    }
  };

  const handleConfirmLinkContract = async () => {
    if (!id || !linkContractTarget || !linkContractSelectedId) {
      toast.error('Select a contract');
      return;
    }
    setVendorActionSaving(true);
    try {
      await updateIngredientVendorSource(id, linkContractTarget.id, {
        contract_id: linkContractSelectedId,
      });
      toast.success('Contract linked to this vendor source');
      setLinkContractTarget(null);
      setLinkContractSelectedId('');
      setLinkContractOptions([]);
      await reloadIngredientAndVendors();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Could not link contract');
    } finally {
      setVendorActionSaving(false);
    }
  };

  const handleCreateVendorSource = async () => {
    if (!id) return;
    if (!createVendorId) {
      toast.error('Select a vendor');
      return;
    }
    const alreadyLinked = vendorSources.some((vs) => vs.vendorId === createVendorId);
    if (alreadyLinked) {
      toast.error(
        'This vendor is already linked to this ingredient. Use Edit on that vendor source card to change price, lead time, MOQ, or status—don’t add a duplicate line.'
      );
      return;
    }
    const price = parseFloat(createPrice);
    const lead = parseInt(createLeadDays, 10);
    const moq = parseFloat(createMoq);
    const unit = createUnit.trim();
    if (Number.isNaN(price) || price < 0) {
      toast.error('Enter a valid price');
      return;
    }
    if (!unit) {
      toast.error('Enter a price unit (e.g. kg)');
      return;
    }
    if (Number.isNaN(lead) || lead < 0) {
      toast.error('Enter a valid lead time (days)');
      return;
    }
    if (Number.isNaN(moq) || moq < 0) {
      toast.error('Enter a valid minimum order quantity');
      return;
    }
    setVendorActionSaving(true);
    try {
      await createIngredientVendorSource(id, {
        vendor_id: createVendorId,
        price,
        unit,
        lead_time_days: lead,
        moq,
        moq_unit: createMoqUnit.trim() || null,
        is_primary: createPrimary,
      });
      toast.success('Vendor source added');
      setCreateOpen(false);
      await reloadIngredientAndVendors();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Could not add vendor source');
    } finally {
      setVendorActionSaving(false);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <Breadcrumbs items={[{ label: 'Raw Materials', path: '/ingredients' }, { label: ingredient.name }]} />
        <div className="flex items-center gap-2 shrink-0">
          {tab === 'vendors' && (
            <Button variant="secondary" size="sm" onClick={openCreateVendorSource} disabled={vendorActionSaving}>
              <Plus className="w-4 h-4" />
              Add source
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => navigate(`/ingredients/${id}/edit`)}>
            <Edit className="w-4 h-4" />
            Edit
          </Button>
        </div>
      </div>
      <TabNav 
        tabs={[
          { key: 'details', label: 'Details' }, 
          { key: 'vendors', label: 'Vendor Sources', count: tabVendorCount },
          { key: 'usage', label: 'Used in Products', count: tabUsageCount }
        ]} 
        activeTab={tab} 
        onChange={setTab} 
      />

      {tab === 'details' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="p-5 lg:col-span-2">
            <h3 className="text-foreground mb-4" style={{ fontSize: '0.9375rem' }}>Raw Material Information</h3>
            <div className="grid grid-cols-2 gap-4">
              {[
                ['Code', ingredient.code], 
                ['Category', ingredient.category], 
                ['Vendor', ingredient.vendor],
                ['Unit', ingredient.unit],
              ].map(([k, v], i) => (
                <div key={i}>
                  <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>{k}</div>
                  <div className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{v}</div>
                </div>
              ))}
            </div>

            {/* Multi-vendor summary */}
            {vendorSources.length > 1 && (
              <div className="mt-5 pt-5 border-t border-border">
                <div className="flex items-center gap-2 mb-3">
                  <Building2 className="w-4 h-4 text-indigo-500" />
                  <h4 className="text-foreground" style={{ fontSize: '0.875rem', fontWeight: 500 }}>Multi-Vendor Sourcing</h4>
                  <span className="px-1.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400" style={{ fontSize: '0.6875rem', fontWeight: 600 }}>
                    {vendorSources.length} sources
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-4">
                  <div className="p-3 rounded-lg bg-emerald-50/50 dark:bg-emerald-900/10 border border-emerald-100 dark:border-emerald-800/30">
                    <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Lowest Price</div>
                    <div className="text-emerald-600 dark:text-emerald-400" style={{ fontWeight: 600 }}>${displayLow.toFixed(2)}/{ingredient.unit}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-amber-50/50 dark:bg-amber-900/10 border border-amber-100 dark:border-amber-800/30">
                    <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Highest Price</div>
                    <div className="text-amber-600 dark:text-amber-400" style={{ fontWeight: 600 }}>${displayHigh.toFixed(2)}/{ingredient.unit}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-indigo-50/50 dark:bg-indigo-900/10 border border-indigo-100 dark:border-indigo-800/30">
                    <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Price Spread</div>
                    <div className="text-indigo-600 dark:text-indigo-400" style={{ fontWeight: 600 }}>
                      {displayLow > 0 && Number.isFinite(displaySpread) ? Number(displaySpread).toFixed(1) : '0'}%
                    </div>
                  </div>
                </div>
              </div>
            )}
          </Card>

          <Card className="p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>Status</span>
              <StatusBadge status={ingredient.status} />
            </div>
            <div className="mt-4 p-4 rounded-lg bg-background">
              <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Price Change</div>
              <div className="flex items-center gap-2 mt-1">
                {displayPriceChange >= 0 ? (
                  <TrendingUp className="w-5 h-5 text-red-500" />
                ) : (
                  <TrendingDown className="w-5 h-5 text-emerald-500" />
                )}
                <span 
                  className={displayPriceChange >= 0 ? 'text-red-600' : 'text-emerald-600'} 
                  style={{ fontSize: '1.5rem', fontWeight: 600 }}
                >
                  {displayPriceChange >= 0 ? '+' : ''}{displayPriceChange.toFixed(2)}%
                </span>
              </div>
              <div className="mt-3 pt-3 border-t border-border">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Previous</div>
                    <div className="text-foreground" style={{ fontSize: '0.875rem', fontWeight: 500 }}>
                      ${displayPrevious.toFixed(2)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Current</div>
                    <div className="text-foreground" style={{ fontSize: '0.875rem', fontWeight: 500 }}>
                      ${displayCurrent.toFixed(2)}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Sourcing risk indicator */}
            {vendorSources.length > 0 && (
              <div className="mt-4 p-4 rounded-lg bg-background">
                <div className="text-muted-foreground mb-2" style={{ fontSize: '0.6875rem' }}>Sourcing Risk</div>
                {vendorSources.length === 1 ? (
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-500" />
                    <span className="text-amber-600 dark:text-amber-400" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>Single Source</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-500" />
                    <span className="text-emerald-600 dark:text-emerald-400" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>Multi-Sourced ({activeSources.length} active)</span>
                  </div>
                )}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'vendors' && (
        vendorSources.length === 0 ? (
          <Card className="p-12 text-center">
            <div className="flex items-center justify-center mb-3">
              <div className="w-12 h-12 rounded-full bg-muted-surface flex items-center justify-center">
                <Building2 className="w-6 h-6 text-muted-foreground" />
              </div>
            </div>
            <div className="text-foreground mb-1" style={{ fontSize: '0.9375rem', fontWeight: 500 }}>
              No Vendor Sources Configured
            </div>
            <div className="text-muted-foreground" style={{ fontSize: '0.875rem' }}>
              This ingredient does not have any vendor source mappings yet.
            </div>
          </Card>
        ) : (
          <div className="space-y-4">
            {/* Vendor comparison cards */}
            {vendorSources.map((vs, idx) => {
              const isPrimary = vs.isPrimary;
              const isLowest =
                vs.isBestPrice === true ||
                (vs.isBestPrice !== false && vs.price === lowestPrice && activeSources.length > 1);
              const priceDiffFromLowest =
                vs.pctVsBest != null
                  ? vs.pctVsBest
                  : lowestPrice > 0
                    ? ((vs.price - lowestPrice) / lowestPrice) * 100
                    : 0;
              
              return (
                <motion.div
                  key={vs.id}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.05 }}
                >
                  <Card className={`p-5 ${vs.status === 'Inactive' ? 'opacity-60' : ''} ${isPrimary ? 'ring-2 ring-primary/20 border-primary/30' : ''}`}>
                    <div className="flex items-start justify-between mb-4">
                      <div className="flex items-center gap-3">
                        <div className={`w-10 h-10 rounded-lg flex items-center justify-center border ${isPrimary ? 'bg-muted border-primary/25' : 'bg-muted border-border'}`}>
                          <Building2 className={`w-5 h-5 ${isPrimary ? 'text-primary' : 'text-muted-foreground'}`} />
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => navigate(`/vendors/${vs.vendorId}`)}
                              className="text-foreground hover:text-primary transition-colors"
                              style={{ fontWeight: 600 }}
                            >
                              {vs.vendorName}
                            </button>
                            {isPrimary && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary" style={{ fontSize: '0.6rem', fontWeight: 600 }}>
                                <Star className="w-2.5 h-2.5" />
                                PRIMARY
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5">
                            {vs.contractId ? (
                              <button
                                onClick={() => navigate(`/contracts/${vs.contractId}`)}
                                className="text-muted-foreground hover:text-primary transition-colors flex items-center gap-1"
                                style={{ fontSize: '0.6875rem' }}
                              >
                                <FileText className="w-3 h-3" />
                                Contract {vs.contractRef}
                              </button>
                            ) : (
                              <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>No contract linked</span>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2"
                          onClick={() => setEditSource(vs)}
                          disabled={vendorActionSaving}
                          aria-label={`Edit ${vs.vendorName}`}
                        >
                          <Edit className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2 text-muted-foreground hover:text-primary"
                          onClick={() => openLinkContractDialog(vs)}
                          disabled={Boolean(vs.contractId) || vendorActionSaving}
                          aria-label={
                            vs.contractId
                              ? `Contract already linked for ${vs.vendorName}`
                              : `Link contract for ${vs.vendorName}`
                          }
                          title={vs.contractId ? 'Contract already linked' : 'Link contract'}
                        >
                          <Link2 className="w-4 h-4" />
                        </Button>
                        {vs.status === 'Active' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2 text-muted-foreground hover:text-destructive"
                            onClick={() => setDeactivateSource(vs)}
                            disabled={vendorActionSaving}
                            aria-label={`Deactivate ${vs.vendorName}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        )}
                        <StatusBadge status={vs.status} />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                      <div className="p-3 rounded-lg bg-background">
                        <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Price</div>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="text-foreground" style={{ fontWeight: 600 }}>${vs.price.toFixed(2)}/{vs.unit}</span>
                          {isLowest && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400" style={{ fontSize: '0.5625rem', fontWeight: 600 }}>
                              BEST
                            </span>
                          )}
                        </div>
                        {!isLowest && activeSources.length > 1 && vs.status === 'Active' && (
                          <span className="text-red-500" style={{ fontSize: '0.6875rem' }}>+{priceDiffFromLowest.toFixed(1)}% vs best</span>
                        )}
                      </div>
                      <div className="p-3 rounded-lg bg-background">
                        <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Lead Time</div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                          <span className="text-foreground" style={{ fontWeight: 500 }}>{vs.leadTimeDays} days</span>
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-background">
                        <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Min Order Qty</div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <Package className="w-3.5 h-3.5 text-muted-foreground" />
                          <span className="text-foreground" style={{ fontWeight: 500 }}>{vs.moq.toLocaleString()} {vs.moqUnit}</span>
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-background">
                        <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Last Negotiated</div>
                        <span className="text-foreground" style={{ fontWeight: 500, fontSize: '0.8125rem' }}>{formatDate(vs.lastNegotiated)}</span>
                      </div>
                    </div>
                  </Card>
                </motion.div>
              );
            })}
          </div>
        )
      )}

      <Dialog
        open={!!linkContractTarget}
        onOpenChange={(open) => {
          if (!open) {
            setLinkContractTarget(null);
            setLinkContractSelectedId('');
            setLinkContractOptions([]);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Link contract</DialogTitle>
            <DialogDescription asChild>
              <div className="text-muted-foreground" style={{ fontSize: '0.875rem', lineHeight: 1.5 }}>
                {linkContractTarget && linkContractLoading && <>Loading contracts…</>}
                {linkContractTarget && !linkContractLoading && linkContractOptions.length === 0 && (
                  <>
                    No contracts by the vendor <strong className="text-foreground">{linkContractTarget.vendorName}</strong>{' '}
                    which supplies this ingredient <strong className="text-foreground">{ingredient.name}</strong>.
                  </>
                )}
                {linkContractTarget && !linkContractLoading && linkContractOptions.length > 0 && (
                  <>Select a contract to link.</>
                )}
              </div>
            </DialogDescription>
          </DialogHeader>
          {linkContractLoading ? (
            <div className="py-2" aria-hidden />
          ) : linkContractOptions.length === 0 ? null : (
            <div className="grid gap-2 py-2">
              <Label>Contract</Label>
              <Select
                options={linkContractOptions.map((c) => ({ value: c.id, label: c.title }))}
                value={linkContractSelectedId}
                onChange={setLinkContractSelectedId}
                placeholder="Select contract…"
              />
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="secondary"
              onClick={() => {
                setLinkContractTarget(null);
                setLinkContractSelectedId('');
                setLinkContractOptions([]);
              }}
              disabled={vendorActionSaving}
            >
              Cancel
            </Button>
            <Button
              onClick={handleConfirmLinkContract}
              disabled={
                vendorActionSaving ||
                linkContractLoading ||
                !linkContractTarget ||
                linkContractOptions.length === 0 ||
                !linkContractSelectedId
              }
            >
              {vendorActionSaving ? 'Saving…' : 'Link contract'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editSource} onOpenChange={(open) => !open && setEditSource(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit vendor source</DialogTitle>
            <DialogDescription>
              {editSource ? (
                <>
                  Update pricing and logistics for <strong>{editSource.vendorName}</strong>. Price is per{' '}
                  <strong>{editSource.unit}</strong>. Set status to <strong>Active</strong> to re-enable an inactive source
                  instead of using Add source.
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          {editSource && (
            <div className="grid gap-4 py-2">
              <div className="grid gap-2">
                <Label htmlFor="vs-status">Source status</Label>
                <Select
                  options={[
                    { value: 'Active', label: 'Active' },
                    { value: 'Inactive', label: 'Inactive' },
                  ]}
                  value={formStatus}
                  onChange={(v) => setFormStatus(v === 'Inactive' ? 'Inactive' : 'Active')}
                  hidePlaceholderOption
                  placeholder="Status"
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="vs-price">Price (per {editSource.unit})</Label>
                <Input
                  id="vs-price"
                  type="number"
                  step="0.01"
                  min={0}
                  value={formPrice}
                  onChange={(e) => setFormPrice(e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="vs-lead">Lead time (days)</Label>
                <Input
                  id="vs-lead"
                  type="number"
                  step="1"
                  min={0}
                  value={formLeadDays}
                  onChange={(e) => setFormLeadDays(e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="vs-moq">Minimum order quantity</Label>
                <Input
                  id="vs-moq"
                  type="number"
                  step="0.01"
                  min={0}
                  value={formMoq}
                  onChange={(e) => setFormMoq(e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="vs-moq-unit">MOQ unit (optional)</Label>
                <Input
                  id="vs-moq-unit"
                  placeholder="e.g. kg, cases"
                  value={formMoqUnit}
                  onChange={(e) => setFormMoqUnit(e.target.value)}
                />
              </div>
            </div>
          )}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="secondary" onClick={() => setEditSource(null)} disabled={vendorActionSaving}>
              Cancel
            </Button>
            <Button onClick={handleSaveVendorSource} disabled={vendorActionSaving || !editSource}>
              {vendorActionSaving ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add vendor source</DialogTitle>
            <DialogDescription>
              Link a vendor to this ingredient. The new source is saved as <strong>Active</strong>. Each vendor can only
              appear once—if they’re already listed, use <strong>Edit</strong> on that card instead.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="grid gap-2">
              <Label>Vendor</Label>
              <Select
                options={vendorCatalog.map((v) => ({ value: v.id, label: v.name }))}
                value={createVendorId}
                onChange={setCreateVendorId}
                placeholder="Select vendor…"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="create-price">Price</Label>
              <Input
                id="create-price"
                type="number"
                step="0.01"
                min={0}
                value={createPrice}
                onChange={(e) => setCreatePrice(e.target.value)}
                placeholder="0.00"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="create-unit">Price unit</Label>
              <Input
                id="create-unit"
                value={createUnit}
                onChange={(e) => setCreateUnit(e.target.value)}
                placeholder="e.g. kg, lb"
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="create-lead">Lead time (days)</Label>
              <Input
                id="create-lead"
                type="number"
                step="1"
                min={0}
                value={createLeadDays}
                onChange={(e) => setCreateLeadDays(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="create-moq">Minimum order quantity</Label>
              <Input
                id="create-moq"
                type="number"
                step="0.01"
                min={0}
                value={createMoq}
                onChange={(e) => setCreateMoq(e.target.value)}
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="create-moq-unit">MOQ unit (optional)</Label>
              <Input
                id="create-moq-unit"
                placeholder="e.g. kg, cases"
                value={createMoqUnit}
                onChange={(e) => setCreateMoqUnit(e.target.value)}
              />
            </div>
            <label className="flex items-center gap-2 text-sm text-foreground cursor-pointer">
              <input
                type="checkbox"
                className="rounded border-border"
                checked={createPrimary}
                onChange={(e) => setCreatePrimary(e.target.checked)}
              />
              Primary vendor for this ingredient
            </label>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="secondary" onClick={() => setCreateOpen(false)} disabled={vendorActionSaving}>
              Cancel
            </Button>
            <Button onClick={handleCreateVendorSource} disabled={vendorActionSaving}>
              {vendorActionSaving ? 'Creating…' : 'Create'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deactivateSource}
        title="Deactivate vendor source?"
        message={
          deactivateSource
            ? `Mark "${deactivateSource.vendorName}" as inactive for this ingredient? The row stays in the database but will no longer count as an active source.`
            : ''
        }
        onConfirm={handleConfirmDeactivate}
        onCancel={() => setDeactivateSource(null)}
        variant="danger"
      />

      {tab === 'usage' && (
        usedInProducts.length === 0 ? (
          <Card className="p-12 text-center">
            <div className="flex items-center justify-center mb-3">
              <div className="w-12 h-12 rounded-full bg-muted-surface flex items-center justify-center">
                <Leaf className="w-6 h-6 text-muted-foreground" />
              </div>
            </div>
            <div className="text-foreground mb-1" style={{ fontSize: '0.9375rem', fontWeight: 500 }}>
              Not Used in Any Products
            </div>
            <div className="text-muted-foreground" style={{ fontSize: '0.875rem' }}>
              This ingredient is not currently used in any product formulations.
            </div>
          </Card>
        ) : (
          (() => {
            // Group products by vendor (independent BOM lines use "Independent")
            const groupedByVendor = usedInProducts.reduce((acc, item) => {
              const vname = item.vendor_name || 'Independent';
              if (!acc[vname]) acc[vname] = [];
              acc[vname].push(item);
              return acc;
            }, {} as Record<string, IngredientProductUsage[]>);

            return (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 gap-6">
                {Object.entries(groupedByVendor).map(([vendorName, products], idx) => (
                  <motion.div
                    key={vendorName}
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.05 }}
                  >
                    <Card className="p-5 flex flex-col h-full">
                      {/* Card Header - Ingredient and Vendor side by side */}
                      <div className="mb-4 pb-4 border-b border-border">
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex-1 min-w-0">
                            <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Ingredient</div>
                            <div className="text-foreground truncate" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
                              {ingredient.name}
                            </div>
                          </div>
                          <div className="w-px h-10 bg-border"></div>
                          <div className="flex-1 min-w-0">
                            <div className="text-muted-foreground text-right" style={{ fontSize: '0.6875rem' }}>Vendor</div>
                            <div className="text-foreground truncate text-right" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
                              {vendorName}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Product Usage Rows */}
                      <div className="space-y-3 flex-1">
                        <div className="text-muted-foreground mb-2" style={{ fontSize: '0.6875rem', fontWeight: 600 }}>
                          PRODUCTS ({products.length})
                        </div>
                        {products.map((product, pi) => (
                          <div key={`${product.product_id}-${pi}`} className="p-3 rounded-lg bg-background hover:bg-muted-surface transition-colors border border-border/50">
                            <div className="grid grid-cols-2 gap-2 mb-2">
                              <div>
                                <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Product Name</div>
                                <button
                                  onClick={() => navigate(`/products/${product.product_id}`)}
                                  className="text-foreground hover:text-primary transition-colors text-left truncate w-full"
                                  style={{ fontSize: '0.8125rem', fontWeight: 500 }}
                                >
                                  {product.product_name}
                                </button>
                              </div>
                              <div className="text-right">
                                <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Quantity</div>
                                <div className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>
                                  {product.quantity} {product.unit}
                                </div>
                              </div>
                            </div>
                            {/* <div className="grid grid-cols-2 gap-2"> */}
                              {/* <div>
                                <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>% of Formula</div>
                                <div className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>
                                  {product.percentage != null ? `${product.percentage}%` : '—'}
                                </div>
                              </div> */}
                              <div className="text-right">
                                <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Line cost</div>
                                <div className="text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>
                                  ${(product.cost ?? 0).toFixed(2)}
                                </div>
                              {/* </div> */}
                            </div>
                          </div>
                        ))}
                      </div>
                    </Card>
                  </motion.div>
                ))}
              </div>
            );
          })()
        )
      )}
    </div>
  );
}