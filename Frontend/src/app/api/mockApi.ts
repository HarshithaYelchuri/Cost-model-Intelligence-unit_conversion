// Mock API layer - simulates async data fetching with mutable data store
const delay = (ms: number = 200) => new Promise(resolve => setTimeout(resolve, ms));

import { vendors as initialVendors } from '../data/vendors';
import type { Vendor } from '../data/vendors';
import { products as initialProducts } from '../data/products';
import type { Product } from '../data/products';
import { ingredients as initialIngredients, bomItems, unmappedVendors, systemVendors, unmappedIngredients as initialUnmappedIngredients } from '../data/ingredients';
import type { Ingredient, UnmappedIngredient } from '../data/ingredients';
import { ingredientVendorSources as initialVendorSources, contractExtractedIngredients as initialExtracted } from '../data/ingredients';
import type { IngredientVendorSource, ContractExtractedIngredient } from '../data/ingredients';
import { contracts as initialContracts, contractTerms } from '../data/contracts';
import { costModels as initialCostModels, costModelLineItems } from '../data/costModels';
import { validationReports as initialValidationReports, validationChecks } from '../data/validations';
import { kpiData, pendingActions, recentActivity, validationStatusData, monthlyTrendData, quickShortcuts, costSavingsData, topVendorSpend, vendorRiskBubbles, vendorRiskSummary, riskColorMap } from '../data/dashboard';
import { complianceTrendData, vendorPerformanceData, varianceHeatmapData, marketPriceData, spendByCategoryData } from '../data/analytics';
import { systemMetrics, alerts, jobLogs } from '../data/system';

// ==========================================
// MUTABLE DATA STORES (in-memory persistence)
// ==========================================
let vendorStore: Vendor[] = [...initialVendors];
let productStore: Product[] = [...initialProducts];
let ingredientStore: Ingredient[] = [...initialIngredients];
let vendorSourceStore: IngredientVendorSource[] = [...initialVendorSources];
let extractedIngredientStore: ContractExtractedIngredient[] = [...initialExtracted];
let unmappedIngredientStore: UnmappedIngredient[] = [...initialUnmappedIngredients];
let contractStore = [...initialContracts];
let costModelStore = [...initialCostModels];
let validationReportStore = [...initialValidationReports];

// Helper: generate next ID
const nextId = (prefix: string, store: { id: string }[]) => {
  const nums = store.map(item => parseInt(item.id.replace(/\D/g, ''), 10)).filter(n => !isNaN(n));
  const max = nums.length > 0 ? Math.max(...nums) : 0;
  return `${prefix}${String(max + 1).padStart(3, '0')}`;
};

// --- Global Federated Search ---
export interface SearchResult {
  id: string;
  type: 'Vendor' | 'Product' | 'Ingredient' | 'Contract' | 'Cost Model' | 'Validation';
  name: string;
  subtitle: string;
  path: string;
  status?: string;
}

export const federatedSearch = async (query: string): Promise<SearchResult[]> => {
  await delay(100);
  if (!query || query.length < 2) return [];
  const q = query.toLowerCase();
  const results: SearchResult[] = [];

  // Search vendors
  vendorStore.filter(v => v.name.toLowerCase().includes(q) || v.code.toLowerCase().includes(q))
    .slice(0, 3).forEach(v => results.push({
      id: v.id, type: 'Vendor', name: v.name, subtitle: `${v.category} · ${v.status}`, path: `/vendors/${v.id}`, status: v.status
    }));

  // Search products
  productStore.filter(p => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q))
    .slice(0, 3).forEach(p => results.push({
      id: p.id, type: 'Product', name: p.name, subtitle: `${p.category} · ${p.status}`, path: `/products/${p.id}`, status: p.status
    }));

  // Search ingredients
  ingredientStore.filter(i => i.name.toLowerCase().includes(q) || i.code.toLowerCase().includes(q))
    .slice(0, 3).forEach(i => results.push({
      id: i.id, type: 'Ingredient', name: i.name, subtitle: `${i.category} · $${i.currentPrice}/${i.unit}`, path: `/ingredients/${i.id}`, status: i.status
    }));

  // Search contracts
  contractStore.filter(c => c.title.toLowerCase().includes(q) || c.vendorName.toLowerCase().includes(q))
    .slice(0, 3).forEach(c => results.push({
      id: c.id, type: 'Contract', name: c.title, subtitle: `${c.vendorName} · ${c.type}`, path: `/contracts/${c.id}`, status: c.status
    }));

  // Search cost models
  costModelStore.filter(cm => cm.name.toLowerCase().includes(q) || cm.vendorName.toLowerCase().includes(q))
    .slice(0, 3).forEach(cm => results.push({
      id: cm.id, type: 'Cost Model', name: cm.name, subtitle: `${cm.vendorName} · v${cm.version}`, path: `/cost-models/${cm.id}`, status: cm.status
    }));

  // Search validations
  validationReportStore.filter(vr => vr.costModelName.toLowerCase().includes(q) || vr.vendorName.toLowerCase().includes(q))
    .slice(0, 3).forEach(vr => results.push({
      id: vr.id, type: 'Validation', name: vr.costModelName, subtitle: `${vr.vendorName} · Score: ${vr.overallScore}%`, path: `/validation/${vr.id}`, status: vr.status
    }));

  return results;
};

