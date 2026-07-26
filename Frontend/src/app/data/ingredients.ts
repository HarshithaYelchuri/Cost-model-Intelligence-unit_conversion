export interface Ingredient {
  id: string;
  name: string;
  code: string;
  category: string;
  unit: string;
  currentPrice: number;
  previousPrice: number;
  priceChange: number;
  vendor: string;
  origin: string;
  status: 'Available' | 'Limited' | 'Unavailable';
  lastUpdated: string;
  vendorSources?: IngredientVendorSource[];
}

// Multi-vendor sourcing: each ingredient can be supplied by multiple vendors
export interface IngredientVendorSource {
  id: string;
  ingredientId: string;
  vendorId: string;
  vendorName: string;
  price: number;
  unit: string;
  contractRef: string;
  contractId: string;
  isPrimary: boolean;
  leadTimeDays: number;
  moq: number; // minimum order quantity
  moqUnit: string;
  lastNegotiated: string;
  status: 'Active' | 'Inactive' | 'Pending';
}

// Contract extraction: ingredients extracted from contracts via AI
export interface ContractExtractedIngredient {
  id: string;
  contractId: string;
  contractTitle: string;
  vendorName: string;
  /** AI/contract line text name (from LLM `ingredient_name` / `name`). */
  extractedName: string;
  /** Backend `line_category`: "Materials & ingredients" for raw-material lines; other buckets unchanged (e.g. manufacturing). */
  lineCategory?: string | null;
  extractedCode: string;
  extractedPrice: number | null;
  extractedUnit: string;
  /** Per-line MOQ from contract / LLM (0 if unknown). */
  minimumOrderQuantity: number;
  minimumOrderQuantityUnit: string;
  confidence: number; // AI extraction confidence 0-100
  matchedIngredientId: string | null;
  matchedIngredientName: string | null;
  /** Master ingredient category when linked / resolved (from ingredients table). */
  matchedIngredientCategory?: string | null;
  matchScore: number; // fuzzy match score 0-100
  status: 'Pending Review' | 'Linked' | 'Created New' | 'Ignored';
  extractedAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
}

export const ingredients: Ingredient[] = [
  { id: 'ING001', name: 'Vanilla Beans (Grade A)', code: 'VB-GA-001', category: 'Natural Extracts', unit: 'kg', currentPrice: 285.00, previousPrice: 265.00, priceChange: 7.55, vendor: 'Givaudan SA', origin: 'Madagascar', status: 'Available', lastUpdated: '2026-03-12' },
  { id: 'ING002', name: 'Cocoa Butter', code: 'CB-001', category: 'Fats & Oils', unit: 'kg', currentPrice: 8.45, previousPrice: 7.90, priceChange: 6.96, vendor: 'Olam International', origin: 'Ghana', status: 'Available', lastUpdated: '2026-03-11' },
  { id: 'ING003', name: 'Corn Syrup Solids', code: 'CSS-001', category: 'Sweeteners', unit: 'kg', currentPrice: 1.85, previousPrice: 1.80, priceChange: 2.78, vendor: 'ADM', origin: 'United States', status: 'Available', lastUpdated: '2026-03-10' },
  { id: 'ING004', name: 'Soy Protein Concentrate', code: 'SPC-001', category: 'Proteins', unit: 'kg', currentPrice: 6.20, previousPrice: 6.50, priceChange: -4.62, vendor: 'Cargill Inc.', origin: 'Brazil', status: 'Available', lastUpdated: '2026-03-09' },
  { id: 'ING005', name: 'Waxy Maize Starch', code: 'WMS-001', category: 'Starches', unit: 'kg', currentPrice: 2.10, previousPrice: 2.05, priceChange: 2.44, vendor: 'Ingredion Inc.', origin: 'United States', status: 'Available', lastUpdated: '2026-03-08' },
  { id: 'ING006', name: 'Strawberry Puree Concentrate', code: 'SPC-002', category: 'Fruit Products', unit: 'kg', currentPrice: 12.80, previousPrice: 11.50, priceChange: 11.30, vendor: 'Kerry Group', origin: 'Poland', status: 'Limited', lastUpdated: '2026-03-07' },
  { id: 'ING007', name: 'Citric Acid Monohydrate', code: 'CAM-001', category: 'Acids', unit: 'kg', currentPrice: 1.45, previousPrice: 1.40, priceChange: 3.57, vendor: 'BASF SE', origin: 'China', status: 'Available', lastUpdated: '2026-03-06' },
  { id: 'ING008', name: 'Cholecalciferol (D3)', code: 'VD3-001', category: 'Vitamins', unit: 'g', currentPrice: 45.00, previousPrice: 48.00, priceChange: -6.25, vendor: 'DSM-Firmenich', origin: 'Switzerland', status: 'Available', lastUpdated: '2026-03-05' },
  { id: 'ING009', name: 'Sucralose USP', code: 'SUC-USP-001', category: 'Sweeteners', unit: 'kg', currentPrice: 78.50, previousPrice: 82.00, priceChange: -4.27, vendor: 'Tate & Lyle PLC', origin: 'United Kingdom', status: 'Unavailable', lastUpdated: '2026-02-28' },
  { id: 'ING010', name: 'D-Limonene (Orange)', code: 'DLO-001', category: 'Essential Oils', unit: 'kg', currentPrice: 14.25, previousPrice: 13.80, priceChange: 3.26, vendor: 'Symrise AG', origin: 'Brazil', status: 'Available', lastUpdated: '2026-03-12' },
  { id: 'ING011', name: 'Maltodextrin DE 10-12', code: 'MD-1012', category: 'Starches', unit: 'kg', currentPrice: 1.65, previousPrice: 1.60, priceChange: 3.13, vendor: 'Ingredion Inc.', origin: 'United States', status: 'Available', lastUpdated: '2026-03-10' },
  { id: 'ING012', name: 'Palm Oil (RSPO)', code: 'PO-RSPO-001', category: 'Fats & Oils', unit: 'kg', currentPrice: 3.45, previousPrice: 3.20, priceChange: 7.81, vendor: 'Cargill Inc.', origin: 'Malaysia', status: 'Limited', lastUpdated: '2026-03-09' },
];

