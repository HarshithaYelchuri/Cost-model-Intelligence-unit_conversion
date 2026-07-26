import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router';
import { Plus, Leaf, TrendingUp, TrendingDown, Trash2, Edit, Check, X, Eye, FileText, Link2, Building2, Sparkles, AlertTriangle } from 'lucide-react';
import { FilterBar, DataTable, StatusBadge, Button, Select, Breadcrumbs, TabNav, ViewToggle, Card, ConfirmDialog, ExportCSVButton, RowActions } from '../components/ui-shared';
import {
  fetchIngredientsForList,
  fetchIngredientSummary,
  fetchAllVendorSources,
  fetchAllContractExtractedIngredients,
  linkExtractedToExistingApi,
  createNewFromExtractedApi,
  fetchUnmappedIngredientsApi,
  assignVendorToUnmappedApi,
  deleteIngredient,
  fetchVendors,
  fetchContractsWithExtractedMaterials,
  type IngredientSummaryResponse,
  type ContractWithExtractedMaterialsItem,
} from '../api/apiClient';
import type { Ingredient, ContractExtractedIngredient, IngredientVendorSource, UnmappedIngredient } from '../data/ingredients';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';

const SEED_INGREDIENT_CATEGORIES = [
  'Natural Extracts',
  'Fats & Oils',
  'Sweeteners',
  'Proteins',
  'Starches',
  'Fruit Products',
  'Acids',
  'Vitamins',
  'Essential Oils',
];

/** Default master category when creating a new ingredient from contract extraction (API requires a category). */
const DEFAULT_EXTRACTED_NEW_INGREDIENT_CATEGORY =
  SEED_INGREDIENT_CATEGORIES[0] ?? 'General';

function getMatchScoreColor(score: number): string {
  if (score >= 80) return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300';
  if (score >= 60) return 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300';
  return 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300';
}

function getMatchLabel(score: number): string {
  if (score >= 80) return 'Strong';
  if (score >= 60) return 'Moderate';
  return 'Weak';
}

function formatExtractedPriceLine(e: ContractExtractedIngredient): string {
  const p =
    e.extractedPrice != null && !Number.isNaN(e.extractedPrice)
      ? `$${e.extractedPrice.toFixed(2)}`
      : '—';
  const u = e.extractedUnit?.trim() || '—';
  const code = e.extractedCode?.trim();
  return code ? `${code} · ${p}/${u}` : `${p}/${u}`;
}

