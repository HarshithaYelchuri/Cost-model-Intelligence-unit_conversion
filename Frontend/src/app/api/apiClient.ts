// Real API Client - replaces mockApi.ts for backend integration
import type { ContractExtractedIngredient, Ingredient, UnmappedIngredient } from '../data/ingredients';
import type {
  ActivityApi,
  CostSavingsApi,
  DashboardBundleApi,
  DashboardInsightsApi,
  DashboardKpisApi,
  MonthDashboardAnalyticsApi,
  MonthlyTrendApi,
  YearlyValidationApi,
  CostEfficiencyApi,
  PendingActionsListApi,
  QuickShortcutApi,
  TopVendorSpendApi,
  ValidationStatusApi,
} from './dashboardAdapter';

export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1';
const AUTH_TOKEN_KEY = 'cost_model_token';

export function getAuthToken(): string | null {
  return localStorage.getItem(AUTH_TOKEN_KEY);
}

export function setAuthToken(token: string): void {
  localStorage.setItem(AUTH_TOKEN_KEY, token);
}

export function clearAuthToken(): void {
  localStorage.removeItem(AUTH_TOKEN_KEY);
}

// Helper for API calls (exported for use by service modules)
export async function apiCall<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<T> {
  const url = `${API_BASE_URL}${endpoint}`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  const token = getAuthToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(url, {
    ...options,
    headers,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Request failed' }));
    const d = (error as { detail?: unknown }).detail;
    const message =
      typeof d === 'string'
        ? d
        : Array.isArray(d)
          ? d.map((x: { msg?: string }) => x?.msg || JSON.stringify(x)).join('; ')
          : d != null
            ? JSON.stringify(d)
            : `HTTP ${response.status}`;
    throw new Error(message);
  }

  return response.json();
}

// ==========================================
// AUTH API
// ==========================================

/** Matches backend `UserResponse`. */
export interface UserProfile {
  id: string;
  email: string;
  name: string;
  avatar: string | null;
  role: string;
  department: string | null;
  phone: string | null;
  timezone: string | null;
  preferences: Record<string, unknown> | null;
  created_at: string;
  last_login: string | null;
}

export interface LoginResponse {
  access_token: string;
  token_type?: string;
  user: UserProfile;
}

export const login = async (email: string, password: string): Promise<LoginResponse> => {
  const res = await apiCall<LoginResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  setAuthToken(res.access_token);
  return res;
};

/** Public signup — matches backend `UserCreate`. Caller should call `login` afterward to obtain a JWT. */
export type RegisterRequest = {
  email: string;
  name: string;
  password: string;
  role?: string;
  department?: string | null;
  phone?: string | null;
  timezone?: string;
};

export const registerUser = async (body: RegisterRequest): Promise<UserProfile> => {
  return apiCall<UserProfile>('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      email: body.email,
      name: body.name,
      password: body.password,
      role: body.role ?? 'analyst',
      department: body.department?.trim() || undefined,
      phone: body.phone?.trim() || undefined,
      timezone: body.timezone ?? 'UTC',
    }),
  });
};

export const fetchCurrentUser = async (): Promise<UserProfile> => {
  return apiCall<UserProfile>('/auth/me');
};

export type UserUpdateBody = {
  email?: string;
  name?: string;
  phone?: string | null;
  department?: string | null;
  role?: string;
  password?: string;
};

