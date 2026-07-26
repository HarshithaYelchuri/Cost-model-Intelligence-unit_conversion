export interface Product {
  id: string;
  name: string;
  sku: string;
  category: string;
  vendor: string;
  vendorId: string;
  vendors?: Array<{ name: string; id: string }>;
  status: 'Active' | 'Discontinued' | 'Draft';
  unitCost: number;
  targetCost: number;
  margin: number;
  ingredientCount: number;
  ingredients?: Array<{ id: string; name: string; quantity: number; unit: string; price: number; vendorName: string }>;
  lastUpdated: string;
  createdAt: string;
}

export const products: Product[] = [
  { id: 'P001', name: 'Vanilla Extract Premium', sku: 'VEP-2024-001', category: 'Extracts', vendor: 'Givaudan SA', vendorId: 'V009', status: 'Active', unitCost: 24.50, targetCost: 22.00, margin: 34.2, ingredientCount: 5, lastUpdated: '2026-03-12', createdAt: '2024-06-01' },
  { id: 'P002', name: 'Cocoa Powder Dark 22/24', sku: 'CPD-2024-002', category: 'Cocoa Products', vendor: 'Olam International', vendorId: 'V008', status: 'Active', unitCost: 8.75, targetCost: 8.00, margin: 28.5, ingredientCount: 3, lastUpdated: '2026-03-11', createdAt: '2024-07-15' },
  { id: 'P003', name: 'High-Fructose Corn Syrup 55', sku: 'HFCS-2024-003', category: 'Sweeteners', vendor: 'ADM (Archer Daniels Midland)', vendorId: 'V002', status: 'Active', unitCost: 3.20, targetCost: 3.00, margin: 42.1, ingredientCount: 2, lastUpdated: '2026-03-10', createdAt: '2024-08-20' },
  { id: 'P004', name: 'Soy Protein Isolate 90%', sku: 'SPI-2024-004', category: 'Proteins', vendor: 'Cargill Inc.', vendorId: 'V001', status: 'Active', unitCost: 12.40, targetCost: 11.50, margin: 31.8, ingredientCount: 4, lastUpdated: '2026-03-09', createdAt: '2024-09-10' },
  { id: 'P005', name: 'Modified Starch E1442', sku: 'MST-2024-005', category: 'Starches', vendor: 'Ingredion Inc.', vendorId: 'V003', status: 'Active', unitCost: 4.85, targetCost: 4.50, margin: 38.7, ingredientCount: 2, lastUpdated: '2026-03-08', createdAt: '2024-10-05' },
  { id: 'P006', name: 'Natural Strawberry Flavor', sku: 'NSF-2024-006', category: 'Flavors', vendor: 'Kerry Group', vendorId: 'V004', status: 'Active', unitCost: 45.00, targetCost: 42.00, margin: 44.5, ingredientCount: 8, lastUpdated: '2026-03-07', createdAt: '2024-11-01' },
  { id: 'P007', name: 'Citric Acid Anhydrous', sku: 'CAA-2024-007', category: 'Acids', vendor: 'BASF SE', vendorId: 'V005', status: 'Active', unitCost: 2.10, targetCost: 2.00, margin: 52.3, ingredientCount: 1, lastUpdated: '2026-03-06', createdAt: '2024-12-15' },
  { id: 'P008', name: 'Vitamin D3 Premix', sku: 'VD3-2025-008', category: 'Vitamins', vendor: 'DSM-Firmenich', vendorId: 'V010', status: 'Draft', unitCost: 89.00, targetCost: 80.00, margin: 25.6, ingredientCount: 6, lastUpdated: '2026-03-05', createdAt: '2025-01-20' },
  { id: 'P009', name: 'Sucralose Powder', sku: 'SUC-2024-009', category: 'Sweeteners', vendor: 'Tate & Lyle PLC', vendorId: 'V006', status: 'Discontinued', unitCost: 156.00, targetCost: 150.00, margin: 22.1, ingredientCount: 1, lastUpdated: '2026-02-28', createdAt: '2024-06-30' },
  { id: 'P010', name: 'Orange Oil Cold Pressed', sku: 'OOC-2025-010', category: 'Essential Oils', vendor: 'Symrise AG', vendorId: 'V007', status: 'Active', unitCost: 32.75, targetCost: 30.00, margin: 36.9, ingredientCount: 3, lastUpdated: '2026-03-12', createdAt: '2025-02-01' },
  { id: 'P011', name: 'Chocolate Syrup Base', sku: 'CSB-2024-011', category: 'Sweeteners', vendor: 'Cargill Inc.', vendorId: 'V001', status: 'Active', unitCost: 6.40, targetCost: 5.80, margin: 30.5, ingredientCount: 4, lastUpdated: '2026-03-16', createdAt: '2026-03-16' },
  { id: 'P012', name: 'Organic Cane Sugar', sku: 'OCS-2024-012', category: 'Sweeteners', vendor: 'Cargill Inc.', vendorId: 'V001', status: 'Active', unitCost: 4.25, targetCost: 3.90, margin: 35.8, ingredientCount: 1, lastUpdated: '2026-03-16', createdAt: '2026-03-16', vendors: [
    { name: 'Cargill Inc.', id: 'V001' },
    { name: 'ADM (Archer Daniels Midland)', id: 'V002' },
    { name: 'Tate & Lyle PLC', id: 'V006' }
  ]},
];