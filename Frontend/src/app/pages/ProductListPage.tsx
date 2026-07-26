import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router';
import { Plus, Package, Eye, Edit, Building2, ChevronDown, Loader2, Trash2 } from 'lucide-react';
import { PageHeader, FilterBar, DataTable, StatusBadge, Button, Select, Breadcrumbs, ViewToggle, Card, ExportCSVButton, RowActions } from '../components/ui-shared';
import { fetchProductsPage, fetchProductVendorsAggregated, deleteProduct, type ProductListItem } from '../services/productService';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';

const PAGE_SIZE = 10;
const CATEGORY_OPTIONS = ['Extracts', 'Cocoa Products', 'Sweeteners', 'Proteins', 'Starches', 'Flavors', 'Acids', 'Vitamins', 'Essential Oils'];

/** Map API sort field to table column key for display */
function tableSortKey(apiSortBy: string): string {
  if (apiSortBy === 'unit_cost') return 'unitCost';
  if (apiSortBy === 'ingredient_count') return 'ingredientCount';
  return apiSortBy;
}
function apiSortBy(tableKey: string): string {
  if (tableKey === 'unitCost') return 'unit_cost';
  if (tableKey === 'ingredientCount') return 'ingredient_count';
  return tableKey;
}

/** Map API item to table row shape */
function mapItem(row: ProductListItem) {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    category: row.category,
    vendor: row.primary_vendor_name ?? '',
    status: row.status,
    unitCost: row.unit_cost ?? 0,
    margin: row.margin ?? 0,
    ingredientCount: row.ingredient_count,
    vendors: undefined as undefined | Array<{ name: string; id: string }>,
  };
}