// --- Notification Data ---
export interface Notification {
  id: string;
  type: 'success' | 'warning' | 'error' | 'info';
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  path?: string;
}

export const fetchNotifications = async (): Promise<Notification[]> => {
  await delay(100);
  return [
    { id: 'N001', type: 'error', title: 'Validation Failed', message: 'Kerry Strawberry Flavor model rejected — 8 discrepancies found', timestamp: '2026-03-13T10:30:00', read: false, path: '/validation/VR004' },
    { id: 'N002', type: 'info', title: 'AI Processing Started', message: 'Symrise Flavors contract uploaded for AI extraction', timestamp: '2026-03-13T09:15:00', read: false, path: '/contracts/C007' },
    { id: 'N003', type: 'success', title: 'Model Approved', message: 'Cargill Soy Protein Q1-2026 model passed validation', timestamp: '2026-03-12T16:00:00', read: false, path: '/cost-models/CM001' },
    { id: 'N004', type: 'warning', title: 'Price Alert', message: 'Vanilla Beans price increased 7.5% above contract threshold', timestamp: '2026-03-12T14:20:00', read: false, path: '/ingredients' },
    { id: 'N005', type: 'success', title: 'Validation Complete', message: 'Ingredion Starch Model validation completed — 96% score', timestamp: '2026-03-12T11:00:00', read: true, path: '/validation/VR003' },
    { id: 'N006', type: 'warning', title: 'Storage Alert', message: 'System storage at 72% capacity. Consider archiving old files.', timestamp: '2026-03-12T08:00:00', read: true, path: '/system' },
    { id: 'N007', type: 'info', title: 'System Maintenance', message: 'Scheduled maintenance window on March 15, 2-4 AM EST', timestamp: '2026-03-11T09:00:00', read: true },
    { id: 'N008', type: 'success', title: 'Vendor Onboarded', message: 'Olam International vendor profile created successfully', timestamp: '2026-03-10T15:30:00', read: true, path: '/vendors/V006' },
  ];
};

// --- Sidebar Badge Counts ---
export interface SidebarBadges {
  costModels: number;
  validation: number;
  contracts: number;
  ingredients: number;
}

export const fetchSidebarBadges = async (): Promise<SidebarBadges> => {
  await delay(50);
  const pendingModels = costModelStore.filter(cm => cm.status === 'Pending Validation' || cm.status === 'Draft').length;
  const failedValidations = validationReportStore.filter(vr => vr.status === 'Failed' || vr.status === 'In Progress').length;
  const processingContracts = contractStore.filter(c => c.status === 'AI Processing' || c.status === 'Pending Review').length;
  const limitedIngredients = ingredientStore.filter(i => i.status === 'Limited' || i.status === 'Unavailable').length;
  return { costModels: pendingModels, validation: failedValidations, contracts: processingContracts, ingredients: limitedIngredients };
};