export const updateUserProfile = async (userId: string, body: UserUpdateBody): Promise<UserProfile> => {
  return apiCall<UserProfile>(`/users/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
};

/** Authenticated fetch of profile photo; caller must `URL.revokeObjectURL` when done. */
export async function fetchUserAvatarObjectUrl(userId: string): Promise<string | null> {
  const token = getAuthToken();
  if (!token) return null;
  const url = `${API_BASE_URL}/users/${userId}/avatar`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 404) return null;
  if (!res.ok) return null;
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export async function uploadUserAvatar(userId: string, file: File): Promise<void> {
  const token = getAuthToken();
  if (!token) throw new Error('Not authenticated');
  const formData = new FormData();
  formData.append('file', file);
  const res = await fetch(`${API_BASE_URL}/users/${userId}/avatar`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: 'Upload failed' }));
    const d = (err as { detail?: unknown }).detail;
    const message =
      typeof d === 'string' ? d : d != null ? JSON.stringify(d) : `HTTP ${res.status}`;
    throw new Error(message);
  }
}

export async function removeUserAvatar(userId: string): Promise<void> {
  const token = getAuthToken();
  if (!token) throw new Error('Not authenticated');
  const res = await fetch(`${API_BASE_URL}/users/${userId}/avatar`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok && res.status !== 404) {
    const err = await res.json().catch(() => ({ detail: 'Remove failed' }));
    const d = (err as { detail?: unknown }).detail;
    throw new Error(typeof d === 'string' ? d : `HTTP ${res.status}`);
  }
}

// ==========================================
// CONTRACTS API
// ==========================================

export interface ContractResponse {
  id: string;
  title: string;
  vendor_id: string;
  vendor_name: string | null;
  type: string;
  status: string;
  start_date: string;
  end_date: string;
  total_value: number | null;
  /** Distinct products linked via cost models for this contract */
  product_count: number;
  /** Catalog products for contract vendor (primary_vendor or product_vendors); used when product_count is 0 */
  vendor_product_count?: number;
  ai_confidence: number | null;
  extracted_terms: number;
  file_path: string | null;
  uploaded_at: string;
  uploaded_by: string | null;
  uploaded_by_name: string | null;
  last_modified: string;
  /** True when contract was soft-deleted (archived) */
  is_archived?: boolean;
  /** Includes ``agent_pipeline_phase`` while extraction runs (GET /contracts/{id}). */
  contract_metadata?: Record<string, unknown>;
}

export interface ContractCreate {
  title: string;
  vendor_id: string;
  type: string;
  status?: string;
  start_date: string;
  end_date: string;
  total_value?: number;
}

/** PATCH body — only send fields you want to change */
export interface ContractUpdate {
  title?: string;
  vendor_id?: string;
  type?: string;
  status?: string;
  start_date?: string;
  end_date?: string;
  total_value?: number | null;
}

export const updateContract = async (
  id: string,
  data: ContractUpdate
): Promise<ContractResponse> => {
  return apiCall<ContractResponse>(`/contracts/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
};

export interface ContractTermResponse {
  id: string;
  contract_id: string;
  clause: string;
  category: string;
  extracted_value: string;
  confidence: number;
  page_ref: string | null;
  status: string;
  extracted_at: string;
  verified_by: string | null;
  verified_at: string | null;
}

/** Subset returned by GET /contracts/{id}/preview (matches ContractMetadata). */
export interface ContractPreviewContract {
  id: string;
  title: string;
  vendor_name?: string | null;
  status: string;
  ai_confidence?: number | null;
  start_date?: string | null;
  end_date?: string | null;
  total_value?: number | null;
  contract_metadata?: Record<string, unknown>;
}

export interface ContractPreviewResponse {
  contract: ContractPreviewContract;
  document_url: string | null;
  terms: ContractTermResponse[];
  extracted_ingredients: any[];
  review_stats: {
    total_terms: number;
    verified_terms: number;
    needs_review_terms: number;
    total_ingredients: number;
    linked_ingredients: number;
    pending_ingredients: number;
    completion_percentage: number;
  };
}

export interface ContractUploadResponse {
  contract_id: string;
  status: string;
  blob_url: string | null;
  extraction_summary: {
    terms_extracted: number;
    ingredients_extracted: number;
    confidence: number;
    page_count: number;
  };
  pending_reviews: number;
  message: string;
  /** True while background extraction runs — poll GET /contracts/{id} until settled. */
  extraction_pending?: boolean;
  /** True when Materials & ingredients extraction stayed incomplete after retries (browser upload only). */
  extraction_hold?: boolean;
  extraction_hold_message?: string | null;
  /** Full contract row (same shape as GET /contracts/{id}) */
  contract?: ContractResponse;
  document?: {
    id: string;
    contract_id: string;
    file_name: string;
    file_path: string;
    mime_type: string;
    file_size: number;
    version: string;
    uploaded_at: string;
    uploaded_by: string | null;
  } | null;
  document_url?: string | null;
  terms?: ContractTermResponse[];
  extracted_ingredients?: ContractPreviewResponse['extracted_ingredients'];
  review_stats?: ContractPreviewResponse['review_stats'];
}

export interface ContractRawExtractResponse {
  vendor_name: string | null;
  contract_type_slug: string | null; // master|po|amendment|renewal
  start_date: string | null; // ISO YYYY-MM-DD
  end_date: string | null; // ISO YYYY-MM-DD
  contract_title: string | null;
  message?: string | null;
}

/** GET /contracts/summary — active (non-archived) contracts; same shape as backend ContractSummary. */
export interface ContractSummary {
  id: string;
  title: string;
  vendor_name: string | null;
  status: string;
  type: string;
  is_archived?: boolean;
}

export const fetchContractSummaries = async (): Promise<ContractSummary[]> => {
  return apiCall<ContractSummary[]>('/contracts/summary');
};

/** GET /ingredients/contract-extracted/contracts — contracts with at least one materials extracted line (Contract Extracted tab scope). */
export interface ContractWithExtractedMaterialsItem {
  id: string;
  title: string;
  vendor_name: string | null;
}

export const fetchContractsWithExtractedMaterials = async (): Promise<
  ContractWithExtractedMaterialsItem[]
> => {
  return apiCall<ContractWithExtractedMaterialsItem[]>(
    '/ingredients/contract-extracted/contracts'
  );
};

export type FetchContractsParams = {
  /** false = unarchived only (default); true = archived only */
  archived?: boolean;
  page?: number;
  page_size?: number;
};

// Fetch contracts (paginated). Pass archived: true for archived contracts only.
export const fetchContracts = async (
  params?: FetchContractsParams
): Promise<ContractResponse[]> => {
  const search = new URLSearchParams();
  search.set('page', String(params?.page ?? 1));
  search.set('page_size', String(params?.page_size ?? 100));
  search.set('archived', String(params?.archived ?? false));
  const response = await apiCall<{ items: ContractResponse[]; total: number }>(
    `/contracts?${search.toString()}`
  );
  return response.items;
};

// Fetch contract by ID
export const fetchContractById = async (id: string): Promise<ContractResponse | null> => {
  try {
    return await apiCall<ContractResponse>(`/contracts/${id}`);
  } catch {
    return null;
  }
};

// Fetch contract terms (API returns a JSON array, not { items })
export const fetchContractTerms = async (contractId: string): Promise<ContractTermResponse[]> => {
  try {
    const response = await apiCall<ContractTermResponse[] | { items: ContractTermResponse[] }>(
      `/contracts/${contractId}/terms?limit=100`
    );
    if (Array.isArray(response)) return response;
    if (response && typeof response === 'object' && 'items' in response && Array.isArray(response.items)) {
      return response.items;
    }
    return [];
  } catch {
    return [];
  }
};

// Fetch contract preview (for review page)
export const fetchContractPreview = async (contractId: string): Promise<ContractPreviewResponse | null> => {
  try {
    return await apiCall<ContractPreviewResponse>(`/contracts/${contractId}/preview`);
  } catch {
    return null;
  }
};

/** API row for contract extracted ingredients (snake_case). */
export interface ExtractedIngredientApiRow {
  id: string;
  contract_id: string;
  contract_title: string | null;
  vendor_name: string | null;
  extracted_name: string;
  line_category?: string | null;
  extracted_code: string | null;
  extracted_price: number | null;
  extracted_unit: string | null;
  minimum_order_quantity: number;
  minimum_order_quantity_unit: string;
  confidence: number | null;
  matched_ingredient_id: string | null;
  matched_ingredient_name: string | null;
  matched_ingredient_category?: string | null;
  match_score: number | null;
  status: string;
  extracted_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_notes?: string | null;
}

/** Map preview API term row to ContractTermResponse (snake_case from backend). */
export function mapPreviewTermToContractTerm(
  row: Record<string, unknown>,
  fallbackContractId: string
): ContractTermResponse {
  const ex = row.extracted_at;
  const extractedAt =
    typeof ex === 'string'
      ? ex
      : ex && typeof ex === 'object' && 'toISOString' in ex && typeof (ex as Date).toISOString === 'function'
        ? (ex as Date).toISOString()
        : '';
  const vb = row.verified_at;
  const verifiedAt =
    typeof vb === 'string'
      ? vb
      : vb && typeof vb === 'object' && 'toISOString' in vb && typeof (vb as Date).toISOString === 'function'
        ? (vb as Date).toISOString()
        : null;
  return {
    id: String(row.id),
    contract_id: String(row.contract_id ?? fallbackContractId),
    clause: String(row.clause ?? ''),
    category: String(row.category ?? ''),
    extracted_value: String(row.extracted_value ?? ''),
    confidence: Number(row.confidence ?? 0),
    page_ref: row.page_ref != null ? String(row.page_ref) : null,
    status: String(row.status ?? 'Needs Review'),
    extracted_at: extractedAt,
    verified_by: row.verified_by != null ? String(row.verified_by) : null,
    verified_at: verifiedAt,
  };
}

/** Map preview extracted ingredient to list row shape (snake_case from backend). */
export function mapPreviewIngredientToApiRow(
  row: Record<string, unknown>,
  contractId: string,
  contractTitle: string | null,
  vendorName: string | null
): ExtractedIngredientApiRow {
  const ea = row.extracted_at;
  const extractedAt =
    typeof ea === 'string'
      ? ea
      : ea && typeof ea === 'object' && 'toISOString' in ea && typeof (ea as Date).toISOString === 'function'
        ? (ea as Date).toISOString()
        : '';
  const rb = row.reviewed_at;
  const reviewedAt =
    typeof rb === 'string'
      ? rb
      : rb && typeof rb === 'object' && 'toISOString' in rb && typeof (rb as Date).toISOString === 'function'
        ? (rb as Date).toISOString()
        : null;
  return {
    id: String(row.id),
    contract_id: contractId,
    contract_title: contractTitle,
    vendor_name: vendorName,
    extracted_name: String(row.extracted_name ?? ''),
    line_category:
      row.line_category != null && String(row.line_category).trim() !== ''
        ? String(row.line_category)
        : null,
    extracted_code: row.extracted_code != null ? String(row.extracted_code) : null,
    extracted_price:
      row.extracted_price != null && row.extracted_price !== '' ? Number(row.extracted_price) : null,
    extracted_unit: row.extracted_unit != null ? String(row.extracted_unit) : null,
    minimum_order_quantity:
      row.minimum_order_quantity != null && row.minimum_order_quantity !== ''
        ? Number(row.minimum_order_quantity)
        : 0,
    minimum_order_quantity_unit:
      row.minimum_order_quantity_unit != null && String(row.minimum_order_quantity_unit).trim() !== ''
        ? String(row.minimum_order_quantity_unit)
        : '0',
    confidence: row.confidence != null ? Number(row.confidence) : null,
    matched_ingredient_id: row.matched_ingredient_id != null ? String(row.matched_ingredient_id) : null,
    matched_ingredient_name:
      row.matched_ingredient_name != null ? String(row.matched_ingredient_name) : null,
    match_score: row.match_score != null ? Number(row.match_score) : null,
    status: String(row.status ?? 'Pending Review'),
    extracted_at: extractedAt,
    reviewed_by: row.reviewed_by != null ? String(row.reviewed_by) : null,
    reviewed_at: reviewedAt,
    review_notes: row.review_notes != null ? String(row.review_notes) : null,
  };
}

/** Map paginated contract-extracted list row → shape used by HITL / preview helpers. */
export function mapContractExtractedApiToExtractedIngredientApiRow(
  row: ContractExtractedApiRow
): ExtractedIngredientApiRow {
  return {
    id: String(row.id),
    contract_id: String(row.contract_id),
    contract_title: row.contract_title ?? null,
    vendor_name: row.vendor_name ?? null,
    extracted_name: row.extracted_name,
    line_category: row.line_category ?? null,
    extracted_code: row.extracted_code ?? null,
    extracted_price: row.extracted_price != null ? Number(row.extracted_price) : null,
    extracted_unit: row.extracted_unit ?? null,
    minimum_order_quantity: Number(row.minimum_order_quantity ?? 0),
    minimum_order_quantity_unit:
      row.minimum_order_quantity_unit != null && String(row.minimum_order_quantity_unit).trim() !== ''
        ? String(row.minimum_order_quantity_unit)
        : '0',
    confidence: row.confidence ?? null,
    matched_ingredient_id: row.matched_ingredient_id ?? null,
    matched_ingredient_name: row.matched_ingredient_name ?? null,
    matched_ingredient_category: row.matched_ingredient_category ?? null,
    match_score: row.match_score ?? null,
    status: row.status,
    extracted_at: row.extracted_at,
    reviewed_by: row.reviewed_by != null ? String(row.reviewed_by) : null,
    reviewed_at: row.reviewed_at ?? null,
    review_notes: null,
  };
}

async function fetchContractExtractedPagesAsApiRows(params: {
  status?: string;
  pageSize?: number;
}): Promise<ExtractedIngredientApiRow[]> {
  const pageSize = params.pageSize ?? 500;
  let page = 1;
  const out: ExtractedIngredientApiRow[] = [];
  let total = Infinity;
  while (out.length < total) {
    const st = params.status ? `&status=${encodeURIComponent(params.status)}` : '';
    const res = await apiCall<{
      items: ContractExtractedApiRow[];
      total: number;
      page: number;
      page_size: number;
    }>(`/ingredients/contract-extracted?page=${page}&page_size=${pageSize}${st}`);
    for (const item of res.items) {
      out.push(mapContractExtractedApiToExtractedIngredientApiRow(item));
    }
    total = res.total ?? out.length;
    if (res.items.length === 0 || res.items.length < pageSize) break;
    page += 1;
  }
  return out;
}

/** Pending review — uses `/ingredients/contract-extracted` (canonical). */
export const fetchPendingExtractedIngredients = async (): Promise<ExtractedIngredientApiRow[]> => {
  return fetchContractExtractedPagesAsApiRows({ status: 'Pending Review' });
};

/** All extracted lines from active contracts; optional status filter. */
export const fetchExtractedIngredientsUnarchived = async (
  status?: string
): Promise<ExtractedIngredientApiRow[]> => {
  return fetchContractExtractedPagesAsApiRows({ status });
};

export const linkExtractedToExistingIngredient = async (
  extractedId: string,
  ingredientId: string
): Promise<void> => {
  await apiCall(`/ingredients/contract-extracted/${extractedId}/link`, {
    method: 'POST',
    body: JSON.stringify({ ingredient_id: ingredientId }),
  });
};

export const createIngredientFromExtractedApi = async (
  extractedId: string,
  opts?: { code?: string; category?: string }
): Promise<void> => {
  await apiCall(`/ingredients/contract-extracted/${extractedId}/create-new`, {
    method: 'POST',
    body: JSON.stringify({
      category: opts?.category,
      ...(opts?.code?.trim() ? { code: opts.code.trim() } : {}),
    }),
  });
};

export const ignoreExtractedIngredientApi = async (extractedId: string): Promise<void> => {
  await apiCall(`/ingredients/contract-extracted/${extractedId}/ignore`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
};

function formatUploadErrorDetail(detail: unknown): string {
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((e: { msg?: string; loc?: unknown }) => e?.msg)
      .filter(Boolean)
      .join('; ');
  }
  if (detail !== null && typeof detail === 'object') {
    return JSON.stringify(detail);
  }
  return 'Upload failed';
}

// Raw header extraction (POST /contracts/raw-extract)
export const rawExtractContractHeader = async (
  formData: FormData
): Promise<ContractRawExtractResponse> => {
  const url = `${API_BASE_URL}/contracts/raw-extract`;
  const headers: Record<string, string> = {};
  const token = getAuthToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: formData, // Don't set Content-Type for FormData
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Raw extraction failed' }));
    const detail = (error as { detail?: unknown }).detail;
    throw new Error(formatUploadErrorDetail(detail ?? `HTTP ${response.status}`));
  }

  return response.json();
};