export function IngredientListPage() {
  const navigate = useNavigate();
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [unmappedIngredients, setUnmappedIngredients] = useState<UnmappedIngredient[]>([]);
  const [vendorsList, setVendorsList] = useState<any[]>([]);
  const [extractedItems, setExtractedItems] = useState<ContractExtractedIngredient[]>([]);
  const [vendorSources, setVendorSources] = useState<IngredientVendorSource[]>([]);
  const [tab, setTab] = useState<'ingredients' | 'extracted' | 'unmapped'>('ingredients');
  const [ingredientsViewMode, setIngredientsViewMode] = useState<'list' | 'card'>('list');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [vendorFilter, setVendorFilter] = useState('');
  const [extractedSearchValue, setExtractedSearchValue] = useState('');
  const [extractedStatusFilter, setExtractedStatusFilter] = useState('');
  const [extractedContractFilter, setExtractedContractFilter] = useState('');
  const [contractsWithExtractedLines, setContractsWithExtractedLines] = useState<
    ContractWithExtractedMaterialsItem[]
  >([]);
  const [deleteTarget, setDeleteTarget] = useState<Ingredient | null>(null);
  const [reconcileItem, setReconcileItem] = useState<ContractExtractedIngredient | null>(null);
  const [unmappedIngredientSelections, setUnmappedIngredientSelections] = useState<Record<string, string>>({});
  const [cardViewPage, setCardViewPage] = useState(1);
  const cardViewPageSize = 9; // 3x3 grid
  const [processing, setProcessing] = useState<string | null>(null);
  const [summary, setSummary] = useState<IngredientSummaryResponse | null>(null);
  /** Category chosen when creating a new ingredient from contract extraction (reconcile modal). */
  const [createNewFromExtractedCategory, setCreateNewFromExtractedCategory] = useState(
    DEFAULT_EXTRACTED_NEW_INGREDIENT_CATEGORY
  );

  const ingredientCategoryOptions = useMemo(() => {
    const fromDb = [...new Set(ingredients.map((i) => i.category?.trim()).filter(Boolean) as string[])];
    const merged = [...new Set([...SEED_INGREDIENT_CATEGORIES, ...fromDb])].sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' })
    );
    return merged.map((c) => ({ value: c, label: c }));
  }, [ingredients]);

  const fetchExtractedItems = useCallback(async () => {
    try {
      const items = await fetchAllContractExtractedIngredients({
        contractId: extractedContractFilter || undefined,
        status: extractedStatusFilter || undefined,
      });
      setExtractedItems(items);
    } catch {
      setExtractedItems([]);
    }
  }, [extractedContractFilter, extractedStatusFilter]);

  /** Avoid double-fetch on mount: `loadData` already loads extracted once. */
  const skipExtractedFilterEffectOnce = useRef(true);
  useEffect(() => {
    if (skipExtractedFilterEffectOnce.current) {
      skipExtractedFilterEffectOnce.current = false;
      return;
    }
    void fetchExtractedItems();
  }, [fetchExtractedItems]);

  useEffect(() => {
    if (reconcileItem) {
      setCreateNewFromExtractedCategory(DEFAULT_EXTRACTED_NEW_INGREDIENT_CATEGORY);
    }
  }, [reconcileItem?.id]);

  const resolveExtractedMatch = (
    item: ContractExtractedIngredient
  ): { id: string; name: string; code?: string } | null => {
    const id = item.matchedIngredientId?.trim();
    if (id) {
      const ing = ingredients.find((i) => i.id === id);
      if (ing) {
        return { id: ing.id, name: ing.name, code: ing.code };
      }
      return {
        id,
        name: item.matchedIngredientName?.trim() || item.extractedName,
      };
    }
    const n = item.matchedIngredientName?.trim();
    if (n) {
      const ing = ingredients.find((i) => i.name.trim().toLowerCase() === n.toLowerCase());
      if (ing) {
        return { id: ing.id, name: ing.name, code: ing.code };
      }
    }
    return null;
  };

  const loadData = () => {
    fetchIngredientsForList().then(setIngredients).catch(() => setIngredients([]));
    fetchAllVendorSources().then(setVendorSources).catch(() => setVendorSources([]));
    void fetchExtractedItems();
    fetchUnmappedIngredientsApi().then(setUnmappedIngredients).catch(() => setUnmappedIngredients([]));
    fetchVendors().then(setVendorsList).catch(() => setVendorsList([]));
    fetchIngredientSummary().then(setSummary).catch(() => setSummary(null));
    fetchContractsWithExtractedMaterials()
      .then(setContractsWithExtractedLines)
      .catch(() => setContractsWithExtractedLines([]));
  };

  useEffect(() => {
    loadData();
  }, []);

  const vendors = [...new Set(ingredients.map(i => i.vendor))];

  // Get vendor source count per ingredient
  const vendorCountMap = vendorSources.reduce<Record<string, number>>((acc, vs) => {
    acc[vs.ingredientId] = (acc[vs.ingredientId] || 0) + 1;
    return acc;
  }, {});

  const filtered = ingredients.filter(i => {
    const matchesSearch = i.name.toLowerCase().includes(search.toLowerCase()) || i.code.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = !statusFilter || i.status === statusFilter;
    const matchesVendor = !vendorFilter || i.vendor === vendorFilter;
    return matchesSearch && matchesStatus && matchesVendor;
  });

  // Build active filters array for ingredients tab
  const activeFilters = [];
  if (statusFilter) {
    activeFilters.push({
      label: 'Status',
      value: statusFilter,
      onClear: () => setStatusFilter(''),
    });
  }
  if (vendorFilter) {
    activeFilters.push({
      label: 'Vendor',
      value: vendorFilter,
      onClear: () => setVendorFilter(''),
    });
  }

  const clearAllFilters = () => {
    setStatusFilter('');
    setVendorFilter('');
  };

  // Build active filters for extracted ingredients tab
  const activeExtractedFilters = [];
  if (extractedStatusFilter) {
    activeExtractedFilters.push({
      label: 'Status',
      value: extractedStatusFilter,
      onClear: () => setExtractedStatusFilter(''),
    });
  }
  if (extractedContractFilter) {
    const c = contractsWithExtractedLines.find((x) => x.id === extractedContractFilter);
    activeExtractedFilters.push({
      label: 'Contract',
      value: c?.title ?? extractedContractFilter,
      onClear: () => setExtractedContractFilter(''),
    });
  }

  const clearAllExtractedFilters = () => {
    setExtractedStatusFilter('');
    setExtractedContractFilter('');
  };

  const contractFilterOptions = useMemo(() => {
    return [...contractsWithExtractedLines]
      .sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }))
      .map((c) => ({
        value: c.id,
        label: c.vendor_name ? `${c.title} · ${c.vendor_name}` : c.title,
      }));
  }, [contractsWithExtractedLines]);

  useEffect(() => {
    if (!extractedContractFilter) return;
    if (!contractsWithExtractedLines.some((x) => x.id === extractedContractFilter)) {
      setExtractedContractFilter('');
    }
  }, [contractsWithExtractedLines, extractedContractFilter]);

  /** Pending + suggested master match — user must choose link vs create new (modal on row click). */
  const hasNameMatchConflict = (e: ContractExtractedIngredient) =>
    e.status === 'Pending Review' &&
    Boolean(
      (e.matchedIngredientId && String(e.matchedIngredientId).trim()) ||
        (e.matchedIngredientName && e.matchedIngredientName.trim())
    );

  /** Status (and contract) are applied server-side; search is client-side on the loaded page. */
  const filteredExtracted = extractedItems.filter((e) => {
    const q = extractedSearchValue.trim().toLowerCase();
    const matchesSearch =
      !q ||
      e.extractedName.toLowerCase().includes(q) ||
      e.vendorName.toLowerCase().includes(q) ||
      e.contractTitle.toLowerCase().includes(q);
    return matchesSearch;
  });

  const handleDelete = async () => {
    if (deleteTarget) {
      try {
        await deleteIngredient(deleteTarget.id);
        setIngredients(prev => prev.filter(i => i.id !== deleteTarget.id));
        setDeleteTarget(null);
        loadData();
      } catch {
        toast.error('Failed to delete ingredient');
      }
    }
  };

  // Unmapped Ingredient Actions
  const handleAssignVendorToUnmapped = async (unmappedId: string) => {
    const selectedVendorName = unmappedIngredientSelections[unmappedId];
    if (!selectedVendorName) {
      toast.error('Please select a vendor first');
      return;
    }
    const vendorRow = vendorsList.find((v) => v.name === selectedVendorName);
    if (!vendorRow) {
      toast.error('Vendor not found');
      return;
    }
    const row = unmappedIngredients.find((u) => u.id === unmappedId);
    try {
      await assignVendorToUnmappedApi(unmappedId, vendorRow.id, row?.ingredientId ?? undefined);
      setUnmappedIngredientSelections((prev) => {
        const next = { ...prev };
        delete next[unmappedId];
        return next;
      });
      toast.success('Vendor successfully mapped to unmapped ingredient');
      loadData();
    } catch {
      toast.error('Failed to assign vendor');
    }
  };

  const handleCancelMappingUnmappedIngredient = (unmappedId: string) => {
    setUnmappedIngredientSelections(prev => {
      const next = { ...prev };
      delete next[unmappedId];
      return next;
    });
  };

  // Contract Extracted Actions
  const handleLinkToExisting = async (item: ContractExtractedIngredient) => {
    const match = resolveExtractedMatch(item);
    if (!match) {
      toast.error('No suggested ingredient is available to link for this line.');
      return;
    }
    setProcessing(item.id);
    try {
      await linkExtractedToExistingApi(item.id, match.id);
      toast.success(`Linked to "${match.name}".`);
      loadData();
      setReconcileItem(null);
    } catch {
      toast.error('Failed to link ingredient');
    } finally {
      setProcessing(null);
    }
  };

  const handleCreateNew = async (item: ContractExtractedIngredient) => {
    const cat = createNewFromExtractedCategory.trim();
    if (!cat) {
      toast.error('Please choose a category for the new ingredient.');
      return;
    }
    setProcessing(item.id);
    try {
      await createNewFromExtractedApi(item.id, { category: cat });
      toast.success(`Added "${item.extractedName}" to your list with a new product code.`);
      loadData();
      setReconcileItem(null);
    } catch {
      toast.error('Failed to create ingredient');
    } finally {
      setProcessing(null);
    }
  };

  const columns = [
    { key: 'name', label: 'Raw Material', sortable: true, render: (i: Ingredient) => (
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg bg-muted border border-border flex items-center justify-center shrink-0"><Leaf className="w-4 h-4 text-primary" /></div>
        <div>
          <div className="text-foreground" style={{ fontWeight: 500 }}>
            {i.name}
          </div>
          <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>{i.code}</div>
        </div>
      </div>
    )},
    { key: 'category', label: 'Category', sortable: true },
    { key: 'currentPrice', label: 'Price', sortable: true, render: (i: Ingredient) => <span className="text-foreground" style={{ fontWeight: 500 }}>${i.currentPrice.toFixed(2)}/{i.unit}</span> },
    { key: 'priceChange', label: 'Change', sortable: true, render: (i: Ingredient) => (
      <div className="flex items-center gap-1">
        {i.priceChange >= 0 ? <TrendingUp className="w-3.5 h-3.5 text-red-500" /> : <TrendingDown className="w-3.5 h-3.5 text-emerald-500" />}
        <span className={i.priceChange >= 0 ? 'text-red-600' : 'text-emerald-600'} style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{i.priceChange >= 0 ? '+' : ''}{i.priceChange.toFixed(2)}%</span>
      </div>
    )},
    { key: 'vendor', label: 'Vendor(s)', render: (i: Ingredient) => {
      const count = vendorCountMap[i.id] || 0;
      return (
        <div className="flex items-center gap-2">
          <span className="text-foreground" style={{ fontSize: '0.8125rem' }}>{i.vendor}</span>
          {count > 1 && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800" style={{ fontSize: '0.6rem', fontWeight: 600 }}>
              <Building2 className="w-2.5 h-2.5" />
              +{count - 1}
            </span>
          )}
        </div>
      );
    }},
    { key: 'status', label: 'Status', render: (i: Ingredient) => <StatusBadge status={i.status} /> },
    { key: 'actions', label: 'Actions', width: '60px', render: (i: Ingredient) => (
      <RowActions actions={[
        { label: 'View Details', icon: <Eye className="w-4 h-4" />, onClick: () => navigate(`/ingredients/${i.id}`) },
        { label: 'Edit', icon: <Edit className="w-4 h-4" />, onClick: () => navigate(`/ingredients/${i.id}/edit`) },
        { label: 'Delete', icon: <Trash2 className="w-4 h-4" />, onClick: () => setDeleteTarget(i), variant: 'danger' },
      ]} />
    )},
  ];

  // Unmapped Ingredients Table Columns
  const unmappedIngredientsColumns = [
    { 
      key: 'name', 
      label: 'Ingredient Name', 
      sortable: true,
      width: '40%',
      render: (u: UnmappedIngredient) => (
        <div>
          <div className="text-foreground" style={{ fontWeight: 500 }}>{u.name}</div>
          <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>{u.code} · {u.category}</div>
        </div>
      )
    },
    { 
      key: 'vendor', 
      label: 'Vendor Match',
      width: '320px',
      render: (u: UnmappedIngredient) => (
        <div style={{ maxWidth: '300px' }}>
          <Select
            options={vendorsList.map(s => ({ value: s.name, label: s.name }))}
            value={unmappedIngredientSelections[u.id] || ''}
            onChange={(value) => setUnmappedIngredientSelections(prev => ({ ...prev, [u.id]: value }))}
            placeholder="Select Vendor"
          />
        </div>
      )
    },
    { 
      key: 'actions', 
      label: 'Actions',
      width: '60px',
      render: (u: UnmappedIngredient) => (
        <RowActions actions={[
          { 
            label: 'Proceed', 
            icon: <Check className="w-4 h-4" />, 
            onClick: () => handleAssignVendorToUnmapped(u.id),
          },
          { 
            label: 'Cancel', 
            icon: <X className="w-4 h-4" />, 
            onClick: () => handleCancelMappingUnmappedIngredient(u.id)
          },
        ]} />
      )
    },
  ];

  // Contract Extracted columns
  const extractedColumns = [
    {
      key: 'extractedName',
      label: 'Extracted Raw Material',
      sortable: true,
      render: (e: ContractExtractedIngredient) => (
        <div className="flex items-center gap-3">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
              e.status === 'Linked' || e.status === 'Created New'
                ? 'bg-emerald-50 dark:bg-emerald-900/20'
                : 'bg-indigo-50 dark:bg-indigo-900/20'
            }`}
          >
            {e.status === 'Linked' || e.status === 'Created New' ? (
              <Link2 className="w-4 h-4 text-emerald-600" />
            ) : (
              <Sparkles className="w-4 h-4 text-indigo-600" />
            )}
          </div>
          <div>
            <div className="text-foreground" style={{ fontWeight: 500 }}>{e.extractedName}</div>
            <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>
              {formatExtractedPriceLine(e)}
            </div>
          </div>
        </div>
      )
    },
    {
      key: 'contractTitle',
      label: 'Source Contract',
      render: (e: ContractExtractedIngredient) => (
        <div>
          
          <button
            onClick={(ev) => { ev.stopPropagation(); navigate(`/contracts/${e.contractId}`); }}
            className="text-muted-foreground hover:text-primary transition-colors"
            style={{ fontSize: '0.6875rem' }}
          >
            {e.contractTitle}
          </button>
        </div>
      )
    },
    {
      key: 'matchScore',
      label: 'Match',
      sortable: true,
      width: '160px',
      render: (e: ContractExtractedIngredient) =>
        e.status === 'Pending Review' ? (
          e.matchedIngredientName ? (
            <div className="space-y-1">
              <span className="text-foreground truncate block" style={{ fontSize: '0.8125rem', maxWidth: '200px' }}>
                {e.matchedIngredientName}
              </span>
              {hasNameMatchConflict(e) && (
                <span className="inline-block px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-900/25 text-amber-800 dark:text-amber-200 border border-amber-200/80 dark:border-amber-800/50" style={{ fontSize: '0.625rem', fontWeight: 600 }}>
                  Exact name match — link or create new
                </span>
              )}
            </div>
          ) : (
            <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>
              —
            </span>
          )
        ) : e.matchedIngredientName ? (
          <div className="flex flex-col gap-1">
            <span className="text-muted-foreground truncate" style={{ fontSize: '0.6875rem', maxWidth: '160px' }}>
              {e.matchedIngredientName}
            </span>
          </div>
        ) : (
          <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>
            —
          </span>
        ),
    },
    {
      key: 'status',
      label: 'Status',
      width: '120px',
      render: (e: ContractExtractedIngredient) => <StatusBadge status={e.status} />
    },
  ];

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <Breadcrumbs items={[{ label: 'Raw Materials' }]} />
        <Button onClick={() => navigate('/ingredients/new')}><Plus className="w-4 h-4" /> Add Raw Material</Button>
      </div>
      
      {/* Tabs with View Toggle on the right */}
      <TabNav 
        tabs={[
          { key: 'ingredients', label: 'Master Raw Materials', count: summary?.master_ingredient_count ?? ingredients.length }, 
          {
            key: 'extracted',
            label: 'Contract Extracted',
            count: summary?.extracted_total_count ?? extractedItems.length,
          },
          { key: 'unmapped', label: 'Unmapped Raw Materials', count: summary?.unmapped_count ?? unmappedIngredients.length }, 
        ]} 
        activeTab={tab} 
        onChange={setTab}
      />

      {tab === 'ingredients' && (
        <>
          <FilterBar
            searchValue={search}
            onSearchChange={setSearch}
            placeholder="Search ingredients by name, code, or vendor..."
            totalCount={ingredients.length}
            filteredCount={filtered.length}
            entityName="ingredients"
            filters={
              <div className="flex items-center gap-2 flex-wrap">
                <Select options={[{ value: 'Available', label: 'Available' }, { value: 'Limited', label: 'Limited' }, { value: 'Unavailable', label: 'Unavailable' }]} value={statusFilter} onChange={setStatusFilter} placeholder="All Statuses" />
                <Select options={vendors.map(s => ({ value: s, label: s }))} value={vendorFilter} onChange={setVendorFilter} placeholder="All Vendors" />
              </div>
            }
            rightContent={<ViewToggle mode={ingredientsViewMode} onChange={setIngredientsViewMode} />}
            activeFilters={activeFilters}
            onClearAll={clearAllFilters}
          />
          <div style={{ minHeight: 'calc(100vh - 400px)' }}>
            {ingredientsViewMode === 'list' ? (
              <DataTable columns={columns} data={filtered} onRowClick={(i) => navigate(`/ingredients/${i.id}`)} pageSize={10} />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filtered.map((ing, idx) => {
                  const vCount = vendorCountMap[ing.id] || 0;
                  return (
                    <motion.div key={ing.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: idx * 0.03 }}>
                      <Card className="p-5 hover:shadow-lg transition-all group relative cursor-pointer" onClick={() => navigate(`/ingredients/${ing.id}`)}>
                        <div className="flex items-start justify-between mb-3">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-lg bg-muted border border-border flex items-center justify-center">
                              <Leaf className="w-5 h-5 text-emerald-600" />
                            </div>
                            <div>
                              <div className="text-foreground hover:text-primary transition-colors" style={{ fontWeight: 500, fontSize: '0.875rem' }}>{ing.name}</div>
                              <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>{ing.code} · {ing.category}</div>
                            </div>
                          </div>
                          <StatusBadge status={ing.status} />
                        </div>
                        {/* Multi-vendor indicator */}
                        {vCount > 1 && (
                          <div className="flex items-center gap-1.5 mb-3 px-2.5 py-1.5 rounded-lg bg-indigo-50/60 dark:bg-indigo-900/10 border border-indigo-100 dark:border-indigo-800/30">
                            <Building2 className="w-3.5 h-3.5 text-indigo-500" />
                            <span className="text-indigo-600 dark:text-indigo-400" style={{ fontSize: '0.6875rem', fontWeight: 500 }}>
                              {vCount} vendor sources
                            </span>
                          </div>
                        )}
                        <div className="flex items-center justify-between pt-3 border-t border-border">
                          <div>
                            <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Price</span>
                            <div className="text-foreground" style={{ fontWeight: 600 }}>${ing.currentPrice.toFixed(2)}/{ing.unit}</div>
                          </div>
                          <div className="text-center">
                            <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Change</span>
                            <div className={`flex items-center gap-1 ${ing.priceChange >= 0 ? 'text-red-600' : 'text-emerald-600'}`} style={{ fontWeight: 600 }}>
                              {ing.priceChange >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                              {ing.priceChange >= 0 ? '+' : ''}{ing.priceChange.toFixed(1)}%
                            </div>
                          </div>
                        </div>
                        <div className="absolute top-3 right-3 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button
                            onClick={(e) => { e.stopPropagation(); navigate(`/ingredients/${ing.id}/edit`); }}
                            className="p-1.5 rounded-lg text-muted-foreground hover:text-primary hover:bg-primary-light transition-all"
                          >
                            <Edit className="w-4 h-4" />
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); setDeleteTarget(ing); }}
                            className="p-1.5 rounded-lg text-muted-foreground hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 transition-all"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </Card>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {tab === 'extracted' && (
        <>
          {/* Summary cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
            {[
              { label: 'Linked', count: extractedItems.filter(e => e.status === 'Linked').length, color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-900/20 dark:text-emerald-400' },
              { label: 'Created New', count: extractedItems.filter(e => e.status === 'Created New').length, color: 'text-blue-600 bg-blue-50 dark:bg-blue-900/20 dark:text-blue-400' },
            ].map(s => (
              <Card key={s.label} className="p-4">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground" style={{ fontSize: '0.75rem' }}>{s.label}</span>
                  <span className={`px-2 py-0.5 rounded-full ${s.color}`} style={{ fontSize: '0.6875rem', fontWeight: 600 }}>
                    {s.count}
                  </span>
                </div>
              </Card>
            ))}
          </div>

          <FilterBar
            searchValue={extractedSearchValue}
            onSearchChange={setExtractedSearchValue}
            placeholder="Search extracted ingredients by name, vendor, or contract..."
            totalCount={extractedItems.length}
            filteredCount={filteredExtracted.length}
            entityName="extracted ingredients"
            filters={
              <div className="flex items-center gap-2 flex-wrap">
                <Select
                  options={contractFilterOptions}
                  value={extractedContractFilter}
                  onChange={setExtractedContractFilter}
                  placeholder="All contracts"
                />
                <Select
                  options={[
                    { value: 'Linked', label: 'Linked' },
                    { value: 'Created New', label: 'Created New' },
                  ]}
                  value={extractedStatusFilter}
                  onChange={setExtractedStatusFilter}
                  placeholder="All Statuses"
                />
              </div>
            }
            activeFilters={activeExtractedFilters}
            onClearAll={clearAllExtractedFilters}
          />
          <DataTable
            columns={extractedColumns}
            data={filteredExtracted}
            onRowClick={(e) => {
              if (e.status === 'Pending Review') setReconcileItem(e);
            }}
            pageSize={10}
          />
        </>
      )}

      {tab === 'unmapped' && (
        <div style={{ minHeight: 'calc(100vh - 400px)' }}>
          {unmappedIngredients.length === 0 ? (
            <Card className="p-12 text-center">
              <div className="text-muted-foreground" style={{ fontSize: '0.875rem' }}>
                All ingredients have vendors assigned. No unmapped ingredients pending.
              </div>
            </Card>
          ) : (
            <DataTable columns={unmappedIngredientsColumns} data={unmappedIngredients} pageSize={10} />
          )}
        </div>
      )}

      <AnimatePresence>
        {reconcileItem && (() => {
          const suggested = resolveExtractedMatch(reconcileItem);
          const hasSuggestedMatch = Boolean(suggested);
          return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center">
            <div className="fixed inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setReconcileItem(null)} />
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="relative bg-popover rounded-xl shadow-2xl border border-border max-w-lg w-full mx-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="p-5 border-b border-border">
                <div className="flex items-center gap-3 mb-1">
                  <div className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-900/20">
                    <Sparkles className="w-5 h-5 text-indigo-500" />
                  </div>
                  <div>
                    <h3 className="text-foreground" style={{ fontWeight: 600 }}>Add this to your ingredients</h3>
                  </div>
                </div>
              </div>

              <div className="p-5">
                <div className="rounded-lg border border-border overflow-hidden mb-4">
                  <div className="px-4 py-2.5 bg-muted/50 border-b border-border">
                    <span className="text-muted-foreground" style={{ fontSize: '0.6875rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>From your {reconcileItem.contractTitle}</span>
                  </div>
                  <div className="p-4 space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Name</span>
                        <div className="text-foreground" style={{ fontWeight: 500, fontSize: '0.8125rem' }}>{reconcileItem.extractedName}</div>
                      </div>
                      <div>
                        <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Code on contract</span>
                        <div className="text-foreground" style={{ fontWeight: 500, fontSize: '0.8125rem' }}>
                          {reconcileItem.extractedCode?.trim() || '—'}
                        </div>
                      </div>
                      <div>
                        <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Price</span>
                        <div className="text-foreground" style={{ fontWeight: 500, fontSize: '0.8125rem' }}>
                          {reconcileItem.extractedPrice != null && !Number.isNaN(reconcileItem.extractedPrice)
                            ? `$${reconcileItem.extractedPrice.toFixed(2)}`
                            : '—'}
                          /{reconcileItem.extractedUnit?.trim() || '—'}
                        </div>
                      </div>
                      <div>
                        <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Vendor</span>
                        <div className="text-foreground" style={{ fontWeight: 500, fontSize: '0.8125rem' }}>{reconcileItem.vendorName}</div>
                      </div>
                    </div>
                  </div>
                </div>

                {reconcileItem.matchedIngredientId ? (
                  <div className="rounded-lg border border-border overflow-hidden mb-4">
                    <div className="px-4 py-2.5 bg-muted/50 border-b border-border flex items-center justify-between">
                      <span className="text-muted-foreground" style={{ fontSize: '0.6875rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Potential Match Found</span>
                      <span className={`px-2 py-0.5 rounded-full ${getMatchScoreColor(reconcileItem.matchScore)}`} style={{ fontSize: '0.6875rem', fontWeight: 600 }}>
                        {reconcileItem.matchScore}% · {getMatchLabel(reconcileItem.matchScore)}
                      </span>
                    </div>
                    <div className="p-4">
                      <div className="flex items-center gap-3 mb-3">
                        <div className="w-10 h-10 rounded-lg bg-muted border border-border flex items-center justify-center">
                          <Leaf className="w-5 h-5 text-primary" />
                        </div>
                        <div>
                          <div className="text-foreground" style={{ fontWeight: 500 }}>{reconcileItem.matchedIngredientName}</div>
                          <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Existing in master list</div>
                        </div>
                      </div>

                      {(() => {
                        const existing = ingredients.find(i => i.id === reconcileItem.matchedIngredientId);
                        if (!existing) return null;
                        const priceDiff = reconcileItem.extractedPrice - existing.currentPrice;
                        const priceDiffPct = ((priceDiff / existing.currentPrice) * 100).toFixed(1);
                        return (
                          <div className="space-y-2 mt-3 pt-3 border-t border-border">
                            <div className="flex items-center justify-between" style={{ fontSize: '0.8125rem' }}>
                              <span className="text-muted-foreground">Current Price</span>
                              <span className="text-foreground" style={{ fontWeight: 500 }}>${existing.currentPrice.toFixed(2)}/{existing.unit}</span>
                            </div>
                            <div className="flex items-center justify-between" style={{ fontSize: '0.8125rem' }}>
                              <span className="text-muted-foreground">Extracted Price</span>
                              <span className="text-foreground" style={{ fontWeight: 500 }}>${reconcileItem.extractedPrice.toFixed(2)}/{reconcileItem.extractedUnit}</span>
                            </div>
                            <div className="flex items-center justify-between" style={{ fontSize: '0.8125rem' }}>
                              <span className="text-muted-foreground">Difference</span>
                              <span className={`${priceDiff > 0 ? 'text-red-600' : priceDiff < 0 ? 'text-emerald-600' : 'text-foreground'}`} style={{ fontWeight: 600 }}>
                                {priceDiff > 0 ? '+' : ''}{priceDiffPct}% (${priceDiff > 0 ? '+' : ''}{priceDiff.toFixed(2)})
                              </span>
                            </div>
                            {reconcileItem.matchScore < 80 && (
                              <div className="flex items-start gap-2 mt-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800/30">
                                <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                                <span className="text-amber-700 dark:text-amber-400" style={{ fontSize: '0.75rem' }}>
                                  Low match confidence. The extracted ingredient may be a different variant or grade. Review carefully before linking.
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                ) : hasSuggestedMatch && suggested ? (
                  <div className="mb-4">
                    <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Suggested master ingredient</span>
                    <div className="text-foreground mt-0.5" style={{ fontWeight: 500, fontSize: '0.875rem' }}>
                      {suggested.name}
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-col gap-2">
                  {hasSuggestedMatch && (
                    <button
                      type="button"
                      onClick={() => handleLinkToExisting(reconcileItem)}
                      disabled={processing === reconcileItem.id}
                      className="w-full py-3 px-4 rounded-lg border border-emerald-200 dark:border-emerald-800/40 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/40 transition-colors disabled:opacity-50 disabled:pointer-events-none"
                      style={{ fontSize: '0.875rem', fontWeight: 600 }}
                    >
                      Link to existing ingredient
                    </button>
                  )}

                  <div className="rounded-lg border border-border p-3 mb-2 space-y-2">
                    <span className="text-muted-foreground" style={{ fontSize: '0.6875rem', fontWeight: 600 }}>
                      Category for new ingredient
                    </span>
                    <Select
                      options={ingredientCategoryOptions}
                      value={createNewFromExtractedCategory}
                      onChange={setCreateNewFromExtractedCategory}
                      placeholder="Choose category"
                      hidePlaceholderOption
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCreateNew(reconcileItem)}
                    disabled={processing === reconcileItem.id || !createNewFromExtractedCategory.trim()}
                    className="w-full py-3 px-4 rounded-lg border border-indigo-200 dark:border-indigo-800/40 bg-indigo-50/60 dark:bg-indigo-950/30 text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100/80 dark:hover:bg-indigo-900/40 transition-colors disabled:opacity-50 disabled:pointer-events-none"
                    style={{ fontSize: '0.875rem', fontWeight: 600 }}
                  >
                    Create a new ingredient
                  </button>
                </div>
              </div>

              <div className="px-5 py-3 border-t border-border flex justify-end">
                <Button variant="ghost" size="sm" onClick={() => setReconcileItem(null)}>Close</Button>
              </div>
            </motion.div>
          </div>
          );
        })()}
      </AnimatePresence>

      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete Ingredient"
        message={`Are you sure you want to remove "${deleteTarget?.name}"? This action cannot be undone.`}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
        variant="danger"
      />
    </div>
  );
}