export interface Vendor {
  id: string;
  name: string;
  code: string;
  category: string;
  status: 'Active' | 'Inactive' | 'Pending';
  contactName: string;
  contactEmail: string;
  phone: string;
  address: string;
  country: string;
  contractCount: number;
  totalSpend: number;
  riskScore: number;
  lastActivity: string;
  createdAt: string;
}

export const vendors: Vendor[] = [
  { id: 'V001', name: 'Cargill Inc.', code: 'CARG-001', category: 'Raw Materials', status: 'Active', contactName: 'Sarah Mitchell', contactEmail: 'sarah.m@cargill.com', phone: '+1-555-0101', address: '15407 McGinty Rd W', country: 'United States', contractCount: 12, totalSpend: 4520000, riskScore: 15, lastActivity: '2026-03-12', createdAt: '2024-06-15' },
  { id: 'V002', name: 'ADM (Archer Daniels Midland)', code: 'ADM-001', category: 'Raw Materials', status: 'Active', contactName: 'James Chen', contactEmail: 'j.chen@adm.com', phone: '+1-555-0102', address: '77 W Wacker Dr', country: 'United States', contractCount: 8, totalSpend: 3180000, riskScore: 22, lastActivity: '2026-03-11', createdAt: '2024-07-20' },
  { id: 'V003', name: 'Ingredion Inc.', code: 'INGR-001', category: 'Specialty Ingredients', status: 'Active', contactName: 'Maria Rodriguez', contactEmail: 'mrodriguez@ingredion.com', phone: '+1-555-0103', address: '5 Westbrook Corporate Ctr', country: 'United States', contractCount: 6, totalSpend: 1890000, riskScore: 18, lastActivity: '2026-03-10', createdAt: '2024-08-10' },
  { id: 'V004', name: 'Kerry Group', code: 'KERR-001', category: 'Flavors & Ingredients', status: 'Active', contactName: 'Patrick O\'Brien', contactEmail: 'pobrien@kerry.com', phone: '+353-555-0104', address: 'Prince\'s Street', country: 'Ireland', contractCount: 5, totalSpend: 2340000, riskScore: 12, lastActivity: '2026-03-09', createdAt: '2024-09-05' },
  { id: 'V005', name: 'BASF SE', code: 'BASF-001', category: 'Chemical Ingredients', status: 'Active', contactName: 'Hans Weber', contactEmail: 'h.weber@basf.com', phone: '+49-555-0105', address: 'Carl-Bosch-Strasse 38', country: 'Germany', contractCount: 4, totalSpend: 1560000, riskScore: 20, lastActivity: '2026-03-08', createdAt: '2024-10-01' },
  { id: 'V006', name: 'Tate & Lyle PLC', code: 'TATL-001', category: 'Sweeteners', status: 'Inactive', contactName: 'Emma Watson', contactEmail: 'ewatson@tateandlyle.com', phone: '+44-555-0106', address: '1 Kingsway', country: 'United Kingdom', contractCount: 3, totalSpend: 890000, riskScore: 35, lastActivity: '2026-02-15', createdAt: '2024-11-12' },
  { id: 'V007', name: 'Symrise AG', code: 'SYMR-001', category: 'Flavors & Fragrances', status: 'Active', contactName: 'Lena Muller', contactEmail: 'lmuller@symrise.com', phone: '+49-555-0107', address: 'Muhlenfeldstrasse 1', country: 'Germany', contractCount: 7, totalSpend: 2780000, riskScore: 10, lastActivity: '2026-03-12', createdAt: '2025-01-08' },
  { id: 'V008', name: 'Olam International', code: 'OLAM-001', category: 'Cocoa & Spices', status: 'Pending', contactName: 'Raj Patel', contactEmail: 'rpatel@olam.com', phone: '+65-555-0108', address: '7 Straits View', country: 'Singapore', contractCount: 2, totalSpend: 670000, riskScore: 28, lastActivity: '2026-03-06', createdAt: '2025-02-14' },
  { id: 'V009', name: 'Givaudan SA', code: 'GIVA-001', category: 'Flavors', status: 'Active', contactName: 'Pierre Dubois', contactEmail: 'pdubois@givaudan.com', phone: '+41-555-0109', address: 'Chemin de la Parfumerie 5', country: 'Switzerland', contractCount: 9, totalSpend: 3450000, riskScore: 8, lastActivity: '2026-03-11', createdAt: '2024-05-20' },
  { id: 'V010', name: 'DSM-Firmenich', code: 'DSMF-001', category: 'Nutrition', status: 'Active', contactName: 'Anna de Vries', contactEmail: 'adevries@dsm-firmenich.com', phone: '+31-555-0110', address: 'Wurmisweg 576', country: 'Netherlands', contractCount: 6, totalSpend: 2100000, riskScore: 14, lastActivity: '2026-03-10', createdAt: '2024-08-30' },
];