// Dashboard
export const fetchKPIData = async () => { await delay(); return kpiData; };
export const fetchPendingActions = async (limit = 10) => {
  await delay();
  const items = pendingActions.slice(0, limit).map((a) => ({
    type: a.type,
    id: a.id,
    reason: a.reason,
    contract_name: a.contractName,
    cost_model_name: a.costModelName,
    period: a.period,
  }));
  return { total: pendingActions.length, items };
};
export const fetchRecentActivity = async (_limit?: number, _opts?: { entity_type?: string }) => {
  await delay();
  return recentActivity;
};
export const fetchValidationStatusData = async () => { await delay(); return validationStatusData; };
export const fetchMonthlyTrendData = async () => { await delay(); return monthlyTrendData; };
export const fetchQuickShortcuts = async () => { await delay(); return quickShortcuts; };
export const fetchCostSavingsData = async () => { await delay(); return costSavingsData; };
export const fetchTopVendorSpend = async (_month?: string, _year?: number) => {
  await delay();
  return topVendorSpend;
};
export const fetchVendorRiskBubbles = async () => { await delay(); return vendorRiskBubbles; };
export const fetchVendorRiskSummary = async () => { await delay(); return vendorRiskSummary; };
export const fetchRiskColorMap = async () => { await delay(); return riskColorMap; };

// ==========================================
// VENDORS - CRUD
// ==========================================
export const fetchVendors = async () => { await delay(); return [...vendorStore]; };
export const fetchVendorById = async (id: string) => { await delay(); return vendorStore.find(v => v.id === id) || null; };

export const createVendor = async (data: Omit<Vendor, 'id' | 'contractCount' | 'totalSpend' | 'riskScore' | 'lastActivity' | 'createdAt'>): Promise<Vendor> => {
  await delay(400);
  const newVendor: Vendor = {
    ...data,
    id: nextId('V', vendorStore),
    contractCount: 0,
    totalSpend: 0,
    riskScore: Math.floor(Math.random() * 20) + 5,
    lastActivity: new Date().toISOString().split('T')[0],
    createdAt: new Date().toISOString().split('T')[0],
  };
  vendorStore = [newVendor, ...vendorStore];
  return newVendor;
};

export const updateVendor = async (id: string, data: Partial<Vendor>): Promise<Vendor | null> => {
  await delay(400);
  const idx = vendorStore.findIndex(v => v.id === id);
  if (idx === -1) return null;
  vendorStore[idx] = { ...vendorStore[idx], ...data, lastActivity: new Date().toISOString().split('T')[0] };
  return vendorStore[idx];
};

export const deleteVendor = async (id: string): Promise<boolean> => {
  await delay(300);
  const len = vendorStore.length;
  vendorStore = vendorStore.filter(v => v.id !== id);
  return vendorStore.length < len;
};

// ==========================================
// PRODUCTS - CRUD
// ==========================================
export const fetchProducts = async () => { await delay(); return [...productStore]; };
export const fetchProductById = async (id: string) => { await delay(); return productStore.find(p => p.id === id) || null; };

export const createProduct = async (data: {
  name: string; sku: string; category: string; unitCost: number; targetCost: number;
  description?: string; vendor?: string; vendorId?: string; ingredientCount?: number;
  notContractMapped?: boolean; vendors?: Array<{ name: string; id: string }>;
  ingredients?: Array<{ id: string; name: string; quantity: number; unit: string; price: number; vendorName: string }>;
}): Promise<Product> => {
  await delay(400);
  const newProduct: Product = {
    id: nextId('P', productStore),
    name: data.name,
    sku: data.sku,
    category: data.category || 'Uncategorized',
    vendor: data.vendor || 'Unassigned',
    vendorId: data.vendorId || '',
    vendors: data.vendors,
    status: 'Draft',
    unitCost: data.unitCost || 0,
    targetCost: data.targetCost || 0,
    margin: data.targetCost && data.unitCost ? Math.round(((data.targetCost - data.unitCost) / data.targetCost) * 1000) / 10 : 0,
    ingredientCount: data.ingredientCount ?? 0,
    ingredients: data.ingredients ?? [],
    lastUpdated: new Date().toISOString().split('T')[0],
    createdAt: new Date().toISOString().split('T')[0],
  };
  productStore = [newProduct, ...productStore];
  return newProduct;
};

