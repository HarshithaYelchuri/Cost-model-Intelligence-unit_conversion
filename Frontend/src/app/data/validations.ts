export interface ValidationReport {
  id: string;
  costModelId: string;
  costModelName: string;
  vendorName: string;
  status: 'Passed' | 'Failed' | 'Pending' | 'In Progress';
  overallScore: number;
  discrepancies: number;
  totalChecks: number;
  passedChecks: number;
  reviewedBy: string | null;
  createdAt: string;
  completedAt: string | null;
}

export const validationReports: ValidationReport[] = [
  { id: 'VR001', costModelId: 'CM001', costModelName: 'Cargill Soy Protein Q1-2026', vendorName: 'Cargill Inc.', status: 'Passed', overallScore: 92, discrepancies: 2, totalChecks: 24, passedChecks: 22, reviewedBy: 'John Smith', createdAt: '2026-02-18', completedAt: '2026-02-20' },
  { id: 'VR002', costModelId: 'CM002', costModelName: 'ADM Corn Syrup Model 2026', vendorName: 'ADM', status: 'In Progress', overallScore: 0, discrepancies: 0, totalChecks: 18, passedChecks: 0, reviewedBy: null, createdAt: '2026-03-09', completedAt: null },
  { id: 'VR003', costModelId: 'CM003', costModelName: 'Ingredion Starch Model', vendorName: 'Ingredion Inc.', status: 'Passed', overallScore: 96, discrepancies: 1, totalChecks: 20, passedChecks: 19, reviewedBy: 'Sarah Johnson', createdAt: '2026-03-02', completedAt: '2026-03-05' },
  { id: 'VR004', costModelId: 'CM004', costModelName: 'Kerry Strawberry Flavor Model', vendorName: 'Kerry Group', status: 'Failed', overallScore: 54, discrepancies: 8, totalChecks: 28, passedChecks: 15, reviewedBy: 'Mike Wilson', createdAt: '2026-03-01', completedAt: '2026-03-04' },
  { id: 'VR005', costModelId: 'CM006', costModelName: 'Givaudan Vanilla Extract Model', vendorName: 'Givaudan SA', status: 'Passed', overallScore: 98, discrepancies: 0, totalChecks: 30, passedChecks: 30, reviewedBy: 'Emily Davis', createdAt: '2026-01-22', completedAt: '2026-01-28' },
  { id: 'VR006', costModelId: 'CM007', costModelName: 'DSM Vitamin D3 Premix Model', vendorName: 'DSM-Firmenich', status: 'Pending', overallScore: 0, discrepancies: 0, totalChecks: 22, passedChecks: 0, reviewedBy: null, createdAt: '2026-03-12', completedAt: null },
  { id: 'VR007', costModelId: 'CM008', costModelName: 'Symrise Orange Oil Model', vendorName: 'Symrise AG', status: 'Passed', overallScore: 89, discrepancies: 3, totalChecks: 26, passedChecks: 23, reviewedBy: 'John Smith', createdAt: '2026-03-06', completedAt: '2026-03-09' },
];

export interface ValidationCheck {
  id: string;
  reportId: string;
  checkName: string;
  category: string;
  result: 'Pass' | 'Fail' | 'Warning';
  expected: string;
  actual: string;
  variance: string;
  explanation: string;
  clauseRef: string;
}

export const validationChecks: ValidationCheck[] = [
  { id: 'VC001', reportId: 'VR001', checkName: 'Base Price Validation', category: 'Pricing', result: 'Pass', expected: '$6.20/kg', actual: '$6.20/kg', variance: '0%', explanation: 'Base price matches contract terms exactly.', clauseRef: 'C001 - Page 4, Section 2.1' },
  { id: 'VC002', reportId: 'VR001', checkName: 'Volume Discount Applied', category: 'Pricing', result: 'Pass', expected: '5% at 500MT', actual: '5% discount applied', variance: '0%', explanation: 'Volume discount correctly applied per contract.', clauseRef: 'C001 - Page 5, Section 2.2' },
  { id: 'VC003', reportId: 'VR001', checkName: 'Logistics Cost Check', category: 'Transportation', result: 'Fail', expected: '$1.50/kg', actual: '$1.80/kg', variance: '+20%', explanation: 'Logistics cost exceeds contract rate by 20%. The vendor has charged a premium that is not covered by the fuel surcharge clause.', clauseRef: 'C001 - Page 7, Section 4.1' },
  { id: 'VC004', reportId: 'VR001', checkName: 'Insurance Rate', category: 'Insurance', result: 'Fail', expected: '$0.12/kg', actual: '$0.15/kg', variance: '+25%', explanation: 'Insurance cost exceeds contractual maximum. Review clause 8.1 for rate cap provisions.', clauseRef: 'C001 - Page 12, Section 8.1' },
  { id: 'VC005', reportId: 'VR001', checkName: 'Payment Terms Compliance', category: 'Payment', result: 'Pass', expected: 'Net 45', actual: 'Net 45', variance: '0%', explanation: 'Payment terms are consistent with contract.', clauseRef: 'C001 - Page 10, Section 6.1' },
  { id: 'VC006', reportId: 'VR004', checkName: 'Strawberry Base Price', category: 'Pricing', result: 'Fail', expected: '$10.50/kg', actual: '$12.80/kg', variance: '+21.9%', explanation: 'Significant variance from contracted base price. Vendor may be applying non-contracted seasonal premium.', clauseRef: 'C004 - Page 3, Section 2.1' },
  { id: 'VC007', reportId: 'VR004', checkName: 'Processing Overhead', category: 'Manufacturing', result: 'Warning', expected: '<15% of total', actual: '18.2% of total', variance: '+3.2%', explanation: 'Processing overhead slightly above contractual cap. May trigger renegotiation clause.', clauseRef: 'C004 - Page 6, Section 3.4' },
];