export interface BOMItem {
  id: string;
  productId: string;
  productName: string;
  ingredientId: string;
  ingredientName: string;
  quantity: number;
  unit: string;
  percentage: number;
  cost: number;
  vendorName: string;
  contractRef: string;
}

export const bomItems: BOMItem[] = [
  { id: 'BOM001', productId: 'P001', productName: 'Vanilla Extract Premium', ingredientId: 'ING001', ingredientName: 'Vanilla Beans (Grade A)', quantity: 0.15, unit: 'kg', percentage: 45.2, cost: 42.75, vendorName: 'Givaudan SA', contractRef: 'C008' },
  { id: 'BOM002', productId: 'P001', productName: 'Vanilla Extract Premium', ingredientId: 'ING003', ingredientName: 'Corn Syrup Solids', quantity: 0.50, unit: 'kg', percentage: 12.1, cost: 0.93, vendorName: 'ADM (Archer Daniels Midland)', contractRef: 'C002' },
  { id: 'BOM003', productId: 'P002', productName: 'Cocoa Powder Dark 22/24', ingredientId: 'ING002', ingredientName: 'Cocoa Butter', quantity: 0.30, unit: 'kg', percentage: 68.5, cost: 2.54, vendorName: 'Olam International', contractRef: 'C003' },
  { id: 'BOM004', productId: 'P006', productName: 'Natural Strawberry Flavor', ingredientId: 'ING006', ingredientName: 'Strawberry Puree Concentrate', quantity: 0.25, unit: 'kg', percentage: 52.0, cost: 3.20, vendorName: 'Kerry Group', contractRef: 'C004' },
  { id: 'BOM005', productId: 'P006', productName: 'Natural Strawberry Flavor', ingredientId: 'ING010', ingredientName: 'D-Limonene (Orange)', quantity: 0.05, unit: 'kg', percentage: 8.5, cost: 0.71, vendorName: 'Symrise AG', contractRef: 'C007' },
  { id: 'BOM006', productId: 'P004', productName: 'Soy Protein Isolate 90%', ingredientId: 'ING004', ingredientName: 'Soy Protein Concentrate', quantity: 1.20, unit: 'kg', percentage: 82.0, cost: 7.44, vendorName: 'Cargill Inc.', contractRef: 'C001' },
  { id: 'BOM007', productId: 'P007', productName: 'Citric Acid Anhydrous', ingredientId: 'ING007', ingredientName: 'Citric Acid Monohydrate', quantity: 1.05, unit: 'kg', percentage: 95.0, cost: 1.52, vendorName: 'BASF SE', contractRef: 'C005' },
  { id: 'BOM008', productId: 'P008', productName: 'Vitamin D3 Premix', ingredientId: 'ING008', ingredientName: 'Cholecalciferol (D3)', quantity: 0.001, unit: 'g', percentage: 0.5, cost: 0.05, vendorName: 'DSM-Firmenich', contractRef: 'C005' },
];