// Upload contract with file (POST /contracts/upload — creates contract + runs extraction)
export const uploadContract = async (
  formData: FormData,
  opts?: { idempotencyKey?: string }
): Promise<ContractUploadResponse> => {
  const url = `${API_BASE_URL}/contracts/upload`;
  const headers: Record<string, string> = {};
  const token = getAuthToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  if (opts?.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: formData, // Don't set Content-Type for FormData
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Upload failed' }));
    const detail = (error as { detail?: unknown }).detail;
    throw new Error(formatUploadErrorDetail(detail ?? `HTTP ${response.status}`));
  }

  return response.json();
};

/**
 * POST /contracts/procurement-sync — reads new PDFs from Backend/data/procurement_mock/{connector}/.
 * The server processes every not-yet-imported file sequentially (filename order) in one background run.
 */
export const syncProcurementContract = async (
  connector: 'sap-ariba' | 'coupa'
): Promise<ContractUploadResponse> => {
  return apiCall<ContractUploadResponse>('/contracts/procurement-sync', {
    method: 'POST',
    body: JSON.stringify({ connector }),
  });
};

/** GET /connectors — procurement connector cards + recent sync rows */
export interface ConnectorCardApi {
  id: string;
  name: string;
  provider: string;
  purpose?: string | null;
  category: string;
  status: 'Connected' | 'Syncing' | 'Disconnected' | 'Error';
  last_sync: string;
  records_synced: number;
  total_records?: number | null;
  sync_direction: string;
  additional_info?: string | null;
  mini_log: string[];
  sync_supported: boolean;
}

export interface ConnectorSyncActivityApi {
  connector: string;
  sync_type: string;
  status: string;
  records_pulled: number;
  records_created: number;
  records_updated: number;
  duration: string;
  timestamp: string;
}

export interface ConnectorsOverviewApi {
  connectors: ConnectorCardApi[];
  recent_sync_activity: ConnectorSyncActivityApi[];
}

export const fetchConnectorsOverview = async (): Promise<ConnectorsOverviewApi> => {
  return apiCall<ConnectorsOverviewApi>('/connectors');
};

/** GET /contracts/{id}/agent/status — LangGraph phase, HITL, cross-check, LLM policy */
export interface ContractAgentStatusResponse {
  contract_id: string;
  agent_pipeline_phase?: string | null;
  agent_hitl?: Record<string, unknown> | null;
  agent_cross_check_warnings: string[];
  agent_cross_check_severity?: string | null;
  agent_graph_trace: string[];
  agent_llm_policy?: Record<string, unknown> | null;
  contract_status?: string | null;
}

export const fetchContractAgentStatus = async (
  contractId: string
): Promise<ContractAgentStatusResponse> => {
  return apiCall<ContractAgentStatusResponse>(`/contracts/${contractId}/agent/status`);
};

export interface ContractAgentResumeBody {
  vendor_id?: string | null;
  title?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  strict_materials_extraction?: boolean | null;
}

export interface ContractAgentResumeAcceptedResponse {
  contract_id: string;
  message: string;
  extraction_pending: boolean;
}

/** POST /contracts/{id}/agent/resume — continue extraction after HITL pause (PDF already stored) */
export const resumeContractAgent = async (
  contractId: string,
  body?: ContractAgentResumeBody
): Promise<ContractAgentResumeAcceptedResponse> => {
  return apiCall<ContractAgentResumeAcceptedResponse>(`/contracts/${contractId}/agent/resume`, {
    method: 'POST',
    body: JSON.stringify(body ?? {}),
  });
};

// Create contract (without file)
export const createContract = async (data: ContractCreate): Promise<ContractResponse> => {
  return apiCall<ContractResponse>('/contracts', {
    method: 'POST',
    body: JSON.stringify(data),
  });
};