export const updateProduct = async (id: string, data: Partial<Product>): Promise<Product | null> => {
  await delay(400);
  const idx = productStore.findIndex(p => p.id === id);
  if (idx === -1) return null;
  productStore[idx] = { ...productStore[idx], ...data, lastUpdated: new Date().toISOString().split('T')[0] };
  return productStore[idx];
};

export const deleteProduct = async (id: string): Promise<boolean> => {
  await delay(300);
  const len = productStore.length;
  productStore = productStore.filter(p => p.id !== id);
  return productStore.length < len;
};

// ==========================================
// INGREDIENTS - CRUD
// ==========================================
export const fetchIngredients = async () => { await delay(); return [...ingredientStore]; };
export const fetchIngredientById = async (id: string) => { await delay(); return ingredientStore.find(i => i.id === id) || null; };

export const createIngredient = async (data: { name: string; code: string; category: string; unit: string; currentPrice: number; vendor: string }): Promise<{ ingredient?: Ingredient; unmappedIngredient?: UnmappedIngredient; action: 'created' | 'unmapped' | 'vendor_linked' }> => {
  await delay(400);
  
  // Check if ingredient with same name + category exists (unique identifier)
  const existing = ingredientStore.find(i => 
    i.name.toLowerCase() === data.name.toLowerCase() && 
    i.category.toLowerCase() === data.category.toLowerCase()
  );

  const hasVendor = data.vendor && data.vendor.trim() !== '';

  // CASE 1: Ingredient exists + No vendor selected
  if (existing && !hasVendor) {
    // Do NOT create new row in Master Ingredients
    // Insert into Unmapped Ingredients
    const unmapped: UnmappedIngredient = {
      id: nextId('UMI', unmappedIngredientStore),
      name: data.name,
      code: data.code,
      category: data.category,
      unit: data.unit,
      currentPrice: data.currentPrice || 0,
      createdAt: new Date().toISOString(),
      ingredientId: existing.id,
    };
    unmappedIngredientStore = [unmapped, ...unmappedIngredientStore];
    return { unmappedIngredient: unmapped, action: 'unmapped' };
  }
  
  // CASE 2: Ingredient exists + Vendor selected
  if (existing && hasVendor) {
    // Check if this vendor is already linked
    const existingSource = vendorSourceStore.find(vs => 
      vs.ingredientId === existing.id && 
      vs.vendorName.toLowerCase() === data.vendor.toLowerCase()
    );
    
    if (existingSource) {
      // Vendor already exists - do nothing, avoid duplicate
      return { ingredient: existing, action: 'vendor_linked' };
    } else {
      // Link new vendor to existing ingredient
      const newSource: IngredientVendorSource = {
        id: nextId('IVS', vendorSourceStore),
        ingredientId: existing.id,
        vendorId: '',
        vendorName: data.vendor,
        price: data.currentPrice || 0,
        unit: data.unit,
        contractRef: '',
        contractId: '',
        isPrimary: vendorSourceStore.filter(vs => vs.ingredientId === existing.id).length === 0,
        leadTimeDays: 14,
        moq: 100,
        moqUnit: data.unit,
        lastNegotiated: new Date().toISOString().split('T')[0],
        status: 'Active',
      };
      vendorSourceStore = [...vendorSourceStore, newSource];
      
      // Update existing ingredient if it has placeholder vendor "---"
      if (existing.vendor === '---' || existing.vendor === '— — — —') {
        const idx = ingredientStore.findIndex(i => i.id === existing.id);
        if (idx !== -1) {
          ingredientStore[idx] = { ...existing, vendor: data.vendor, currentPrice: data.currentPrice || existing.currentPrice };
        }
      }
      
      return { ingredient: existing, action: 'vendor_linked' };
    }
  }
  
  // CASE 3: Ingredient does NOT exist + No vendor selected
  if (!existing && !hasVendor) {
    // Create NEW row in Master Ingredients with vendor = "---"
    const newIngredient: Ingredient = {
      id: nextId('ING', ingredientStore),
      name: data.name,
      code: data.code,
      category: data.category || 'Uncategorized',
      unit: data.unit || 'kg',
      currentPrice: data.currentPrice || 0,
      previousPrice: data.currentPrice || 0,
      priceChange: 0,
      vendor: '---',
      origin: '',
      status: 'Available',
      lastUpdated: new Date().toISOString().split('T')[0],
    };
    ingredientStore = [newIngredient, ...ingredientStore];
    
    // Also insert into Unmapped Ingredients
    const unmapped: UnmappedIngredient = {
      id: nextId('UMI', unmappedIngredientStore),
      name: data.name,
      code: data.code,
      category: data.category,
      unit: data.unit,
      currentPrice: data.currentPrice || 0,
      createdAt: new Date().toISOString(),
      ingredientId: newIngredient.id,
    };
    unmappedIngredientStore = [unmapped, ...unmappedIngredientStore];
    
    return { ingredient: newIngredient, unmappedIngredient: unmapped, action: 'unmapped' };
  }
  
  // CASE 4: Ingredient does NOT exist + Vendor selected
  if (!existing && hasVendor) {
    // Create NEW row in Master Ingredients with the vendor
    const newIngredient: Ingredient = {
      id: nextId('ING', ingredientStore),
      name: data.name,
      code: data.code,
      category: data.category || 'Uncategorized',
      unit: data.unit || 'kg',
      currentPrice: data.currentPrice || 0,
      previousPrice: data.currentPrice || 0,
      priceChange: 0,
      vendor: data.vendor,
      origin: '',
      status: 'Available',
      lastUpdated: new Date().toISOString().split('T')[0],
    };
    ingredientStore = [newIngredient, ...ingredientStore];
    
    // Create vendor source
    const newSource: IngredientVendorSource = {
      id: nextId('IVS', vendorSourceStore),
      ingredientId: newIngredient.id,
      vendorId: '',
      vendorName: data.vendor,
      price: data.currentPrice || 0,
      unit: data.unit,
      contractRef: '',
      contractId: '',
      isPrimary: true,
      leadTimeDays: 14,
      moq: 100,
      moqUnit: data.unit,
      lastNegotiated: new Date().toISOString().split('T')[0],
      status: 'Active',
    };
    vendorSourceStore = [...vendorSourceStore, newSource];
    
    // Do NOT insert into Unmapped Ingredients
    return { ingredient: newIngredient, action: 'created' };
  }
  
  // Fallback (should never reach here)
  return { action: 'created' };
};