// Multi-vendor sourcing data
export const ingredientVendorSources: IngredientVendorSource[] = [
  // Vanilla Beans - 3 vendors
  { id: 'IVS001', ingredientId: 'ING001', vendorId: 'V009', vendorName: 'Givaudan SA', price: 285.00, unit: 'kg', contractRef: 'C008', contractId: 'C008', isPrimary: true, leadTimeDays: 21, moq: 50, moqUnit: 'kg', lastNegotiated: '2026-01-15', status: 'Active' },
  { id: 'IVS002', ingredientId: 'ING001', vendorId: 'V007', vendorName: 'Symrise AG', price: 298.50, unit: 'kg', contractRef: 'C007', contractId: 'C007', isPrimary: false, leadTimeDays: 28, moq: 25, moqUnit: 'kg', lastNegotiated: '2026-03-01', status: 'Active' },
  { id: 'IVS003', ingredientId: 'ING001', vendorId: 'V004', vendorName: 'Kerry Group', price: 310.00, unit: 'kg', contractRef: 'C004', contractId: 'C004', isPrimary: false, leadTimeDays: 35, moq: 100, moqUnit: 'kg', lastNegotiated: '2025-11-20', status: 'Inactive' },
  // Cocoa Butter - 2 vendors
  { id: 'IVS004', ingredientId: 'ING002', vendorId: 'V008', vendorName: 'Olam International', price: 8.45, unit: 'kg', contractRef: 'C003', contractId: 'C003', isPrimary: true, leadTimeDays: 14, moq: 500, moqUnit: 'kg', lastNegotiated: '2026-02-01', status: 'Active' },
  { id: 'IVS005', ingredientId: 'ING002', vendorId: 'V001', vendorName: 'Cargill Inc.', price: 8.90, unit: 'kg', contractRef: 'C001', contractId: 'C001', isPrimary: false, leadTimeDays: 10, moq: 1000, moqUnit: 'kg', lastNegotiated: '2026-01-01', status: 'Active' },
  // Corn Syrup Solids - 2 vendors
  { id: 'IVS006', ingredientId: 'ING003', vendorId: 'V002', vendorName: 'ADM (Archer Daniels Midland)', price: 1.85, unit: 'kg', contractRef: 'C002', contractId: 'C002', isPrimary: true, leadTimeDays: 7, moq: 2000, moqUnit: 'kg', lastNegotiated: '2026-01-01', status: 'Active' },
  { id: 'IVS007', ingredientId: 'ING003', vendorId: 'V003', vendorName: 'Ingredion Inc.', price: 1.92, unit: 'kg', contractRef: 'C003', contractId: 'C003', isPrimary: false, leadTimeDays: 10, moq: 1000, moqUnit: 'kg', lastNegotiated: '2026-02-15', status: 'Active' },
  // Soy Protein Concentrate - 2 vendors
  { id: 'IVS008', ingredientId: 'ING004', vendorId: 'V001', vendorName: 'Cargill Inc.', price: 6.20, unit: 'kg', contractRef: 'C001', contractId: 'C001', isPrimary: true, leadTimeDays: 12, moq: 500, moqUnit: 'kg', lastNegotiated: '2026-01-01', status: 'Active' },
  { id: 'IVS009', ingredientId: 'ING004', vendorId: 'V002', vendorName: 'ADM (Archer Daniels Midland)', price: 6.45, unit: 'kg', contractRef: 'C002', contractId: 'C002', isPrimary: false, leadTimeDays: 14, moq: 250, moqUnit: 'kg', lastNegotiated: '2026-01-15', status: 'Active' },
  // Waxy Maize Starch - 1 vendor (single-source)
  { id: 'IVS010', ingredientId: 'ING005', vendorId: 'V003', vendorName: 'Ingredion Inc.', price: 2.10, unit: 'kg', contractRef: 'C003', contractId: 'C003', isPrimary: true, leadTimeDays: 7, moq: 2000, moqUnit: 'kg', lastNegotiated: '2026-02-01', status: 'Active' },
  // Strawberry Puree - 2 vendors
  { id: 'IVS011', ingredientId: 'ING006', vendorId: 'V004', vendorName: 'Kerry Group', price: 12.80, unit: 'kg', contractRef: 'C004', contractId: 'C004', isPrimary: true, leadTimeDays: 18, moq: 200, moqUnit: 'kg', lastNegotiated: '2026-02-15', status: 'Active' },
  { id: 'IVS012', ingredientId: 'ING006', vendorId: 'V007', vendorName: 'Symrise AG', price: 13.40, unit: 'kg', contractRef: 'C007', contractId: 'C007', isPrimary: false, leadTimeDays: 21, moq: 100, moqUnit: 'kg', lastNegotiated: '2026-03-01', status: 'Pending' },
  // Citric Acid - 2 vendors
  { id: 'IVS013', ingredientId: 'ING007', vendorId: 'V005', vendorName: 'BASF SE', price: 1.45, unit: 'kg', contractRef: 'C005', contractId: 'C005', isPrimary: true, leadTimeDays: 21, moq: 5000, moqUnit: 'kg', lastNegotiated: '2025-07-01', status: 'Active' },
  { id: 'IVS014', ingredientId: 'ING007', vendorId: 'V001', vendorName: 'Cargill Inc.', price: 1.52, unit: 'kg', contractRef: 'C001', contractId: 'C001', isPrimary: false, leadTimeDays: 10, moq: 2000, moqUnit: 'kg', lastNegotiated: '2026-01-01', status: 'Active' },
  // D3 - single source
  { id: 'IVS015', ingredientId: 'ING008', vendorId: 'V010', vendorName: 'DSM-Firmenich', price: 45.00, unit: 'g', contractRef: 'C005', contractId: 'C005', isPrimary: true, leadTimeDays: 30, moq: 10, moqUnit: 'g', lastNegotiated: '2026-01-20', status: 'Active' },
  // D-Limonene - 2 vendors
  { id: 'IVS016', ingredientId: 'ING010', vendorId: 'V007', vendorName: 'Symrise AG', price: 14.25, unit: 'kg', contractRef: 'C007', contractId: 'C007', isPrimary: true, leadTimeDays: 14, moq: 50, moqUnit: 'kg', lastNegotiated: '2026-03-01', status: 'Active' },
  { id: 'IVS017', ingredientId: 'ING010', vendorId: 'V009', vendorName: 'Givaudan SA', price: 14.80, unit: 'kg', contractRef: 'C008', contractId: 'C008', isPrimary: false, leadTimeDays: 18, moq: 25, moqUnit: 'kg', lastNegotiated: '2026-01-15', status: 'Active' },
  // Palm Oil - 3 vendors
  { id: 'IVS018', ingredientId: 'ING012', vendorId: 'V001', vendorName: 'Cargill Inc.', price: 3.45, unit: 'kg', contractRef: 'C001', contractId: 'C001', isPrimary: true, leadTimeDays: 14, moq: 5000, moqUnit: 'kg', lastNegotiated: '2026-01-01', status: 'Active' },
  { id: 'IVS019', ingredientId: 'ING012', vendorId: 'V008', vendorName: 'Olam International', price: 3.55, unit: 'kg', contractRef: 'C003', contractId: 'C003', isPrimary: false, leadTimeDays: 21, moq: 2000, moqUnit: 'kg', lastNegotiated: '2026-02-01', status: 'Active' },
  { id: 'IVS020', ingredientId: 'ING012', vendorId: 'V002', vendorName: 'ADM (Archer Daniels Midland)', price: 3.60, unit: 'kg', contractRef: 'C002', contractId: 'C002', isPrimary: false, leadTimeDays: 10, moq: 3000, moqUnit: 'kg', lastNegotiated: '2026-01-15', status: 'Inactive' },
];

