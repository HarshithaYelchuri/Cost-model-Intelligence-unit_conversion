import { apiCall } from '../api/apiClient';

// ─── Types ─────────────────────────────────────────────────────────────

export interface ProductListParams {
  page?: number;
  page_size?: number;
  search?: string;
  status?: string;
  category?: string;
  vendor_id?: string;
  sort_by?: string;
  sort_order?: 'asc' | 'desc';
}

export interface ProductListItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  primary_vendor_name: string | null;
  status: string;
  unit_cost: number | null;
  target_cost?: number | null;
  margin: number | null;
  ingredient_count: number;
  mapping_type?: string;
}

export interface ProductListResponse {
  items: ProductListItem[];
  total: number;
  page: number;
  page_size: number;
  total_pages: number;
}

export interface ProductFullIngredient {
  ingredient_id: string;
  name: string;
  quantity: number;
  unit: string;
  /** Master unit from ``ingredients.unit`` (same basis as catalog price / server BOM math). */
  catalog_unit?: string;
  unit_cost: number;
  total_cost: number;
  /** Month-year keys (e.g. Apr-2026) → value for that BOM line */
  unit_cost_by_period?: Record<string, number> | null;
  total_cost_by_period?: Record<string, number> | null;
}

export interface ProductFullVendor {
  vendor_id: string | null;
  vendor_name: string;
  risk_level: string | null;
  total_cost: number;
  total_cost_by_period?: Record<string, number> | null;
  ingredients: ProductFullIngredient[];
}

export interface ProductFullPayload {
  product: {
    id: string;
    sku: string;
    name: string;
    category: string;
    status: string;
    unit_cost: number | null;
    /** Month-year → unit cost snapshot per period */
    unit_cost_by_period?: Record<string, number> | null;
    target_cost: number | null;
    margin: number | null;
    mapping_type: string;
    ingredient_count: number;
    last_updated: string;
    primary_vendor_name: string | null;
  };
  vendors: ProductFullVendor[];
}

export interface ProductVendorAggregated {
  vendor_id: string;
  vendor_name: string | null;
  is_primary: boolean;
  risk_level: string | null;
  ingredient_count: number;
  total_cost: number;
}

export interface IngredientVendorOption {
  vendor_id: string;
  vendor_name: string;
  price: number;
  is_primary: boolean;
}

// ─── API ───────────────────────────────────────────────────────────────

const PRODUCTS_BASE = '/products';
const INGREDIENTS_BASE = '/ingredients';

export async function fetchProductsPage(
  params: ProductListParams = {}
): Promise<ProductListResponse> {
  const searchParams = new URLSearchParams();
  if (params.page != null) searchParams.set('page', String(params.page));
  if (params.page_size != null) searchParams.set('page_size', String(params.page_size));
  if (params.search) searchParams.set('search', params.search);
  if (params.status) searchParams.set('status', params.status);
  if (params.category) searchParams.set('category', params.category);
  if (params.vendor_id) searchParams.set('vendor_id', params.vendor_id);
  if (params.sort_by) searchParams.set('sort_by', params.sort_by);
  if (params.sort_order) searchParams.set('sort_order', params.sort_order);
  const query = searchParams.toString();
  return apiCall<ProductListResponse>(`${PRODUCTS_BASE}${query ? `?${query}` : ''}`);
}

export async function fetchProducts(): Promise<ProductListItem[]> {
  const res = await apiCall<{ items: ProductListItem[] }>(`${PRODUCTS_BASE}?page=1&page_size=100`);
  return res.items;
}

export async function fetchProductById(id: string): Promise<ProductListItem | null> {
  try {
    return await apiCall<ProductListItem>(`${PRODUCTS_BASE}/${id}`);
  } catch {
    return null;
  }
}

export async function fetchProductFull(id: string): Promise<ProductFullPayload> {
  return apiCall<ProductFullPayload>(`${PRODUCTS_BASE}/${id}/full`);
}

export interface BomCostModelRef {
  id: string;
  name: string;
}

/** Cost models linked to this BOM vendor group via IVS contracts, filtered by cost period. */
export async function fetchProductBomCostModels(
  productId: string,
  period: string,
  vendorId: string | null
): Promise<BomCostModelRef[]> {
  const q = new URLSearchParams();
  q.set('period', period);
  if (vendorId) q.set('vendor_id', vendorId);
  return apiCall<BomCostModelRef[]>(`${PRODUCTS_BASE}/${productId}/bom-cost-models?${q.toString()}`);
}