export const updateIngredient = async (id: string, data: Partial<Ingredient>): Promise<Ingredient | null> => {
  await delay(400);
  const idx = ingredientStore.findIndex(i => i.id === id);
  if (idx === -1) return null;
  ingredientStore[idx] = { ...ingredientStore[idx], ...data, lastUpdated: new Date().toISOString().split('T')[0] };
  return ingredientStore[idx];
};

export const deleteIngredient = async (id: string): Promise<boolean> => {
  await delay(300);
  const len = ingredientStore.length;
  ingredientStore = ingredientStore.filter(i => i.id !== id);
  return ingredientStore.length < len;
};

export const fetchBOMItems = async (productId?: string) => { await delay(); return productId ? bomItems.filter(b => b.productId === productId) : bomItems; };
export const fetchUnmappedSuppliers = async () => { await delay(); return unmappedVendors; };
export const fetchSystemSuppliers = async () => { await delay(); return systemVendors; };

// ==========================================
// UNMAPPED INGREDIENTS - Vendor assignment
// ==========================================
export const fetchUnmappedIngredients = async () => { await delay(); return [...unmappedIngredientStore]; };

export const assignVendorToUnmapped = async (unmappedId: string, vendorName: string): Promise<{ ingredient?: Ingredient; removed: boolean }> => {
  await delay(400);
  
  const unmapped = unmappedIngredientStore.find(u => u.id === unmappedId);
  if (!unmapped) return { removed: false };
  
  // Find the master ingredient
  const ingredientId = unmapped.ingredientId;
  if (!ingredientId) return { removed: false };
  
  const ingredient = ingredientStore.find(i => i.id === ingredientId);
  if (!ingredient) return { removed: false };
  
  // Check if vendor is already linked
  const existingSource = vendorSourceStore.find(vs => 
    vs.ingredientId === ingredientId && 
    vs.vendorName.toLowerCase() === vendorName.toLowerCase()
  );
  
  if (!existingSource) {
    // Create new vendor source
    const newSource: IngredientVendorSource = {
      id: nextId('IVS', vendorSourceStore),
      ingredientId,
      vendorId: '',
      vendorName,
      price: unmapped.currentPrice,
      unit: unmapped.unit,
      contractRef: '',
      contractId: '',
      isPrimary: vendorSourceStore.filter(vs => vs.ingredientId === ingredientId).length === 0,
      leadTimeDays: 14,
      moq: 100,
      moqUnit: unmapped.unit,
      lastNegotiated: new Date().toISOString().split('T')[0],
      status: 'Active',
    };
    vendorSourceStore = [...vendorSourceStore, newSource];
  }
  
  // Update ingredient if it has placeholder vendor
  const idx = ingredientStore.findIndex(i => i.id === ingredientId);
  if (idx !== -1 && ingredientStore[idx].vendor === '---') {
    ingredientStore[idx] = { ...ingredientStore[idx], vendor: vendorName };
  }
  
  // Remove from unmapped
  unmappedIngredientStore = unmappedIngredientStore.filter(u => u.id !== unmappedId);
  
  return { ingredient: ingredientStore[idx], removed: true };
};