/** PATCH /contracts/terms/{term_id} — verify, dispute, etc. */
export const patchContractTerm = async (
  termId: string,
  body: { status?: string; clause?: string; extracted_value?: string; confidence?: number }
): Promise<ContractTermResponse> => {
  return apiCall<ContractTermResponse>(`/contracts/terms/${termId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
};

/** Must match backend CheckConstraint on contract_terms.category */
export const CONTRACT_TERM_CATEGORIES = [
  'Pricing',
  'Volume',
  'Delivery',
  'Quality',
  'Payment',
  'Penalty',
] as const;

export type ContractTermCategory = (typeof CONTRACT_TERM_CATEGORIES)[number];

export interface ContractTermCreateBody {
  clause: string;
  category: ContractTermCategory | string;
  extracted_value: string;
  confidence: number;
  page_ref?: string | null;
  status?: string;
}

/** POST /contracts/{contract_id}/terms — add a term (body.contract_id must match path). */
export const createContractTerm = async (
  contractId: string,
  body: ContractTermCreateBody
): Promise<ContractTermResponse> => {
  return apiCall<ContractTermResponse>(`/contracts/${contractId}/terms`, {
    method: 'POST',
    body: JSON.stringify({
      contract_id: contractId,
      clause: body.clause.trim(),
      category: body.category,
      extracted_value: body.extracted_value,
      confidence: body.confidence,
      page_ref: body.page_ref?.trim() || undefined,
      status: body.status ?? 'Needs Review',
    }),
  });
};

// Approve all terms
export const approveAllTerms = async (contractId: string): Promise<any> => {
  return apiCall(`/contracts/${contractId}/approve-all-terms`, {
    method: 'POST',
  });
};

/** Azure SAS URL (contracts_azure). Returns `url`; `document_url` alias for older callers. */
export const getContractDocumentUrl = async (
  contractId: string
): Promise<{ url: string; document_url: string; expires_at?: string }> => {
  const r = await apiCall<{ url: string; expires_at?: string }>(
    `/contracts/${contractId}/document-url`
  );
  return { ...r, document_url: r.url };
};

/** Stream PDF from local disk (contracts router). Returns a blob: URL — revoke when unmounting. */
export async function fetchContractPdfObjectUrl(contractId: string): Promise<string | null> {
  const token = getAuthToken();
  if (!token) return null;
  const url = `${API_BASE_URL}/contracts/${contractId}/pdf`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) return null;
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

export const fetchContractExtractedIngredients = async (
  contractId: string,
  status?: string
): Promise<ExtractedIngredientApiRow[]> => {
  const q = status ? `?status=${encodeURIComponent(status)}` : '';
  return apiCall<ExtractedIngredientApiRow[]>(
    `/contracts/${contractId}/extracted-ingredients${q}`
  );
};

// Delete contract (soft-delete / archive)
export const deleteContract = async (contractId: string): Promise<{ message: string }> => {
  return apiCall<{ message: string }>(`/contracts/${contractId}`, {
    method: 'DELETE',
  });
};

/** Re-run AI extraction (clears terms & extracted ingredients, then processes PDF). */
export const reprocessContract = async (
  contractId: string
): Promise<{ message: string; extraction?: unknown }> => {
  return apiCall(`/contracts/${contractId}/reprocess`, {
    method: 'POST',
  });
};

// ==========================================
// VENDORS API
// ==========================================

/** Period key (e.g. Apr-2026) -> BOM-aggregated vendor spend. */
export type VendorTotalSpendByPeriod = Record<string, number>;

export function sumVendorSpendByPeriod(
  spend: VendorTotalSpendByPeriod | number | null | undefined,
): number {
  if (spend == null) return 0;
  if (typeof spend === 'number') return spend;
  return Object.values(spend).reduce((a, b) => a + (Number(b) || 0), 0);
}

export interface VendorResponse {
  id: string;
  code: string;
  name: string;
  category: string;
  status: string;
  contact_name: string | null;
  contact_email: string | null;
  phone: string | null;
  address: string | null;
  country: string | null;
  contract_count: number;
  total_spend: VendorTotalSpendByPeriod;
  risk_score: number;
  last_activity: string;
  created_at: string;
}

export const fetchVendors = async (): Promise<VendorResponse[]> => {
  const response = await apiCall<{ items: VendorResponse[] }>('/vendors?page=1&page_size=100');
  return response.items;
};

export const fetchVendorById = async (id: string): Promise<VendorResponse | null> => {
  try {
    return await apiCall<VendorResponse>(`/vendors/${id}`);
  } catch {
    return null;
  }
};

export interface VendorCreate {
  code: string;
  name: string;
  category: string;
  status: string;
  contact_name?: string;
  contact_email?: string;
  phone?: string;
  address?: string;
  country?: string;
}

export const createVendor = async (data: VendorCreate): Promise<VendorResponse> => {
  return apiCall<VendorResponse>('/vendors', {
    method: 'POST',
    body: JSON.stringify(data),
  });
};

export const updateVendor = async (id: string, data: Partial<VendorCreate>): Promise<VendorResponse> => {
  return apiCall<VendorResponse>(`/vendors/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
};

export const deleteVendor = async (id: string): Promise<void> => {
  await apiCall(`/vendors/${id}`, {
    method: 'DELETE',
  });
};

export const fetchVendorContracts = async (vendorId: string): Promise<ContractResponse[]> => {
  return apiCall<ContractResponse[]>(`/vendors/${vendorId}/contracts`);
};

export const fetchVendorCostModels = async (vendorId: string): Promise<any[]> => {
  return apiCall<any[]>(`/vendors/${vendorId}/cost-models`);
};

// ==========================================
// PRODUCTS API
// ==========================================

/** Matches backend `ProductResponse` (list/detail). */
export interface ProductResponse {
  id: string;
  sku: string;
  name: string;
  category: string;
  mapping_type: string;
  primary_vendor_id: string | null;
  primary_vendor_name: string | null;
  status: string;
  unit_cost: number | null;
  target_cost: number | null;
  margin: number | null;
  ingredient_count: number;
  last_updated: string;
  created_at: string;
  created_by?: string | null;
}

export type FetchProductsParams = {
  /** Per request; backend allows at most 100. */
  pageSize?: number;
  /** Safety cap on how many pages to load (default 50 → up to 5000 products). */
  maxPages?: number;
};

/**
 * List products for dropdowns etc. Uses page_size ≤ 100 per request (backend `le=100`).
 * Fetches further pages when `total_pages` > 1 until empty or `maxPages` is reached.
 */
export const fetchProducts = async (params?: FetchProductsParams): Promise<ProductResponse[]> => {
  const pageSize = Math.min(Math.max(1, params?.pageSize ?? 100), 100);
  const maxPages = params?.maxPages ?? 50;
  const first = await apiCall<{
    items: ProductResponse[];
    total_pages: number;
  }>(`/products?page=1&page_size=${pageSize}`);
  const all = [...first.items];
  const lastPage = Math.min(first.total_pages, maxPages);
  for (let page = 2; page <= lastPage; page++) {
    const r = await apiCall<{ items: ProductResponse[] }>(
      `/products?page=${page}&page_size=${pageSize}`
    );
    all.push(...r.items);
    if (r.items.length === 0) break;
  }
  return all;
};

// ==========================================
// INGREDIENTS API
// ==========================================

export const fetchIngredients = async (): Promise<any[]> => {
  const response = await apiCall<{ items: any[] }>('/ingredients?page=1&page_size=500');
  return response.items;
};

export interface IngredientSummaryResponse {
  master_ingredient_count: number;
  extracted_pending_count: number;
  extracted_linked_count: number;
  extracted_created_new_count: number;
  extracted_ignored_count: number;
  extracted_total_count: number;
  unmapped_count: number;
}

export const fetchIngredientSummary = async (): Promise<IngredientSummaryResponse> => {
  return apiCall<IngredientSummaryResponse>('/ingredients/summary');
};

/** Map paginated list item (snake_case) to UI Ingredient shape. */
export function mapApiIngredientListItemToUi(row: Record<string, unknown>): Ingredient {
  // Use master ``current_price`` for $/``unit`` when the API sends it. ``display_price`` is the lowest
  // *numeric* active vendor quote and can disagree (e.g. different UoM) — that caused e.g. $0.5/L on
  // the master row while the UI showed $1.2 from another source.
  const rawMaster = row.current_price;
  const hasMaster = rawMaster !== null && rawMaster !== undefined && rawMaster !== '';
  const masterNum = hasMaster ? Number(rawMaster) : NaN;
  const rawDisplay = row.display_price;
  const hasDisplay = rawDisplay !== null && rawDisplay !== undefined && rawDisplay !== '';
  const displayNum = hasDisplay ? Number(rawDisplay) : NaN;
  const currentPrice =
    hasMaster && Number.isFinite(masterNum) ? masterNum : hasDisplay && Number.isFinite(displayNum) ? displayNum : 0;
  const pct = row.price_change_pct ?? row.price_change ?? 0;
  const lu = row.last_updated;
  return {
    id: String(row.id),
    name: String(row.name ?? ''),
    code: String(row.code ?? ''),
    category: String(row.category ?? ''),
    unit: String(row.unit ?? ''),
    currentPrice,
    previousPrice: Number(row.previous_price ?? 0),
    priceChange: Number(pct ?? 0),
    vendor: String(row.primary_vendor_name ?? row.primary_vendor ?? ''),
    origin: String(row.origin ?? ''),
    status: row.status as Ingredient['status'],
    lastUpdated: typeof lu === 'string' ? lu.slice(0, 10) : '',
  };
}

export const fetchIngredientsForList = async (): Promise<Ingredient[]> => {
  const response = await apiCall<{ items: Record<string, unknown>[] }>('/ingredients?page=1&page_size=500');
  return response.items.map(mapApiIngredientListItemToUi);
};

export const deleteIngredient = async (id: string): Promise<void> => {
  await apiCall(`/ingredients/${id}`, { method: 'DELETE' });
};

export interface ContractExtractedApiRow {
  id: string;
  contract_id: string;
  contract_title: string | null;
  vendor_id: string | null;
  vendor_name: string | null;
  extracted_name: string;
  line_category?: string | null;
  extracted_code: string | null;
  extracted_price: number | null;
  extracted_unit: string | null;
  minimum_order_quantity: number;
  minimum_order_quantity_unit: string;
  confidence: number | null;
  matched_ingredient_id: string | null;
  matched_ingredient_name: string | null;
  matched_ingredient_category?: string | null;
  match_score: number | null;
  match_tier: string;
  status: string;
  extracted_at: string;
  reviewed_by: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
}

function mapExtractedApiToUi(row: ContractExtractedApiRow): ContractExtractedIngredient {
  return {
    id: row.id,
    contractId: row.contract_id,
    contractTitle: row.contract_title ?? '',
    vendorName: row.vendor_name ?? '',
    extractedName: row.extracted_name,
    lineCategory: row.line_category ?? null,
    extractedCode: row.extracted_code ?? '',
    extractedPrice: row.extracted_price != null ? Number(row.extracted_price) : null,
    extractedUnit: row.extracted_unit ?? '',
    minimumOrderQuantity:
      row.minimum_order_quantity != null ? Number(row.minimum_order_quantity) : 0,
    minimumOrderQuantityUnit:
      row.minimum_order_quantity_unit != null && String(row.minimum_order_quantity_unit).trim() !== ''
        ? String(row.minimum_order_quantity_unit)
        : '0',
    confidence: row.confidence ?? 0,
    matchedIngredientId:
      row.matched_ingredient_id != null && String(row.matched_ingredient_id).trim() !== ''
        ? String(row.matched_ingredient_id)
        : null,
    matchedIngredientName: row.matched_ingredient_name ?? null,
    matchedIngredientCategory: row.matched_ingredient_category ?? null,
    matchScore: row.match_score ?? 0,
    status: row.status as ContractExtractedIngredient['status'],
    extractedAt: row.extracted_at,
    reviewedBy: row.reviewed_by_name,
    reviewedAt: row.reviewed_at,
  };
}

export type FetchContractExtractedIngredientsParams = {
  /** Server filter: extracted rows for this contract only */
  contractId?: string;
  /** Server filter: Pending Review | Linked | Created New | Ignored */
  status?: string;
};

/** GET /ingredients/contract-extracted — all pages (materials & ingredients lines, active contracts). */
export const fetchAllContractExtractedIngredients = async (
  opts?: FetchContractExtractedIngredientsParams
): Promise<ContractExtractedIngredient[]> => {
  const pageSize = 500;
  let page = 1;
  const all: ContractExtractedIngredient[] = [];
  let total = Infinity;
  const buildQuery = (p: number) => {
    const qs = new URLSearchParams();
    qs.set('page', String(p));
    qs.set('page_size', String(pageSize));
    if (opts?.status) qs.set('status', opts.status);
    if (opts?.contractId) qs.set('contract_id', opts.contractId);
    return qs.toString();
  };
  while (all.length < total) {
    const res = await apiCall<{
      items: ContractExtractedApiRow[];
      total: number;
    }>(`/ingredients/contract-extracted?${buildQuery(page)}`);
    all.push(...res.items.map(mapExtractedApiToUi));
    total = res.total;
    if (res.items.length === 0 || res.items.length < pageSize) break;
    page += 1;
  }
  return all;
};

export const fetchUnmappedIngredientsApi = async (): Promise<UnmappedIngredient[]> => {
  const rows = await apiCall<
    Array<{
      id: string;
      name: string;
      code: string | null;
      category: string | null;
      unit: string | null;
      current_price: number | null;
      ingredient_id: string | null;
      created_at: string;
    }>
  >('/ingredients/unmapped');
  return rows.map((u) => ({
    id: u.id,
    name: u.name,
    code: u.code ?? '',
    category: u.category ?? '',
    unit: u.unit ?? '',
    currentPrice: Number(u.current_price ?? 0),
    createdAt: u.created_at,
    ingredientId: u.ingredient_id,
  }));
};

export const assignVendorToUnmappedApi = async (
  unmappedId: string,
  vendorId: string,
  ingredientId?: string | null
): Promise<void> => {
  await apiCall(`/ingredients/unmapped/${unmappedId}/assign-vendor`, {
    method: 'POST',
    body: JSON.stringify({
      vendor_id: vendorId,
      ...(ingredientId ? { ingredient_id: ingredientId } : {}),
    }),
  });
};

export const linkExtractedToExistingApi = async (
  extractedId: string,
  ingredientId: string
): Promise<void> => {
  await apiCall(`/ingredients/contract-extracted/${extractedId}/link`, {
    method: 'POST',
    body: JSON.stringify({ ingredient_id: ingredientId }),
  });
};

export const createNewFromExtractedApi = async (
  extractedId: string,
  payload: { category: string; code?: string | null }
): Promise<void> => {
  await apiCall(`/ingredients/contract-extracted/${extractedId}/create-new`, {
    method: 'POST',
    body: JSON.stringify({
      category: payload.category,
      ...(payload.code?.trim() ? { code: payload.code.trim() } : {}),
    }),
  });
};

export const ignoreExtractedApi = async (extractedId: string): Promise<void> => {
  await apiCall(`/ingredients/contract-extracted/${extractedId}/ignore`, { method: 'POST', body: JSON.stringify({}) });
};

/** All ingredient–vendor price sources (snake_case from API). */
export interface VendorSourceApiRow {
  id: string;
  ingredient_id: string;
  vendor_id: string;
  vendor_name: string | null;
  contract_id: string | null;
  contract_ref: string | null;
  price: number;
  unit: string;
  is_primary: boolean;
}

/** Normalized for product form / UI (camelCase). */
export interface VendorSourceRow {
  id: string;
  ingredientId: string;
  vendorId: string;
  vendorName: string;
  contractId: string | null;
  contractRef: string | null;
  price: number;
  unit: string;
  isPrimary: boolean;
}

export const fetchAllVendorSources = async (): Promise<VendorSourceRow[]> => {
  const rows = await apiCall<VendorSourceApiRow[]>('/ingredients/vendor-sources/all');
  return rows.map((s) => ({
    id: s.id,
    ingredientId: s.ingredient_id,
    vendorId: s.vendor_id,
    vendorName: s.vendor_name ?? '',
    contractId: s.contract_id ?? null,
    contractRef: s.contract_ref ?? null,
    price: Number(s.price),
    unit: s.unit,
    isPrimary: Boolean(s.is_primary),
  }));
};

export const fetchIngredientById = async (id: string): Promise<any | null> => {
  try {
    return await apiCall(`/ingredients/${id}`);
  } catch {
    return null;
  }
};

/** Matches backend IngredientCreate (snake_case). */
export interface IngredientCreateApiBody {
  code: string;
  name: string;
  category: string;
  unit: string;
  current_price?: number | null;
  primary_vendor?: string | null;
  origin?: string | null;
  status?: string;
  vendor_id?: string | null;
  contract_id?: string | null;
}

/** Matches backend IngredientUpdate fields used by the form. */
export type IngredientUpdateApiBody = Partial<{
  name: string;
  category: string;
  unit: string;
  current_price: number | null;
  primary_vendor: string | null;
  origin: string | null;
  status: string;
  vendor_id: string | null;
  contract_id: string | null;
}>;

export const createIngredientApi = async (body: IngredientCreateApiBody): Promise<Record<string, unknown>> => {
  return apiCall<Record<string, unknown>>('/ingredients', {
    method: 'POST',
    body: JSON.stringify(body),
  });
};

export const updateIngredientApi = async (
  id: string,
  body: IngredientUpdateApiBody
): Promise<Record<string, unknown>> => {
  return apiCall<Record<string, unknown>>(`/ingredients/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
};

export interface IngredientDetailApiResponse {
  ingredient: Record<string, unknown>;
  tab_counts: { vendor_sources: number; product_usages: number };
  sourcing: {
    active_vendor_count: number;
    lowest_price: number | null;
    highest_price: number | null;
    price_spread_pct: number | null;
    sourcing_risk: string;
  };
  price_trend: {
    current_price: number | null;
    previous_price: number | null;
    change_pct: number | null;
  };
  derived_status: string;
}

export const fetchIngredientDetailApi = async (id: string): Promise<IngredientDetailApiResponse | null> => {
  try {
    return await apiCall<IngredientDetailApiResponse>(`/ingredients/${id}/detail`);
  } catch {
    return null;
  }
};

/** Vendor sources for one ingredient (normalized for UI). */
export interface IngredientVendorSourceRow {
  id: string;
  vendorId: string;
  vendorName: string;
  contractId: string | null;
  contractRef: string;
  price: number;
  unit: string;
  isPrimary: boolean;
  status: string;
  leadTimeDays: number;
  moq: number;
  moqUnit: string;
  lastNegotiated: string | null;
  isBestPrice?: boolean;
  pctVsBest?: number | null;
  rangeMin?: number | null;
  rangeMax?: number | null;
}

/** Full vendor source row from GET/PATCH `/ingredients/{id}/vendor-sources` (not the slim `/vendor-sources/all` list). */
type IngredientVendorSourceDetailApiRow = {
  id: string;
  vendor_id: string;
  vendor_name: string | null;
  contract_id: string | null;
  contract_ref: string | null;
  price: number;
  unit: string;
  is_primary: boolean;
  status: string;
  lead_time_days: number;
  moq: number;
  moq_unit: string | null;
  last_negotiated: string | null;
  is_best_price?: boolean;
  pct_vs_best?: number | null;
  range_min?: number | null;
  range_max?: number | null;
};

function mapVendorSourceApiToRow(vs: IngredientVendorSourceDetailApiRow): IngredientVendorSourceRow {
  return {
    id: vs.id,
    vendorId: vs.vendor_id,
    vendorName: vs.vendor_name ?? '',
    contractId: vs.contract_id,
    contractRef: vs.contract_ref ?? '—',
    price: Number(vs.price),
    unit: vs.unit,
    isPrimary: vs.is_primary,
    status: vs.status,
    leadTimeDays: vs.lead_time_days,
    moq: Number(vs.moq),
    moqUnit: vs.moq_unit ?? '',
    lastNegotiated: vs.last_negotiated,
    isBestPrice: Boolean(vs.is_best_price),
    pctVsBest: vs.pct_vs_best ?? null,
    rangeMin: vs.range_min ?? null,
    rangeMax: vs.range_max ?? null,
  };
}

export const fetchIngredientVendorSources = async (ingredientId: string): Promise<IngredientVendorSourceRow[]> => {
  const rows = await apiCall<IngredientVendorSourceDetailApiRow[]>(`/ingredients/${ingredientId}/vendor-sources`);
  return rows.map(mapVendorSourceApiToRow);
};

/** PATCH body for `/ingredients/{id}/vendor-sources/{source_id}` (matches backend VendorSourceUpdate). */
export type VendorSourceUpdateBody = {
  price?: number;
  lead_time_days?: number;
  moq?: number;
  moq_unit?: string | null;
  status?: string;
  is_primary?: boolean;
  contract_id?: string | null;
};

export type LinkableContractOption = { id: string; title: string };

/** Contracts with an extracted materials line whose name exactly matches `ingredientName` for this vendor. */
export const fetchLinkableContractsForVendorSource = async (
  vendorId: string,
  ingredientName: string
): Promise<LinkableContractOption[]> => {
  const params = new URLSearchParams({
    vendor_id: vendorId,
    ingredient_name: ingredientName.trim(),
  });
  return apiCall<LinkableContractOption[]>(`/ingredients/vendor-sources/linkable-contracts?${params.toString()}`);
};

export const updateIngredientVendorSource = async (
  ingredientId: string,
  sourceId: string,
  body: VendorSourceUpdateBody
): Promise<IngredientVendorSourceRow> => {
  const vs = await apiCall<IngredientVendorSourceDetailApiRow>(`/ingredients/${ingredientId}/vendor-sources/${sourceId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
  return mapVendorSourceApiToRow(vs);
};

/** POST body for `/ingredients/{id}/vendor-sources` (matches backend VendorSourceCreate). */
export type VendorSourceCreateBody = {
  vendor_id: string;
  contract_id?: string | null;
  price: number;
  unit: string;
  is_primary?: boolean;
  lead_time_days?: number;
  moq?: number;
  moq_unit?: string | null;
  status?: string;
};

export const createIngredientVendorSource = async (
  ingredientId: string,
  body: VendorSourceCreateBody
): Promise<IngredientVendorSourceRow> => {
  const vs = await apiCall<IngredientVendorSourceDetailApiRow>(`/ingredients/${ingredientId}/vendor-sources`, {
    method: 'POST',
    body: JSON.stringify({
      ...body,
      status: 'Active',
    }),
  });
  return mapVendorSourceApiToRow(vs);
};

// ==========================================
// COST MODELS API
// ==========================================

export interface CostModelUploadResponse {
  cost_model_id: string;
  status: string;
  extraction_summary: {
    ingredients: number;
    manufacturing: number;
    freight: number;
    delivered_pricing: number;
    total_fob_price?: number;
    pricing_effective?: string;
    cost_model_status?: string;
  };
  message: string;
}

export interface CostModelBlobUploadResponse {
  cost_model_id: string;
  blob_name?: string | null;
  blob_url?: string | null;
  status: string;
  message: string;
}

export const uploadCostModelExcel = async (formData: FormData): Promise<CostModelUploadResponse> => {
  const url = `${API_BASE_URL}/cost-models/upload-excel`;
  const headers: Record<string, string> = {};
  const token = getAuthToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: formData, // Don't set Content-Type for FormData
  });

  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Upload failed' }));
    const d = (error as { detail?: unknown }).detail;
    const message =
      typeof d === 'string'
        ? d
        : Array.isArray(d)
          ? d.map((x: { msg?: string }) => x?.msg || JSON.stringify(x)).join('; ')
          : d != null
            ? JSON.stringify(d)
            : `HTTP ${response.status}`;
    throw new Error(message);
  }

  return response.json();
};