export function ProductListPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<ReturnType<typeof mapItem>[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [sortBy, setSortBy] = useState('name');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [viewMode, setViewMode] = useState<'list' | 'card'>('list');
  const [expandedVendors, setExpandedVendors] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput), 300);
    return () => clearTimeout(t);
  }, [searchInput]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchProductsPage({
        page,
        page_size: PAGE_SIZE,
        search: search || undefined,
        status: statusFilter || undefined,
        category: categoryFilter || undefined,
        sort_by: sortBy,
        sort_order: sortOrder,
      });
      const vendorResults = await Promise.allSettled(
        res.items.map((row) => fetchProductVendorsAggregated(row.id))
      );
      const merged = res.items.map((row, i) => {
        const base = mapItem(row);
        const r = vendorResults[i];
        if (r.status === 'fulfilled' && r.value.length > 1) {
          return {
            ...base,
            vendors: r.value.map((v) => ({ id: v.vendor_id, name: v.vendor_name ?? '' })),
          };
        }
        return base;
      });
      setItems(merged);
      setTotal(res.total);
      setTotalPages(res.total_pages);
    } catch {
      setItems([]);
      setTotal(0);
      setTotalPages(0);
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, categoryFilter, sortBy, sortOrder]);

  useEffect(() => { load(); }, [load]);

  const handleSort = useCallback((key: string, order: 'asc' | 'desc') => {
    setSortBy(apiSortBy(key));
    setSortOrder(order);
    setPage(1);
  }, []);

  const activeFilters: Array<{ label: string; value: string; onClear: () => void }> = [
    ...(statusFilter ? [{ label: 'Status', value: statusFilter, onClear: () => setStatusFilter('') }] : []),
    ...(categoryFilter ? [{ label: 'Category', value: categoryFilter, onClear: () => setCategoryFilter('') }] : []),
  ];
  const clearAllFilters = () => {
    setStatusFilter('');
    setCategoryFilter('');
    setPage(1);
  };

  type TableRow = ReturnType<typeof mapItem>;
  const columns = [
    { key: 'name', label: 'Product', sortable: true, render: (p: TableRow) => (
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg bg-muted border border-border flex items-center justify-center shrink-0"><Package className="w-4 h-4 text-primary" /></div>
        <div><div className="text-foreground" style={{ fontWeight: 500 }}>{p.name}</div><div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>{p.sku}</div></div>
      </div>
    )},
    { key: 'category', label: 'Category', sortable: true },
    { 
      key: 'vendor', 
      label: 'Vendor',
      render: (p: TableRow) => {
        const hasMultipleVendors = (p.vendors?.length ?? 0) > 1;
        const isExpanded = expandedVendors[p.id];
        
        if (!hasMultipleVendors) {
          return <span className="text-foreground" style={{ fontSize: '0.8125rem' }}>{p.vendor}</span>;
        }
        
        return (
          <div className="relative">
            <div className="flex items-center gap-2">
              <span className="text-foreground" style={{ fontSize: '0.8125rem' }}>{p.vendor}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setExpandedVendors(prev => ({ ...prev, [p.id]: !prev[p.id] }));
                }}
                className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/30 transition-colors"
                style={{ fontSize: '0.6875rem', fontWeight: 600 }}
              >
                <Building2 className="w-3 h-3" />
                +{(p.vendors?.length ?? 1) - 1}
                <ChevronDown className={`w-3 h-3 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
              </button>
            </div>
            
            <AnimatePresence>
              {isExpanded && (
                <motion.div
                  initial={{ opacity: 0, y: -10, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -10, scale: 0.95 }}
                  transition={{ duration: 0.2 }}
                  className="absolute top-full left-0 mt-2 z-50 bg-popover border border-border rounded-lg shadow-lg p-3 min-w-[240px]"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="text-muted-foreground mb-2" style={{ fontSize: '0.6875rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    All Vendors ({p.vendors?.length ?? 0})
                  </div>
                  <div className="space-y-2">
                    {(p.vendors ?? []).map((vendor, idx) => (
                      <div 
                        key={vendor.id}
                        className="flex items-center gap-2 p-2 rounded-lg bg-muted/50 hover:bg-muted transition-colors"
                      >
                        <div className="w-6 h-6 rounded bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center shrink-0">
                          <Building2 className="w-3.5 h-3.5 text-indigo-600" />
                        </div>
                        <div className="flex-1">
                          <div className="text-foreground" style={{ fontSize: '0.75rem', fontWeight: 500 }}>
                            {vendor.name}
                          </div>
                          {idx === 0 && (
                            <div className="text-indigo-600 dark:text-indigo-400" style={{ fontSize: '0.625rem' }}>
                              Primary
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      }
    },
    { key: 'status', label: 'Status', render: (p: TableRow) => <StatusBadge status={p.status} /> },
    { key: 'unitCost', label: 'Unit Cost', sortable: true, render: (p: TableRow) => <span className="text-foreground" style={{ fontWeight: 500 }}>${p.unitCost.toFixed(2)}</span> },
    { key: 'margin', label: 'Margin', sortable: true, render: (p: TableRow) => <span className="text-emerald-600" style={{ fontWeight: 500 }}>{p.margin}%</span> },
    { key: 'ingredientCount', label: 'Raw Materials' },
    { key: 'actions', label: 'Actions', width: '60px', render: (p: TableRow) => (
      <RowActions actions={[
        { label: 'View Details', icon: <Eye className="w-4 h-4" />, onClick: () => navigate(`/products/${p.id}`) },
        { label: 'Edit Product', icon: <Edit className="w-4 h-4" />, onClick: () => navigate(`/products/${p.id}/edit`) },
        {
          label: 'Delete Product',
          icon: <Trash2 className="w-4 h-4" />,
          onClick: async () => {
            if (!window.confirm(`Delete product "${p.name}"? This cannot be undone.`)) return;
            try {
              await deleteProduct(p.id);
              toast.success('Product deleted');
              load();
            } catch (e) {
              toast.error(e instanceof Error ? e.message : 'Failed to delete product');
            }
          },
        },
      ]} />
    )},
  ];

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <Breadcrumbs items={[{ label: 'Products' }]} />
        <div className="flex items-center gap-2">
          <ExportCSVButton
            data={items}
            columns={[
              { key: 'name', label: 'Product' },
              { key: 'sku', label: 'SKU' },
              { key: 'category', label: 'Category' },
              { key: 'vendor', label: 'Vendor' },
              { key: 'status', label: 'Status' },
              { key: 'unitCost', label: 'Unit Cost' },
              { key: 'margin', label: 'Margin' },
            ]}
            filename="products"
          />
          <Button onClick={() => navigate('/products/new')}><Plus className="w-4 h-4" /> Add Product</Button>
        </div>
      </div>
      <FilterBar
        searchValue={searchInput}
        onSearchChange={(v) => { setSearchInput(v); setPage(1); }}
        placeholder="Search products by name, SKU, or vendor..."
        totalCount={total}
        filteredCount={total}
        entityName="products"
        filters={
          <div className="flex items-center gap-2">
            <Select options={[{ value: 'Active', label: 'Active' }, { value: 'Discontinued', label: 'Discontinued' }, { value: 'Draft', label: 'Draft' }]} value={statusFilter} onChange={(v) => { setStatusFilter(v); setPage(1); }} placeholder="All Statuses" />
            <Select options={CATEGORY_OPTIONS.map(c => ({ value: c, label: c }))} value={categoryFilter} onChange={(v) => { setCategoryFilter(v); setPage(1); }} placeholder="All Categories" />
          </div>
        }
        rightContent={<ViewToggle mode={viewMode} onChange={setViewMode} />}
        activeFilters={activeFilters}
        onClearAll={clearAllFilters}
      />

      {loading ? (
        <div className="flex items-center justify-center py-16 text-muted-foreground">
          <Loader2 className="w-8 h-8 animate-spin" />
        </div>
      ) : viewMode === 'list' ? (
        <DataTable
          columns={columns}
          data={items}
          onRowClick={(p) => navigate(`/products/${p.id}`)}
          pageSize={PAGE_SIZE}
          totalCount={total}
          currentPage={page}
          onPageChange={setPage}
          onSort={handleSort}
          sortKey={tableSortKey(sortBy)}
          sortOrder={sortOrder}
          emptyMessage="No products found."
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.length === 0 ? (
            <div className="col-span-full py-12 text-center text-muted-foreground" style={{ fontSize: '0.875rem' }}>
              No products found.
            </div>
          ) : (
          <AnimatePresence>
            {items.map((p, i) => {
              const hasMultipleVendors = (p.vendors?.length ?? 0) > 1;
              const isExpanded = expandedVendors[p.id];
              
              return (
                <motion.div key={p.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
                  <Card className="p-5 hover:shadow-lg transition-all cursor-pointer" onClick={() => navigate(`/products/${p.id}`)}>
                    <div className="flex items-start justify-between mb-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-lg bg-muted border border-border flex items-center justify-center">
                          <Package className="w-5 h-5 text-primary" />
                        </div>
                        <div>
                          <div className="text-foreground" style={{ fontWeight: 500, fontSize: '0.875rem' }}>{p.name}</div>
                          <div className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>{p.sku}</div>
                        </div>
                      </div>
                      <StatusBadge status={p.status} />
                    </div>
                    
                    {/* Vendor Section */}
                    <div className="mb-3">
                      {hasMultipleVendors ? (
                        <div className="relative">
                          <div className="flex items-center gap-2">
                            <span className="text-muted-foreground" style={{ fontSize: '0.75rem' }}>{p.vendor}</span>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedVendors(prev => ({ ...prev, [p.id]: !prev[p.id] }));
                              }}
                              className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/30 transition-colors"
                              style={{ fontSize: '0.6875rem', fontWeight: 600 }}
                            >
                              <Building2 className="w-3 h-3" />
                              +{(p.vendors?.length ?? 1) - 1}
                              <ChevronDown className={`w-3 h-3 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                            </button>
                          </div>
                          
                          <AnimatePresence>
                            {isExpanded && (
                              <motion.div
                                initial={{ opacity: 0, y: -10, scale: 0.95 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, y: -10, scale: 0.95 }}
                                transition={{ duration: 0.2 }}
                                className="absolute top-full left-0 mt-2 z-50 bg-popover border border-border rounded-lg shadow-lg p-3 min-w-[240px]"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <div className="text-muted-foreground mb-2" style={{ fontSize: '0.6875rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                  All Vendors ({p.vendors?.length ?? 0})
                                </div>
                                <div className="space-y-2">
                                  {(p.vendors ?? []).map((vendor, idx) => (
                                    <div 
                                      key={vendor.id}
                                      className="flex items-center gap-2 p-2 rounded-lg bg-muted/50 hover:bg-muted transition-colors"
                                    >
                                      <div className="w-6 h-6 rounded bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center shrink-0">
                                        <Building2 className="w-3.5 h-3.5 text-indigo-600" />
                                      </div>
                                      <div className="flex-1">
                                        <div className="text-foreground" style={{ fontSize: '0.75rem', fontWeight: 500 }}>
                                          {vendor.name}
                                        </div>
                                        {idx === 0 && (
                                          <div className="text-indigo-600 dark:text-indigo-400" style={{ fontSize: '0.625rem' }}>
                                            Primary
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      ) : (
                        <div className="text-muted-foreground" style={{ fontSize: '0.75rem' }}>{p.vendor}</div>
                      )}
                    </div>
                    
                    <div className="flex items-center justify-between pt-3 border-t border-border">
                      <div><span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Cost</span><div className="text-foreground" style={{ fontWeight: 600 }}>${p.unitCost.toFixed(2)}</div></div>
                      <div className="text-center"><span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Margin</span><div className="text-emerald-600" style={{ fontWeight: 600 }}>{p.margin}%</div></div>
                      <div className="text-right"><span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Ingredients</span><div className="text-foreground" style={{ fontWeight: 600 }}>{p.ingredientCount}</div></div>
                    </div>
                  </Card>
                </motion.div>
              );
            })}
          </AnimatePresence>
          )}
        </div>
      )}
    </div>
  );
}