// ==========================================
// INGREDIENT VENDOR SOURCES (multi-vendor)
// ==========================================
export const fetchVendorSourcesByIngredient = async (ingredientId: string) => {
  await delay();
  return vendorSourceStore.filter(vs => vs.ingredientId === ingredientId);
};
export const fetchAllVendorSources = async () => { await delay(); return [...vendorSourceStore]; };

// ==========================================
// CONTRACT EXTRACTED INGREDIENTS (reconciliation)
// ==========================================
export const fetchExtractedIngredients = async () => { await delay(); return [...extractedIngredientStore]; };

export const linkExtractedToExisting = async (extractedId: string, ingredientId: string): Promise<ContractExtractedIngredient | null> => {
  await delay(400);
  const idx = extractedIngredientStore.findIndex(e => e.id === extractedId);
  if (idx === -1) return null;
  const extracted = extractedIngredientStore[idx];
  extractedIngredientStore[idx] = {
    ...extracted,
    matchedIngredientId: ingredientId,
    status: 'Linked',
    reviewedBy: 'Current User',
    reviewedAt: new Date().toISOString(),
  };
  const newSource: IngredientVendorSource = {
    id: nextId('IVS', vendorSourceStore),
    ingredientId,
    vendorId: '',
    vendorName: extracted.vendorName,
    price: extracted.extractedPrice,
    unit: extracted.extractedUnit,
    contractRef: extracted.contractId,
    contractId: extracted.contractId,
    isPrimary: false,
    leadTimeDays: 14,
    moq: extracted.minimumOrderQuantity > 0 ? extracted.minimumOrderQuantity : 100,
    moqUnit:
      extracted.minimumOrderQuantityUnit && extracted.minimumOrderQuantityUnit !== '0'
        ? extracted.minimumOrderQuantityUnit
        : extracted.extractedUnit,
    lastNegotiated: new Date().toISOString().split('T')[0],
    status: 'Active',
  };
  vendorSourceStore = [...vendorSourceStore, newSource];
  return extractedIngredientStore[idx];
};

export const createNewFromExtracted = async (extractedId: string): Promise<{ ingredient: Ingredient; extracted: ContractExtractedIngredient } | null> => {
  await delay(400);
  const idx = extractedIngredientStore.findIndex(e => e.id === extractedId);
  if (idx === -1) return null;
  const extracted = extractedIngredientStore[idx];
  const newIngredient: Ingredient = {
    id: nextId('ING', ingredientStore),
    name: extracted.extractedName,
    code: extracted.extractedCode,
    category: 'Uncategorized',
    unit: extracted.extractedUnit,
    currentPrice: extracted.extractedPrice,
    previousPrice: extracted.extractedPrice,
    priceChange: 0,
    vendor: extracted.vendorName,
    origin: '',
    status: 'Available',
    lastUpdated: new Date().toISOString().split('T')[0],
  };
  ingredientStore = [newIngredient, ...ingredientStore];
  const newSource: IngredientVendorSource = {
    id: nextId('IVS', vendorSourceStore),
    ingredientId: newIngredient.id,
    vendorId: '',
    vendorName: extracted.vendorName,
    price: extracted.extractedPrice,
    unit: extracted.extractedUnit,
    contractRef: extracted.contractId,
    contractId: extracted.contractId,
    isPrimary: true,
    leadTimeDays: 14,
    moq: extracted.minimumOrderQuantity > 0 ? extracted.minimumOrderQuantity : 100,
    moqUnit:
      extracted.minimumOrderQuantityUnit && extracted.minimumOrderQuantityUnit !== '0'
        ? extracted.minimumOrderQuantityUnit
        : extracted.extractedUnit,
    lastNegotiated: new Date().toISOString().split('T')[0],
    status: 'Active',
  };
  vendorSourceStore = [...vendorSourceStore, newSource];
  extractedIngredientStore[idx] = {
    ...extracted,
    matchedIngredientId: newIngredient.id,
    status: 'Created New',
    reviewedBy: 'Current User',
    reviewedAt: new Date().toISOString(),
  };
  return { ingredient: newIngredient, extracted: extractedIngredientStore[idx] };
};