export type CostModelCreatePayload = {
  name: string;
  vendor_id: string;
  contract_id: string;
  product_id?: string | null;
  period?: string | null;
  region?: string | null;
  version?: string;
  /** Align with Excel flow so validation is not blocked as UPLOADED. */
  status?: string;
};

/** Create an empty cost model (e.g. manual entry instead of file upload). */
export const createCostModel = async (body: CostModelCreatePayload): Promise<{ id: string } & Record<string, unknown>> => {
  return apiCall(`/cost-models`, {
    method: 'POST',
    body: JSON.stringify({
      name: body.name,
      vendor_id: body.vendor_id,
      contract_id: body.contract_id,
      ...(body.product_id ? { product_id: body.product_id } : {}),
      ...(body.period ? { period: body.period } : {}),
      ...(body.region ? { region: body.region } : {}),
      version: body.version ?? 'v1.0',
      status: body.status ?? 'EXTRACTED',
    }),
  });
};

export type IngredientLineItemCreatePayload = {
  ingredient_name: string;
  ingredient_id?: string | null;
  /** Links the line to `contract_extracted_ingredients` for validation. */
  contract_extracted_ingredient_id?: string | null;
  quantity?: number;
  unit?: string | null;
  unit_cost?: number;
  units_per_case?: number;
  total_cost?: number;
};