// Contract-extracted ingredients awaiting reconciliation
export const contractExtractedIngredients: ContractExtractedIngredient[] = [
  // High confidence matches - same ingredient exists
  { id: 'CEI001', contractId: 'C007', contractTitle: 'Symrise Flavors & Fragrances 2026', vendorName: 'Symrise AG', extractedName: 'Vanilla Bean Extract Grade A', extractedCode: 'VBE-A', extractedPrice: 292.00, extractedUnit: 'kg', minimumOrderQuantity: 0, minimumOrderQuantityUnit: '0', confidence: 94, matchedIngredientId: 'ING001', matchedIngredientName: 'Vanilla Beans (Grade A)', matchScore: 92, status: 'Pending Review', extractedAt: '2026-03-12T14:30:00', reviewedBy: null, reviewedAt: null },
  { id: 'CEI002', contractId: 'C007', contractTitle: 'Symrise Flavors & Fragrances 2026', vendorName: 'Symrise AG', extractedName: 'D-Limonene Orange Oil', extractedCode: 'DL-ORG', extractedPrice: 14.90, extractedUnit: 'kg', minimumOrderQuantity: 0, minimumOrderQuantityUnit: '0', confidence: 91, matchedIngredientId: 'ING010', matchedIngredientName: 'D-Limonene (Orange)', matchScore: 88, status: 'Pending Review', extractedAt: '2026-03-12T14:30:00', reviewedBy: null, reviewedAt: null },
  // Medium confidence - partial match
  { id: 'CEI003', contractId: 'C003', contractTitle: 'Ingredion Specialty Starches 2026', vendorName: 'Ingredion Inc.', extractedName: 'Modified Waxy Maize Starch', extractedCode: 'MWMS-01', extractedPrice: 2.25, extractedUnit: 'kg', minimumOrderQuantity: 0, minimumOrderQuantityUnit: '0', confidence: 82, matchedIngredientId: 'ING005', matchedIngredientName: 'Waxy Maize Starch', matchScore: 75, status: 'Pending Review', extractedAt: '2026-03-10T09:15:00', reviewedBy: null, reviewedAt: null },
  { id: 'CEI004', contractId: 'C003', contractTitle: 'Ingredion Specialty Starches 2026', vendorName: 'Ingredion Inc.', extractedName: 'Maltodextrin DE 15-20', extractedCode: 'MD-1520', extractedPrice: 1.72, extractedUnit: 'kg', minimumOrderQuantity: 0, minimumOrderQuantityUnit: '0', confidence: 88, matchedIngredientId: 'ING011', matchedIngredientName: 'Maltodextrin DE 10-12', matchScore: 68, status: 'Pending Review', extractedAt: '2026-03-10T09:15:00', reviewedBy: null, reviewedAt: null },
  // No match - completely new ingredient
  { id: 'CEI005', contractId: 'C001', contractTitle: 'Cargill Master Supply Agreement 2026', vendorName: 'Cargill Inc.', extractedName: 'Canola Oil (Non-GMO)', extractedCode: 'CO-NGM-01', extractedPrice: 4.10, extractedUnit: 'kg', minimumOrderQuantity: 0, minimumOrderQuantityUnit: '0', confidence: 96, matchedIngredientId: null, matchedIngredientName: null, matchScore: 0, status: 'Pending Review', extractedAt: '2026-03-08T11:00:00', reviewedBy: null, reviewedAt: null },
  { id: 'CEI006', contractId: 'C001', contractTitle: 'Cargill Master Supply Agreement 2026', vendorName: 'Cargill Inc.', extractedName: 'Wheat Gluten Vital', extractedCode: 'WGV-01', extractedPrice: 3.85, extractedUnit: 'kg', minimumOrderQuantity: 0, minimumOrderQuantityUnit: '0', confidence: 93, matchedIngredientId: null, matchedIngredientName: null, matchScore: 0, status: 'Pending Review', extractedAt: '2026-03-08T11:00:00', reviewedBy: null, reviewedAt: null },
  // Low confidence match
  { id: 'CEI007', contractId: 'C004', contractTitle: 'Kerry Flavors Amendment #3', vendorName: 'Kerry Group', extractedName: 'Strawberry Flavor Concentrate NF', extractedCode: 'SFC-NF', extractedPrice: 15.20, extractedUnit: 'kg', minimumOrderQuantity: 0, minimumOrderQuantityUnit: '0', confidence: 78, matchedIngredientId: 'ING006', matchedIngredientName: 'Strawberry Puree Concentrate', matchScore: 58, status: 'Pending Review', extractedAt: '2026-03-09T16:45:00', reviewedBy: null, reviewedAt: null },
  // Already processed ones
  { id: 'CEI008', contractId: 'C005', contractTitle: 'BASF Chemical Supply Contract', vendorName: 'BASF SE', extractedName: 'Citric Acid Monohydrate USP', extractedCode: 'CAM-USP', extractedPrice: 1.48, extractedUnit: 'kg', minimumOrderQuantity: 0, minimumOrderQuantityUnit: '0', confidence: 97, matchedIngredientId: 'ING007', matchedIngredientName: 'Citric Acid Monohydrate', matchScore: 96, status: 'Linked', extractedAt: '2026-03-06T10:00:00', reviewedBy: 'John Smith', reviewedAt: '2026-03-06T14:30:00' },
  { id: 'CEI009', contractId: 'C008', contractTitle: 'Givaudan Premium Extracts 2026', vendorName: 'Givaudan SA', extractedName: 'Cocoa Butter Deodorized', extractedCode: 'CBD-01', extractedPrice: 9.10, extractedUnit: 'kg', minimumOrderQuantity: 0, minimumOrderQuantityUnit: '0', confidence: 90, matchedIngredientId: 'ING002', matchedIngredientName: 'Cocoa Butter', matchScore: 82, status: 'Linked', extractedAt: '2026-03-05T08:30:00', reviewedBy: 'Sarah Johnson', reviewedAt: '2026-03-05T11:00:00' },
  { id: 'CEI010', contractId: 'C002', contractTitle: 'ADM Corn Products PO Q1-2026', vendorName: 'ADM (Archer Daniels Midland)', extractedName: 'Erythritol Crystalline', extractedCode: 'ERY-CRY', extractedPrice: 5.60, extractedUnit: 'kg', minimumOrderQuantity: 0, minimumOrderQuantityUnit: '0', confidence: 95, matchedIngredientId: null, matchedIngredientName: null, matchScore: 0, status: 'Created New', extractedAt: '2026-03-04T13:20:00', reviewedBy: 'Mike Wilson', reviewedAt: '2026-03-04T15:45:00' },
];

