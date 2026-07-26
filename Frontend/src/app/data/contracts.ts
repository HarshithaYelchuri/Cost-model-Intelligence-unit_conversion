export interface Contract {
  id: string;
  title: string;
  vendorId: string;
  vendorName: string;
  type: 'Master Agreement' | 'Purchase Order' | 'Amendment' | 'Renewal';
  status: 'Active' | 'Pending Review' | 'Expired' | 'Under Negotiation' | 'AI Processing';
  startDate: string;
  endDate: string;
  totalValue: number;
  productCount: number;
  aiConfidence: number;
  extractedTerms: number;
  lastModified: string;
  uploadedBy: string;
}

export const contracts: Contract[] = [
  { id: 'C001', title: 'Cargill Master Supply Agreement 2026', vendorId: 'V001', vendorName: 'Cargill Inc.', type: 'Master Agreement', status: 'Active', startDate: '2026-01-01', endDate: '2026-12-31', totalValue: 4520000, productCount: 8, aiConfidence: 94, extractedTerms: 47, lastModified: '2026-03-12', uploadedBy: 'John Smith' },
  { id: 'C002', title: 'ADM Corn Products PO Q1-2026', vendorId: 'V002', vendorName: 'ADM (Archer Daniels Midland)', type: 'Purchase Order', status: 'Active', startDate: '2026-01-01', endDate: '2026-03-31', totalValue: 890000, productCount: 3, aiConfidence: 88, extractedTerms: 23, lastModified: '2026-03-11', uploadedBy: 'Sarah Johnson' },
  { id: 'C003', title: 'Ingredion Specialty Starches 2026', vendorId: 'V003', vendorName: 'Ingredion Inc.', type: 'Master Agreement', status: 'Pending Review', startDate: '2026-04-01', endDate: '2027-03-31', totalValue: 1890000, productCount: 5, aiConfidence: 76, extractedTerms: 35, lastModified: '2026-03-10', uploadedBy: 'Mike Wilson' },
  { id: 'C004', title: 'Kerry Flavors Amendment #3', vendorId: 'V004', vendorName: 'Kerry Group', type: 'Amendment', status: 'Under Negotiation', startDate: '2026-02-15', endDate: '2026-12-31', totalValue: 560000, productCount: 2, aiConfidence: 82, extractedTerms: 18, lastModified: '2026-03-09', uploadedBy: 'Emily Davis' },
  { id: 'C005', title: 'BASF Chemical Supply Contract', vendorId: 'V005', vendorName: 'BASF SE', type: 'Master Agreement', status: 'Active', startDate: '2025-07-01', endDate: '2026-06-30', totalValue: 1560000, productCount: 4, aiConfidence: 91, extractedTerms: 41, lastModified: '2026-03-08', uploadedBy: 'John Smith' },
  { id: 'C006', title: 'Tate & Lyle Sweeteners 2025 (Expired)', vendorId: 'V006', vendorName: 'Tate & Lyle PLC', type: 'Master Agreement', status: 'Expired', startDate: '2025-01-01', endDate: '2025-12-31', totalValue: 890000, productCount: 3, aiConfidence: 95, extractedTerms: 52, lastModified: '2025-12-20', uploadedBy: 'Sarah Johnson' },
  { id: 'C007', title: 'Symrise Flavors & Fragrances 2026', vendorId: 'V007', vendorName: 'Symrise AG', type: 'Renewal', status: 'AI Processing', startDate: '2026-03-01', endDate: '2027-02-28', totalValue: 2780000, productCount: 7, aiConfidence: 0, extractedTerms: 0, lastModified: '2026-03-12', uploadedBy: 'Mike Wilson' },
  { id: 'C008', title: 'Givaudan Premium Extracts 2026', vendorId: 'V009', vendorName: 'Givaudan SA', type: 'Master Agreement', status: 'Active', startDate: '2026-01-15', endDate: '2026-12-31', totalValue: 3450000, productCount: 9, aiConfidence: 97, extractedTerms: 58, lastModified: '2026-03-11', uploadedBy: 'Emily Davis' },
];

export interface ContractTerm {
  id: string;
  contractId: string;
  clause: string;
  category: 'Pricing' | 'Volume' | 'Delivery' | 'Quality' | 'Payment' | 'Penalty';
  extractedValue: string;
  confidence: number;
  pageRef: string;
  status: 'Verified' | 'Needs Review' | 'Disputed';
}

export const contractTerms: ContractTerm[] = [
  { id: 'CT001', contractId: 'C001', clause: 'Base Price - Soy Protein', category: 'Pricing', extractedValue: '$6.20/kg', confidence: 96, pageRef: 'Page 4, Section 2.1', status: 'Verified' },
  { id: 'CT002', contractId: 'C001', clause: 'Volume Commitment Q1', category: 'Volume', extractedValue: '500 MT minimum', confidence: 92, pageRef: 'Page 5, Section 3.1', status: 'Verified' },
  { id: 'CT003', contractId: 'C001', clause: 'Delivery Lead Time', category: 'Delivery', extractedValue: '14 business days', confidence: 88, pageRef: 'Page 7, Section 4.2', status: 'Needs Review' },
  { id: 'CT004', contractId: 'C001', clause: 'Quality Specification', category: 'Quality', extractedValue: 'Min 90% protein content', confidence: 94, pageRef: 'Page 8, Section 5.1', status: 'Verified' },
  { id: 'CT005', contractId: 'C001', clause: 'Payment Terms', category: 'Payment', extractedValue: 'Net 45 days', confidence: 98, pageRef: 'Page 10, Section 6.1', status: 'Verified' },
  { id: 'CT006', contractId: 'C001', clause: 'Late Delivery Penalty', category: 'Penalty', extractedValue: '2% per week, max 10%', confidence: 72, pageRef: 'Page 12, Section 7.3', status: 'Needs Review' },
  { id: 'CT007', contractId: 'C003', clause: 'Base Price - Modified Starch', category: 'Pricing', extractedValue: '$2.10/kg', confidence: 65, pageRef: 'Page 3, Section 2.1', status: 'Disputed' },
  { id: 'CT008', contractId: 'C003', clause: 'Price Escalation Clause', category: 'Pricing', extractedValue: 'CPI + 2% annual cap', confidence: 58, pageRef: 'Page 6, Section 2.4', status: 'Needs Review' },
];