export const createIngredientLineItem = async (
  costModelId: string,
  body: IngredientLineItemCreatePayload
): Promise<{ id: string } & Record<string, unknown>> => {
  return apiCall(`/cost-models/${costModelId}/ingredient-lines`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
};

export type ManufacturingLineItemCreatePayload = {
  item: string;
  cost?: number | null;
  prior_cost?: number | null;
  contract_extracted_ingredient_id?: string | null;
  validation_status?: string | null;
  review_status?: string | null;
};

export const createManufacturingLineItem = async (
  costModelId: string,
  body: ManufacturingLineItemCreatePayload
): Promise<{ id: string } & Record<string, unknown>> => {
  return apiCall(`/cost-models/${costModelId}/manufacturing-lines`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
};

export type FreightLineItemCreatePayload = {
  freight_location: string;
  freight_per_cs?: number | null;
  less_than_10000?: number | null;
  twenty_thousand?: number | null;
  ftl?: number | null;
  target_order_bracket?: string | null;
};

export const createFreightLineItem = async (
  costModelId: string,
  body: FreightLineItemCreatePayload
): Promise<{ id: string } & Record<string, unknown>> => {
  return apiCall(`/cost-models/${costModelId}/freight-lines`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
};

export const uploadCostModelBlob = async (formData: FormData): Promise<CostModelBlobUploadResponse> => {
  const url = `${API_BASE_URL}/cost-models/upload`;
  const headers: Record<string, string> = {};
  const token = getAuthToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const response = await fetch(url, { method: 'POST', headers, body: formData });
  if (!response.ok) {
    const error = await response.json().catch(() => ({ detail: 'Upload failed' }));
    const d = (error as { detail?: unknown }).detail;
    const message =
      typeof d === 'string'
        ? d
        : Array.isArray(d)
          ? d.map((x: { msg?: string }) => x?.msg || JSON.stringify(x)).join('; ')
          : d != null
            ? JSON.stringify(d)
            : `HTTP ${response.status}`;
    throw new Error(message);
  }
  return response.json();
};

export const extractCostModel = async (id: string): Promise<CostModelUploadResponse> => {
  return apiCall<CostModelUploadResponse>(`/cost-models/${id}/extract`, { method: 'POST' });
};

export const approveCostModel = async (id: string): Promise<any> => {
  return apiCall(`/cost-models/${id}/approve`, { method: 'POST' });
};

export const patchIngredientLineReview = async (
  lineId: string,
  body: { review_status: string; note?: string }
): Promise<any> => {
  return apiCall(`/ingredient-lines/${lineId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
};

export const patchManufacturingLineReview = async (
  lineId: string,
  body: { review_status: string; note?: string }
): Promise<any> => {
  return apiCall(`/manufacturing-lines/${lineId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
};

/** PATCH ingredient line — review and/or numeric fields (manual edit grid). */
export const patchIngredientLineItem = async (
  lineId: string,
  body: {
    review_status?: string;
    note?: string;
    quantity?: number;
    unit_cost?: number;
    units_per_case?: number;
    total_cost?: number;
  }
): Promise<any> => {
  return apiCall(`/ingredient-lines/${lineId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
};

export type ManualNextMonthIngredientsBody = {
  ingredients: Array<{
    ingredient_name: string;
    quantity?: number;
    unit_cost?: number;
    units_per_case?: number;
    total_cost?: number;
    unit?: string;
    notes?: string;
  }>;
};

/** Same workflow as upload-next-month: creates/reuses next-period model and applies ingredient rows + carried-forward sections. */
export const postManualNextMonthIngredients = async (
  sourceCostModelId: string,
  body: ManualNextMonthIngredientsBody
): Promise<{
  cost_model_id: string;
  filename: string;
  status: string;
  ingredients_count: number;
  manufacturing_count: number;
  freight_count: number;
  message: string;
  parsed_data: Record<string, unknown>;
}> => {
  return apiCall(`/cost-models/${sourceCostModelId}/manual-next-month-ingredients`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
};

export const uploadCostModelNextMonth = async (
  costModelId: string,
  formData: FormData
): Promise<{
  cost_model_id: string;
  filename: string;
  status: string;
  ingredients_count: number;
  manufacturing_count: number;
  freight_count: number;
  message: string;
  parsed_data: Record<string, unknown>;
}> => {
  const url = `${API_BASE_URL}/cost-models/${costModelId}/upload-next-month`;
  const headers: Record<string, string> = {};
  const token = getAuthToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const response = await fetch(url, { method: 'POST', headers, body: formData });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    const d = (err as { detail?: unknown }).detail;
    throw new Error(typeof d === 'string' ? d : `HTTP ${response.status}`);
  }
  return response.json();
};

/** List cost models. Backend uses `page` / `page_size` (not `limit`). Default: root rows only; set `showAllVersions` for every version in contract filters. */
export const fetchCostModels = async (opts?: {
  contractId?: string;
  page?: number;
  pageSize?: number;
  showAllVersions?: boolean;
}): Promise<{ items: any[]; total: number }> => {
  const page = opts?.page ?? 1;
  const pageSize = opts?.pageSize ?? 500;
  const q = new URLSearchParams({
    page: String(page),
    page_size: String(Math.min(pageSize, 500)),
  });
  if (opts?.contractId) q.set('contract_id', opts.contractId);
  if (opts?.showAllVersions) q.set('show_all_versions', 'true');
  const response = await apiCall<{ items: any[]; total: number }>(`/cost-models?${q.toString()}`);
  const items = Array.isArray(response.items) ? response.items : [];
  const total = typeof response.total === 'number' ? response.total : items.length;
  return { items, total };
};

/** All cost models in the same version chain as `id` (root + children), period-ascending. */
export const fetchCostModelVersions = async (id: string): Promise<any[]> => {
  const rows = await apiCall<any[]>(`/cost-models/${id}/versions`);
  return Array.isArray(rows) ? rows : [];
};

export const fetchCostModelById = async (id: string): Promise<any | null> => {
  try {
    return await apiCall(`/cost-models/${id}`);
  } catch {
    return null;
  }
};

export const deleteCostModel = async (id: string): Promise<{ message: string }> => {
  return apiCall<{ message: string }>(`/cost-models/${id}`, {
    method: 'DELETE',
  });
};

export const runCostModelValidation = async (
  id: string,
  nextMonthData: Record<string, unknown> = {},
  previousCostModelId?: string,
  mode: 'contract' | 'llm' | 'llm_auto' = 'contract'
): Promise<any> => {
  return apiCall<any>(`/cost-models/${id}/validate`, {
    method: 'POST',
    body: JSON.stringify({
      mode,
      next_month_data: nextMonthData,
      previous_cost_model_id: previousCostModelId ?? null,
    }),
  });
};

export const fetchCostModelValidationReport = async (id: string): Promise<any | null> => {
  try {
    return await apiCall<any>(`/cost-models/${id}/validation-report`);
  } catch {
    return null;
  }
};

/** Backend returns a JSON array of generic `CostModelLineItem`, not `{ items }`. Prefer detail `GET /cost-models/{id}` for typed line sections. */
export const fetchCostModelLineItems = async (costModelId: string): Promise<any[]> => {
  try {
    const response = await apiCall<any[] | { items: any[] }>(
      `/cost-models/${costModelId}/line-items?limit=1000`
    );
    if (Array.isArray(response)) return response;
    return response.items ?? [];
  } catch {
    return [];
  }
};

// ==========================================
// VALIDATIONS API
// ==========================================

export const fetchValidationReports = async (opts?: {
  page?: number;
  pageSize?: number;
}): Promise<any[]> => {
  const page = opts?.page ?? 1;
  const pageSize = opts?.pageSize ?? 100;
  const response = await apiCall<{ items: any[] }>(
    `/validations?page=${page}&page_size=${pageSize}`,
  );
  return response.items;
};

export const fetchValidationReportById = async (id: string): Promise<any> => {
  return apiCall(`/validations/${id}`);
};

// ==========================================
// DASHBOARD API (granular reads; mirrors Backend/app/api/routes/dashboard.py)
// ==========================================

export const fetchDashboardBundle = async (): Promise<DashboardBundleApi> => {
  return apiCall<DashboardBundleApi>('/dashboard');
};

/** Real KPI bundle (counts, 6‑month trends, MoM %). */
export const fetchDashboardKpis = async (): Promise<DashboardKpisApi> => {
  return apiCall<DashboardKpisApi>('/dashboard/kpis');
};

/** Pie + bar charts for cost_models.period Mon-YYYY (e.g. Jan-2025). */
export const fetchMonthDashboardAnalytics = async (
  month: number,
  year: number,
): Promise<MonthDashboardAnalyticsApi> => {
  const m = encodeURIComponent(String(month));
  const y = encodeURIComponent(String(year));
  return apiCall<MonthDashboardAnalyticsApi>(`/dashboard/month-analytics?month=${m}&year=${y}`);
};

/** Monthly PASSED / FLAGGED / PENDING for a calendar year (ingredient + manufacturing line items). */
export const fetchYearlyValidation = async (year: number): Promise<YearlyValidationApi> => {
  const y = encodeURIComponent(String(year));
  return apiCall<YearlyValidationApi>(`/dashboard/yearly-validation?year=${y}`);
};

/** Products target_cost vs unit_cost JSON; month e.g. Jan, year 2026. */
export const fetchCostEfficiency = async (month: string, year: number): Promise<CostEfficiencyApi> => {
  const m = encodeURIComponent(month);
  const y = encodeURIComponent(String(year));
  return apiCall<CostEfficiencyApi>(`/dashboard/cost-efficiency?month=${m}&year=${y}`);
};

export const fetchPendingActions = async (limit = 10): Promise<PendingActionsListApi> => {
  const l = encodeURIComponent(String(limit));
  return apiCall<PendingActionsListApi>(`/dashboard/pending-actions?limit=${l}`);
};

export const fetchRecentActivity = async (
  limit = 50,
  opts?: { entity_type?: string }
): Promise<ActivityApi[]> => {
  const params = new URLSearchParams();
  params.set('limit', String(limit));
  if (opts?.entity_type) {
    params.set('entity_type', opts.entity_type);
  }
  return apiCall<ActivityApi[]>(`/dashboard/recent-activity?${params.toString()}`);
};

export const fetchValidationStatusData = async (): Promise<ValidationStatusApi[]> => {
  return apiCall<ValidationStatusApi[]>('/dashboard/validation-status');
};

export const fetchMonthlyTrendData = async (months = 6): Promise<MonthlyTrendApi[]> => {
  return apiCall<MonthlyTrendApi[]>(`/dashboard/monthly-trends?months=${months}`);
};

export const fetchQuickShortcuts = async (): Promise<QuickShortcutApi[]> => {
  return apiCall<QuickShortcutApi[]>('/dashboard/quick-shortcuts');
};

export const fetchCostSavingsData = async (): Promise<CostSavingsApi[]> => {
  return apiCall<CostSavingsApi[]>('/dashboard/cost-savings');
};

export const fetchTopVendorSpend = async (
  month: string,
  year: number,
  limit = 5,
): Promise<TopVendorSpendApi[]> => {
  const m = encodeURIComponent(month);
  const y = encodeURIComponent(String(year));
  const l = encodeURIComponent(String(limit));
  return apiCall<TopVendorSpendApi[]>(`/dashboard/top-vendors?month=${m}&year=${y}&limit=${l}`);
};

export const fetchDashboardInsights = async (): Promise<DashboardInsightsApi> => {
  return apiCall<DashboardInsightsApi>('/dashboard/insights');
};

export const completeDashboardAction = async (actionId: string): Promise<{ message: string }> => {
  return apiCall<{ message: string }>(`/dashboard/actions/${actionId}/complete`, { method: 'PATCH' });
};

// ==========================================
// SEARCH API
// ==========================================

export interface SearchResult {
  id: string;
  type: 'Vendor' | 'Product' | 'Ingredient' | 'Contract' | 'Cost Model' | 'Validation';
  name: string;
  subtitle: string;
  path: string;
  status?: string;
}

/** Backend `/search` returns snake_case entity kinds and UUID ids */
interface FederatedSearchResultApi {
  type: string;
  id: string;
  name: string;
  subtitle?: string | null;
  status?: string | null;
  path: string;
}

const SEARCH_TYPE_FROM_API: Record<string, SearchResult['type']> = {
  vendor: 'Vendor',
  product: 'Product',
  ingredient: 'Ingredient',
  contract: 'Contract',
  cost_model: 'Cost Model',
  validation: 'Validation',
};

function normalizeSearchResult(r: FederatedSearchResultApi): SearchResult {
  const kind = r.type?.toLowerCase().replace(/-/g, '_') ?? '';
  const type = SEARCH_TYPE_FROM_API[kind] ?? 'Vendor';
  return {
    id: String(r.id),
    type,
    name: r.name,
    subtitle: r.subtitle ?? '',
    path: r.path,
    status: r.status ?? undefined,
  };
}

export const federatedSearch = async (query: string): Promise<SearchResult[]> => {
  if (!query || query.length < 2) return [];
  try {
    const response = await apiCall<{ results: FederatedSearchResultApi[] }>(
      `/search?q=${encodeURIComponent(query)}`
    );
    return (response.results ?? []).map(normalizeSearchResult);
  } catch {
    return [];
  }
};

// ==========================================
// NOTIFICATIONS & BADGES
// ==========================================

export interface Notification {
  id: string;
  type: 'success' | 'warning' | 'error' | 'info';
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  path?: string;
}

const NOTIF_TYPES = new Set(['success', 'warning', 'error', 'info']);

function normalizeNotification(raw: Record<string, unknown>): Notification {
  const t = String(raw.type ?? 'info').toLowerCase();
  const type = (NOTIF_TYPES.has(t) ? t : 'info') as Notification['type'];
  return {
    id: String(raw.id ?? ''),
    type,
    title: String(raw.title ?? ''),
    message: String(raw.message ?? ''),
    timestamp: String(raw.created_at ?? raw.timestamp ?? new Date().toISOString()),
    read: Boolean(raw.is_read ?? raw.read),
    path: raw.path != null && raw.path !== '' ? String(raw.path) : undefined,
  };
}

/** In-app bell: persisted workflow alerts from GET /dashboard/notifications */
export const fetchNotifications = async (): Promise<Notification[]> => {
  try {
    const response = await apiCall<Record<string, unknown>[] | { items?: unknown[] }>('/dashboard/notifications');
    const rows = Array.isArray(response) ? response : response.items;
    if (!Array.isArray(rows)) return [];
    return rows.map((r) => normalizeNotification(r as Record<string, unknown>)).filter((n) => n.id);
  } catch {
    return [];
  }
};

export const markNotificationReadApi = async (id: string): Promise<void> => {
  await apiCall(`/dashboard/notifications/${id}/read`, { method: 'PATCH' });
};

export const markAllNotificationsReadApi = async (): Promise<void> => {
  await apiCall('/dashboard/notifications/mark-all-read', { method: 'POST' });
};

export interface SidebarBadges {
  costModels: number;
  validation: number;
  contracts: number;
  ingredients: number;
}

interface SidebarBadgesApi {
  cost_models: number;
  validation: number;
  contracts: number;
  ingredients: number;
}

export const fetchSidebarBadges = async (): Promise<SidebarBadges> => {
  try {
    const raw = await apiCall<SidebarBadgesApi>('/dashboard/badges');
    return {
      costModels: raw.cost_models,
      validation: raw.validation,
      contracts: raw.contracts,
      ingredients: raw.ingredients,
    };
  } catch {
    return { costModels: 0, validation: 0, contracts: 0, ingredients: 0 };
  }
};