export const ignoreExtracted = async (extractedId: string): Promise<ContractExtractedIngredient | null> => {
  await delay(300);
  const idx = extractedIngredientStore.findIndex(e => e.id === extractedId);
  if (idx === -1) return null;
  extractedIngredientStore[idx] = {
    ...extractedIngredientStore[idx],
    status: 'Ignored',
    reviewedBy: 'Current User',
    reviewedAt: new Date().toISOString(),
  };
  return extractedIngredientStore[idx];
};

// ==========================================
// CONTRACTS - Read (CRUD patterns available for future)
// ==========================================
export const fetchContracts = async () => { await delay(); return [...contractStore]; };
export const fetchContractById = async (id: string) => { await delay(); return contractStore.find(c => c.id === id) || null; };
export const fetchContractTerms = async (contractId: string) => { await delay(); return contractTerms.filter(ct => ct.contractId === contractId); };

// ==========================================
// COST MODELS - Read
// ==========================================
export const fetchCostModels = async () => { await delay(); return [...costModelStore]; };
export const fetchCostModelById = async (id: string) => { await delay(); return costModelStore.find(cm => cm.id === id) || null; };
export const fetchCostModelLineItems = async (costModelId: string) => { await delay(); return costModelLineItems.filter(li => li.costModelId === costModelId); };

// Cost Model siblings (same contract)
export const fetchCostModelsByContract = async (contractRef: string) => { await delay(); return costModelStore.filter(cm => cm.contractRef === contractRef); };

// Cost Model Tab Data
import { ingredientLineItems, manufacturingLineItems, freightLineItems, deliveredPricingItems } from '../data/costModels';
export const fetchIngredientLineItems = async (costModelId: string) => { await delay(); return ingredientLineItems.filter(li => li.costModelId === costModelId); };
export const fetchManufacturingLineItems = async (costModelId: string) => { await delay(); return manufacturingLineItems.filter(li => li.costModelId === costModelId); };
export const fetchFreightLineItems = async (costModelId: string) => { await delay(); return freightLineItems.filter(li => li.costModelId === costModelId); };
export const fetchDeliveredPricingItems = async (costModelId: string) => { await delay(); return deliveredPricingItems.filter(li => li.costModelId === costModelId); };

// Validations
export const fetchValidationReports = async () => { await delay(); return [...validationReportStore]; };
export const fetchValidationReportById = async (id: string) => { await delay(); return validationReportStore.find(vr => vr.id === id) || null; };
export const fetchValidationChecks = async (reportId: string) => { await delay(); return validationChecks.filter(vc => vc.reportId === reportId); };

// Analytics
export const fetchComplianceTrend = async () => { await delay(); return complianceTrendData; };
export const fetchVendorPerformance = async () => { await delay(); return vendorPerformanceData; };
export const fetchVarianceHeatmap = async () => { await delay(); return varianceHeatmapData; };
export const fetchMarketPriceData = async () => { await delay(); return marketPriceData; };
export const fetchSpendByCategory = async () => { await delay(); return spendByCategoryData; };

// System
export const fetchSystemMetrics = async () => { await delay(); return systemMetrics; };
export const fetchAlerts = async () => { await delay(); return alerts; };
export const fetchJobLogs = async () => { await delay(); return jobLogs; };