export async function fetchProductVendorsAggregated(id: string): Promise<ProductVendorAggregated[]> {
  return apiCall<ProductVendorAggregated[]>(`${PRODUCTS_BASE}/${id}/vendors`);
}

export async function fetchIngredientVendors(ingredientId: string): Promise<IngredientVendorOption[]> {
  return apiCall<IngredientVendorOption[]>(`${INGREDIENTS_BASE}/${ingredientId}/vendors`);
}

export interface ProductBOMLine {
  id: string;
  ingredient_id: string;
  ingredient_name: string | null;
  vendor_id: string | null;
  vendor_name: string | null;
  quantity: number;
  unit: string;
  cost: number | null;
  percentage?: number | null;
  contract_ref?: string | null;
}

export async function fetchProductBom(productId: string): Promise<ProductBOMLine[]> {
  return apiCall<ProductBOMLine[]>(`${PRODUCTS_BASE}/${productId}/bom`);
}

export interface ProductCreatePayload {
  sku: string;
  name: string;
  category: string;
  mapping_type: 'INDEPENDENT' | 'VENDOR_MAPPED';
  primary_vendor_id?: string | null;
  target_cost?: number | null;
  unit_cost?: number | null;
  margin?: number | null;
  status?: string;
  ingredients: Array<{
    ingredient_id: string;
    quantity: number;
    unit: string;
    vendor_id?: string | null;
  }>;
}

export async function createProduct(body: ProductCreatePayload): Promise<ProductListItem> {
  return apiCall<ProductListItem>(PRODUCTS_BASE, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export interface ProductUpdatePayload {
  name?: string;
  category?: string;
  mapping_type?: 'INDEPENDENT' | 'VENDOR_MAPPED';
  target_cost?: number | null;
  unit_cost?: number | null;
  margin?: number | null;
  status?: string;
}

export async function updateProduct(id: string, body: ProductUpdatePayload): Promise<ProductListItem> {
  return apiCall<ProductListItem>(`${PRODUCTS_BASE}/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export interface MessageResponse {
  message: string;
}

export async function deleteProduct(id: string): Promise<MessageResponse> {
  return apiCall<MessageResponse>(`${PRODUCTS_BASE}/${id}`, { method: 'DELETE' });
}

export interface BomItemCreatePayload {
  ingredient_id: string;
  vendor_id?: string | null;
  quantity: number;
  unit: string;
  percentage?: number | null;
  cost?: number | null;
  contract_ref?: string | null;
}

export interface BomItemUpdatePayload {
  quantity?: number;
  unit?: string;
  percentage?: number | null;
  cost?: number | null;
  vendor_id?: string | null;
  contract_ref?: string | null;
}

export async function addBomItem(productId: string, body: BomItemCreatePayload): Promise<ProductBOMLine> {
  return apiCall<ProductBOMLine>(`${PRODUCTS_BASE}/${productId}/bom`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function updateBomItem(
  productId: string,
  bomId: string,
  body: BomItemUpdatePayload
): Promise<ProductBOMLine> {
  return apiCall<ProductBOMLine>(`${PRODUCTS_BASE}/${productId}/bom/${bomId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function deleteBomItem(productId: string, bomId: string): Promise<MessageResponse> {
  return apiCall<MessageResponse>(`${PRODUCTS_BASE}/${productId}/bom/${bomId}`, { method: 'DELETE' });
}

export interface ProductVendorCreatePayload {
  vendor_id: string;
  is_primary?: boolean;
}

export interface ProductVendorRow {
  id: string;
  product_id: string;
  vendor_id: string;
  vendor_name: string | null;
  is_primary: boolean;
  created_at: string;
}

export async function addProductVendor(
  productId: string,
  body: ProductVendorCreatePayload
): Promise<ProductVendorRow> {
  return apiCall<ProductVendorRow>(`${PRODUCTS_BASE}/${productId}/vendors`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export async function removeProductVendor(productId: string, pvId: string): Promise<MessageResponse> {
  return apiCall<MessageResponse>(`${PRODUCTS_BASE}/${productId}/vendors/${pvId}`, { method: 'DELETE' });
}