// Unmapped Vendors (ingredients without vendors)
export interface UnmappedVendor {
  id: string;
  ingredientName: string;
  unmappedVendorName: string;
}

export const unmappedVendors: UnmappedVendor[] = [
  { id: 'UMV001', ingredientName: 'Organic Cane Sugar', unmappedVendorName: 'Florida Crystals Corp.' },
  { id: 'UMV002', ingredientName: 'Natural Vanilla Extract', unmappedVendorName: 'Nielsen-Massey Vanillas' },
  { id: 'UMV003', ingredientName: 'Guar Gum Powder', unmappedVendorName: 'Vikas WSP Ltd.' },
  { id: 'UMV004', ingredientName: 'Xanthan Gum', unmappedVendorName: 'CP Kelco' },
  { id: 'UMV005', ingredientName: 'Lecithin (Sunflower)', unmappedVendorName: 'Cargill Texturizing Solutions' },
  { id: 'UMV006', ingredientName: 'Pea Protein Isolate', unmappedVendorName: 'Roquette Frères' },
];

// Unmapped Ingredients (ingredients without vendor mapping)
export interface UnmappedIngredient {
  id: string;
  name: string;
  code: string;
  category: string;
  unit: string;
  currentPrice: number;
  createdAt: string;
  ingredientId: string | null; // Reference to Master Ingredient if exists
}

export const unmappedIngredients: UnmappedIngredient[] = [];

// System Vendors
export const systemVendors: string[] = [
  'Givaudan SA',
  'Olam International',
  'ADM',
  'Cargill Inc.',
  'Ingredion Inc.',
  'Kerry Group',
  'BASF SE',
  'DSM-Firmenich',
  'Tate & Lyle PLC',
  'Symrise AG',
  'Barry Callebaut',
  'Florida Crystals Corp.',
  'Nielsen-Massey Vanillas',
  'Vikas WSP Ltd.',
  'CP Kelco',
  'Cargill Texturizing Solutions',
  'Roquette Frères',
  'Beneo GmbH',
  'Layn Natural Ingredients',
  'Cyanotech Corporation',
  'Nexira',
  'Tate & Lyle Asia Pacific',
  'Axiom Foods',
  'Chr. Hansen',
  'PureCircle',
  'Nutiva',
];