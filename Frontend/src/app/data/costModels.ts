export interface CostModel {
  id: string;
  name: string;
  vendorId: string;
  vendorName: string;
  productId: string;
  productName: string;
  version: string;
  status: 'Draft' | 'Pending Validation' | 'Validated' | 'Rejected' | 'Approved';
  totalCost: number;
  variance: number;
  lineItems: number;
  uploadedBy: string;
  uploadedAt: string;
  validatedAt: string | null;
  contractRef?: string;
  region?: string;
  targetPeriod?: string;
  initiatedOn?: string;
  ingredientsCost?: number;
  totalFOBPrice?: number;
  period?: string;
}

export const costModels: CostModel[] = [
  { id: 'CM001', name: 'Cargill Soy Protein Q1-2026', vendorId: 'V001', vendorName: 'Cargill Inc.', productId: 'P004', productName: 'Soy Protein Isolate 90%', version: 'v2.1', status: 'Approved', totalCost: 12.40, variance: -2.3, lineItems: 8, uploadedBy: 'John Smith', uploadedAt: '2026-02-15', validatedAt: '2026-02-20', contractRef: 'Cargill Inc. Contract 2025', region: 'North America', targetPeriod: 'Q1 2026', initiatedOn: '2025-12-15', ingredientsCost: 8.45, totalFOBPrice: 10.20, period: 'February 2026' },
  { id: 'CM002', name: 'ADM Corn Syrup Model 2026', vendorId: 'V002', vendorName: 'ADM', productId: 'P003', productName: 'High-Fructose Corn Syrup 55', version: 'v1.0', status: 'Pending Validation', totalCost: 3.20, variance: 6.7, lineItems: 5, uploadedBy: 'Sarah Johnson', uploadedAt: '2026-03-08', validatedAt: null, contractRef: 'ADM Contract 2025', region: 'North America', targetPeriod: 'Q1 2026', initiatedOn: '2026-01-10', ingredientsCost: 1.85, totalFOBPrice: 2.65, period: 'March 2026' },
  { id: 'CM003', name: 'Ingredion Starch Model', vendorId: 'V003', vendorName: 'Ingredion Inc.', productId: 'P005', productName: 'Modified Starch E1442', version: 'v1.2', status: 'Validated', totalCost: 4.85, variance: -1.2, lineItems: 6, uploadedBy: 'Mike Wilson', uploadedAt: '2026-03-01', validatedAt: '2026-03-05', contractRef: 'Ingredion Inc. Contract 2025', region: 'North America', targetPeriod: 'Q1 2026', initiatedOn: '2025-11-20', ingredientsCost: 2.90, totalFOBPrice: 3.95, period: 'March 2026' },
  { id: 'CM004', name: 'Kerry Strawberry Flavor Model', vendorId: 'V004', vendorName: 'Kerry Group', productId: 'P006', productName: 'Natural Strawberry Flavor', version: 'v3.0', status: 'Rejected', totalCost: 45.00, variance: 12.5, lineItems: 12, uploadedBy: 'Emily Davis', uploadedAt: '2026-02-28', validatedAt: '2026-03-04', contractRef: 'Kerry Group Contract 2025', region: 'Europe', targetPeriod: 'Q1 2026', initiatedOn: '2025-12-20', ingredientsCost: 28.50, totalFOBPrice: 38.75, period: 'March 2026' },
  { id: 'CM005', name: 'BASF Citric Acid Model', vendorId: 'V005', vendorName: 'BASF SE', productId: 'P007', productName: 'Citric Acid Anhydrous', version: 'v1.0', status: 'Draft', totalCost: 2.10, variance: 0, lineItems: 3, uploadedBy: 'John Smith', uploadedAt: '2026-03-10', validatedAt: null, contractRef: 'BASF SE Contract 2026', region: 'Europe', targetPeriod: 'Q2 2026', initiatedOn: '2026-02-01', ingredientsCost: 1.20, totalFOBPrice: 1.75, period: 'April 2026' },
  { id: 'CM006', name: 'FRANCIS BAKERIES · Pumpkin Spice Swirl', vendorId: 'V009', vendorName: 'FRANCIS BAKERIES', productId: 'P001', productName: 'Pumpkin Spice Swirl', version: 'v4.2', status: 'Draft', totalCost: 25.31, variance: -0.8, lineItems: 9, uploadedBy: 'Sarah Johnson', uploadedAt: '2026-01-20', validatedAt: null, contractRef: 'FRANCIS BAKERIES Contract 2025 (Pumpkin Spice Swirl)', region: 'North America', targetPeriod: 'Fall 2025', initiatedOn: '2025-12-23', ingredientsCost: 17.94, totalFOBPrice: 25.31, period: 'April 2025' },
  { id: 'CM007', name: 'DSM Vitamin D3 Premix Model', vendorId: 'V010', vendorName: 'DSM-Firmenich', productId: 'P008', productName: 'Vitamin D3 Premix', version: 'v1.0', status: 'Pending Validation', totalCost: 89.00, variance: 11.3, lineItems: 10, uploadedBy: 'Mike Wilson', uploadedAt: '2026-03-11', validatedAt: null, contractRef: 'DSM-Firmenich Contract 2026', region: 'Global', targetPeriod: 'Q2 2026', initiatedOn: '2026-01-15', ingredientsCost: 62.00, totalFOBPrice: 78.50, period: 'April 2026' },
  { id: 'CM008', name: 'Symrise Orange Oil Model', vendorId: 'V007', vendorName: 'Symrise AG', productId: 'P010', productName: 'Orange Oil Cold Pressed', version: 'v2.0', status: 'Validated', totalCost: 32.75, variance: -3.4, lineItems: 7, uploadedBy: 'Emily Davis', uploadedAt: '2026-03-05', validatedAt: '2026-03-09', contractRef: 'Symrise AG Contract 2025', region: 'Europe', targetPeriod: 'Q1 2026', initiatedOn: '2025-12-10', ingredientsCost: 22.40, totalFOBPrice: 28.90, period: 'March 2026' },

  // Multi-month models for FRANCIS BAKERIES contract
  { id: 'CM009', name: 'FRANCIS BAKERIES · Pumpkin Spice Swirl', vendorId: 'V009', vendorName: 'FRANCIS BAKERIES', productId: 'P001', productName: 'Pumpkin Spice Swirl', version: 'v4.3', status: 'Approved', totalCost: 25.80, variance: 1.9, lineItems: 9, uploadedBy: 'Sarah Johnson', uploadedAt: '2025-04-20', validatedAt: '2025-04-25', contractRef: 'FRANCIS BAKERIES Contract 2025 (Pumpkin Spice Swirl)', region: 'North America', targetPeriod: 'Spring 2025', initiatedOn: '2025-04-01', ingredientsCost: 18.22, totalFOBPrice: 25.80, period: 'May 2025' },
  { id: 'CM010', name: 'FRANCIS BAKERIES · Pumpkin Spice Swirl', vendorId: 'V009', vendorName: 'FRANCIS BAKERIES', productId: 'P001', productName: 'Pumpkin Spice Swirl', version: 'v4.4', status: 'Approved', totalCost: 26.10, variance: 1.2, lineItems: 9, uploadedBy: 'Sarah Johnson', uploadedAt: '2025-05-20', validatedAt: '2025-05-28', contractRef: 'FRANCIS BAKERIES Contract 2025 (Pumpkin Spice Swirl)', region: 'North America', targetPeriod: 'Summer 2025', initiatedOn: '2025-05-01', ingredientsCost: 18.50, totalFOBPrice: 26.10, period: 'June 2025' },
  { id: 'CM011', name: 'FRANCIS BAKERIES · Pumpkin Spice Swirl', vendorId: 'V009', vendorName: 'FRANCIS BAKERIES', productId: 'P001', productName: 'Pumpkin Spice Swirl', version: 'v4.5', status: 'Validated', totalCost: 25.95, variance: -0.6, lineItems: 9, uploadedBy: 'Sarah Johnson', uploadedAt: '2025-06-20', validatedAt: '2025-06-26', contractRef: 'FRANCIS BAKERIES Contract 2025 (Pumpkin Spice Swirl)', region: 'North America', targetPeriod: 'Summer 2025', initiatedOn: '2025-06-01', ingredientsCost: 18.35, totalFOBPrice: 25.95, period: 'July 2025' },

  // Multi-month models for Cargill contract
  { id: 'CM012', name: 'Cargill Soy Protein Q1-2026', vendorId: 'V001', vendorName: 'Cargill Inc.', productId: 'P004', productName: 'Soy Protein Isolate 90%', version: 'v2.2', status: 'Approved', totalCost: 12.65, variance: 2.0, lineItems: 8, uploadedBy: 'John Smith', uploadedAt: '2026-03-15', validatedAt: '2026-03-20', contractRef: 'Cargill Inc. Contract 2025', region: 'North America', targetPeriod: 'Q1 2026', initiatedOn: '2026-01-15', ingredientsCost: 8.70, totalFOBPrice: 10.45, period: 'March 2026' },
  { id: 'CM013', name: 'Cargill Soy Protein Q2-2026', vendorId: 'V001', vendorName: 'Cargill Inc.', productId: 'P004', productName: 'Soy Protein Isolate 90%', version: 'v2.3', status: 'Draft', totalCost: 12.80, variance: 1.2, lineItems: 8, uploadedBy: 'John Smith', uploadedAt: '2026-04-10', validatedAt: null, contractRef: 'Cargill Inc. Contract 2025', region: 'North America', targetPeriod: 'Q2 2026', initiatedOn: '2026-02-15', ingredientsCost: 8.85, totalFOBPrice: 10.60, period: 'April 2026' },
];

// --- Ingredient Line Items ---
export interface IngredientLineItem {
  id: string;
  costModelId: string;
  ingredient: string;
  quantity: number;
  unitCost: number;
  unitsPerCase: number;
  totalCost: number;
  priorCost: number;
  rateOfChange: number;
  allowableChangeFrequency: string;
  withinAcceptance: boolean;
  notes: string;
  status: 'Approved' | 'Flagged' | 'Pending';
  agentSummary: string;
  contractRef?: string;
}

export const ingredientLineItems: IngredientLineItem[] = [
  // CM006 - FRANCIS BAKERIES Pumpkin Spice Swirl
  { id: 'ILI001', costModelId: 'CM006', ingredient: 'Flour', quantity: 6, unitCost: 0.02000, unitsPerCase: 24, totalCost: 0.12, priorCost: 0.12, rateOfChange: 0.00, allowableChangeFrequency: 'Fixed for Term', withinAcceptance: true, notes: 'Flour is priced at $0.02 per gram. Price is fixed for the term of the contract.', status: 'Approved', agentSummary: 'Change is not allowed as per contract (fixed for term). No rate of change detected. (Rate of change: 0.00%)', contractRef: 'C-Citation' },
  { id: 'ILI002', costModelId: 'CM006', ingredient: 'Milk', quantity: 12, unitCost: 1.20000, unitsPerCase: 12, totalCost: 14.40, priorCost: 14.12, rateOfChange: 1.98, allowableChangeFrequency: 'Monthly', withinAcceptance: true, notes: 'Milk ingredient pricing is based on commodity pricing. Price may change monthly.', status: 'Approved', agentSummary: 'Change is allowed as per contract (monthly). Rate of change is 1.98%, which is within the threshold. No errors detected. (Rate of change: 1.98%)', contractRef: 'C-Citation' },
  { id: 'ILI003', costModelId: 'CM006', ingredient: 'Packaging', quantity: 50, unitCost: 0.06760, unitsPerCase: 40, totalCost: 3.38, priorCost: 3.38, rateOfChange: 0.00, allowableChangeFrequency: 'Fixed for Term', withinAcceptance: true, notes: 'Packaging is priced at $1.16. Fixed for the term of the contract.', status: 'Approved', agentSummary: 'Change is not allowed as per contract (fixed for term). No rate of change detected. No errors detected. (Rate of change: 0.00%)', contractRef: 'C-Citation' },
  { id: 'ILI004', costModelId: 'CM006', ingredient: 'Salt', quantity: 2, unitCost: 0.02000, unitsPerCase: 8, totalCost: 0.04, priorCost: 0.04, rateOfChange: 0.00, allowableChangeFrequency: 'Fixed for Term', withinAcceptance: true, notes: 'Salt is priced at $0.02 per gram. Price is fixed for the term of the contract.', status: 'Approved', agentSummary: 'Change is not allowed as per contract (fixed for term). No rate of change detected. No errors detected. (Rate of change: 0.00%)', contractRef: 'C-Citation' },
  { id: 'ILI005', costModelId: 'CM006', ingredient: 'Water', quantity: 0, unitCost: 0.01000, unitsPerCase: 36, totalCost: 0.00, priorCost: 0.00, rateOfChange: 0.00, allowableChangeFrequency: 'Fixed for Term', withinAcceptance: true, notes: 'Water is priced at $0.01 per gram. Price is fixed for the term of the contract.', status: 'Approved', agentSummary: 'Change is not allowed as per contract. No rate of change detected.', contractRef: 'C-Citation' },

  // CM001 - Cargill
  { id: 'ILI006', costModelId: 'CM001', ingredient: 'Raw Soy Beans', quantity: 10, unitCost: 0.48000, unitsPerCase: 20, totalCost: 4.80, priorCost: 4.65, rateOfChange: 3.23, allowableChangeFrequency: 'Quarterly', withinAcceptance: true, notes: 'Soy bean pricing follows commodity index.', status: 'Approved', agentSummary: 'Rate of change 3.23% is within quarterly allowance.' },
  { id: 'ILI007', costModelId: 'CM001', ingredient: 'Soy Lecithin', quantity: 5, unitCost: 0.24000, unitsPerCase: 20, totalCost: 1.20, priorCost: 1.15, rateOfChange: 4.35, allowableChangeFrequency: 'Fixed for Term', withinAcceptance: false, notes: 'Lecithin pricing fixed per contract.', status: 'Flagged', agentSummary: 'Price change detected on fixed term item. Requires review.' },
  { id: 'ILI008', costModelId: 'CM001', ingredient: 'Processing Aid', quantity: 3, unitCost: 0.28000, unitsPerCase: 20, totalCost: 0.85, priorCost: 0.80, rateOfChange: 6.25, allowableChangeFrequency: 'Annually', withinAcceptance: false, notes: 'Processing aid cost increased.', status: 'Flagged', agentSummary: 'Annual change exceeds 5% threshold.' },

  // CM009 - FRANCIS BAKERIES May 2025
  { id: 'ILI009', costModelId: 'CM009', ingredient: 'Flour', quantity: 6, unitCost: 0.02000, unitsPerCase: 24, totalCost: 0.12, priorCost: 0.12, rateOfChange: 0.00, allowableChangeFrequency: 'Fixed for Term', withinAcceptance: true, notes: 'Flour pricing unchanged.', status: 'Approved', agentSummary: 'No change detected. Compliant.' },
  { id: 'ILI010', costModelId: 'CM009', ingredient: 'Milk', quantity: 12, unitCost: 1.22000, unitsPerCase: 12, totalCost: 14.64, priorCost: 14.40, rateOfChange: 1.67, allowableChangeFrequency: 'Monthly', withinAcceptance: true, notes: 'Milk pricing adjusted per commodity index.', status: 'Approved', agentSummary: 'Monthly change of 1.67% is within threshold.' },
  { id: 'ILI011', costModelId: 'CM009', ingredient: 'Packaging', quantity: 50, unitCost: 0.06760, unitsPerCase: 40, totalCost: 3.38, priorCost: 3.38, rateOfChange: 0.00, allowableChangeFrequency: 'Fixed for Term', withinAcceptance: true, notes: 'Packaging fixed for term.', status: 'Approved', agentSummary: 'No change. Compliant.' },
  { id: 'ILI012', costModelId: 'CM009', ingredient: 'Salt', quantity: 2, unitCost: 0.02000, unitsPerCase: 8, totalCost: 0.04, priorCost: 0.04, rateOfChange: 0.00, allowableChangeFrequency: 'Fixed for Term', withinAcceptance: true, notes: 'Salt fixed for term.', status: 'Approved', agentSummary: 'No change. Compliant.' },
  { id: 'ILI013', costModelId: 'CM009', ingredient: 'Water', quantity: 0, unitCost: 0.01000, unitsPerCase: 36, totalCost: 0.00, priorCost: 0.00, rateOfChange: 0.00, allowableChangeFrequency: 'Fixed for Term', withinAcceptance: true, notes: 'Water fixed for term.', status: 'Approved', agentSummary: 'No change. Compliant.' },

  // CM010 - FRANCIS BAKERIES June 2025
  { id: 'ILI014', costModelId: 'CM010', ingredient: 'Flour', quantity: 6, unitCost: 0.02000, unitsPerCase: 24, totalCost: 0.12, priorCost: 0.12, rateOfChange: 0.00, allowableChangeFrequency: 'Fixed for Term', withinAcceptance: true, notes: 'Flour pricing unchanged.', status: 'Approved', agentSummary: 'No change detected. Compliant.' },
  { id: 'ILI015', costModelId: 'CM010', ingredient: 'Milk', quantity: 12, unitCost: 1.24000, unitsPerCase: 12, totalCost: 14.88, priorCost: 14.64, rateOfChange: 1.64, allowableChangeFrequency: 'Monthly', withinAcceptance: true, notes: 'Milk pricing adjusted per commodity index.', status: 'Approved', agentSummary: 'Monthly change of 1.64% is within threshold.' },
  { id: 'ILI016', costModelId: 'CM010', ingredient: 'Packaging', quantity: 50, unitCost: 0.06760, unitsPerCase: 40, totalCost: 3.38, priorCost: 3.38, rateOfChange: 0.00, allowableChangeFrequency: 'Fixed for Term', withinAcceptance: true, notes: 'Packaging fixed for term.', status: 'Approved', agentSummary: 'No change. Compliant.' },
  { id: 'ILI017', costModelId: 'CM010', ingredient: 'Salt', quantity: 2, unitCost: 0.02000, unitsPerCase: 8, totalCost: 0.04, priorCost: 0.04, rateOfChange: 0.00, allowableChangeFrequency: 'Fixed for Term', withinAcceptance: true, notes: 'Salt fixed for term.', status: 'Approved', agentSummary: 'No change. Compliant.' },
  { id: 'ILI018', costModelId: 'CM010', ingredient: 'Water', quantity: 0, unitCost: 0.01000, unitsPerCase: 36, totalCost: 0.00, priorCost: 0.00, rateOfChange: 0.00, allowableChangeFrequency: 'Fixed for Term', withinAcceptance: true, notes: 'Water fixed for term.', status: 'Approved', agentSummary: 'No change. Compliant.' },

  // CM011 - FRANCIS BAKERIES July 2025
  { id: 'ILI019', costModelId: 'CM011', ingredient: 'Flour', quantity: 6, unitCost: 0.02000, unitsPerCase: 24, totalCost: 0.12, priorCost: 0.12, rateOfChange: 0.00, allowableChangeFrequency: 'Fixed for Term', withinAcceptance: true, notes: 'Flour pricing unchanged.', status: 'Approved', agentSummary: 'No change detected. Compliant.' },
  { id: 'ILI020', costModelId: 'CM011', ingredient: 'Milk', quantity: 12, unitCost: 1.23000, unitsPerCase: 12, totalCost: 14.76, priorCost: 14.88, rateOfChange: -0.81, allowableChangeFrequency: 'Monthly', withinAcceptance: true, notes: 'Milk pricing decreased slightly.', status: 'Approved', agentSummary: 'Monthly change of -0.81% is within threshold.' },
  { id: 'ILI021', costModelId: 'CM011', ingredient: 'Packaging', quantity: 50, unitCost: 0.06760, unitsPerCase: 40, totalCost: 3.38, priorCost: 3.38, rateOfChange: 0.00, allowableChangeFrequency: 'Fixed for Term', withinAcceptance: true, notes: 'Packaging fixed for term.', status: 'Approved', agentSummary: 'No change. Compliant.' },
  { id: 'ILI022', costModelId: 'CM011', ingredient: 'Salt', quantity: 2, unitCost: 0.02000, unitsPerCase: 8, totalCost: 0.04, priorCost: 0.04, rateOfChange: 0.00, allowableChangeFrequency: 'Fixed for Term', withinAcceptance: true, notes: 'Salt fixed for term.', status: 'Approved', agentSummary: 'No change. Compliant.' },
  { id: 'ILI023', costModelId: 'CM011', ingredient: 'Water', quantity: 0, unitCost: 0.01000, unitsPerCase: 36, totalCost: 0.00, priorCost: 0.00, rateOfChange: 0.00, allowableChangeFrequency: 'Fixed for Term', withinAcceptance: true, notes: 'Water fixed for term.', status: 'Approved', agentSummary: 'No change. Compliant.' },
];

// --- Manufacturing Line Items ---
export interface ManufacturingLineItem {
  id: string;
  costModelId: string;
  item: string;
  cost: number;
  priorForCost: number;
  rateOfChange: number;
  allowableChangeFrequency: string;
  noted: boolean;
  status: 'Approved' | 'Flagged' | 'Pending';
  agentSummary: string;
}

export const manufacturingLineItems: ManufacturingLineItem[] = [
  // CM006
  { id: 'MLI001', costModelId: 'CM006', item: 'Labor Per Case', cost: 1, priorForCost: 1, rateOfChange: 0.0, allowableChangeFrequency: 'Annually', noted: true, status: 'Approved', agentSummary: 'Cost type: labor_per_case exists in contract terms (allowance_check: true). Allowable change frequency: Annually, from contract. Adjustment occurs annually on January 1. Calculated rate_of_change_percentage: 0.0% (provided). Rate of change is within the allowed threshold (<= 105%). Cost is compliant with contract terms.' },
  { id: 'MLI002', costModelId: 'CM006', item: 'Shrink', cost: 0.02, priorForCost: 0.02, rateOfChange: 0.0, allowableChangeFrequency: 'Fixed for Term', noted: true, status: 'Approved', agentSummary: 'Cost type: shrink_percentage exists in contract terms (allowance_check: true). Allowable change frequency: Fixed for Term, from contract. Fixed for the term of the contract. Calculated rate_of_change_percentage: 0.0% (provided). Price is fixed for the term, no change detected. Cost is compliant with contract terms.' },
  { id: 'MLI003', costModelId: 'CM006', item: 'Overhead Per Case', cost: 2.5, priorForCost: 2.2, rateOfChange: 0.0, allowableChangeFrequency: 'Annually', noted: true, status: 'Approved', agentSummary: 'Cost type: overhead_per_case exists in contract terms (allowance_check: true). Allowable change frequency: Annually, from contract. Adjustment occurs annually on January 1 (open mutual agreement). Calculated rate_of_change_percentage: 0.0% (provided). Rate of change is within the allowed threshold (<= 105%). Cost is compliant with contract terms.' },
  { id: 'MLI004', costModelId: 'CM006', item: 'Profit Per Case', cost: 1.5, priorForCost: 1.1, rateOfChange: 0.0, allowableChangeFrequency: 'Fixed for Term', noted: false, status: 'Approved', agentSummary: 'Cost type: profit_per_case exists in contract terms (allowance_check: true). Allowable change frequency: Fixed for Term (from contract. Fixed for the term of the contract). Calculated rate_of_change_percentage: 0.0% (provided). Price is fixed for the term, no change detected. Cost is compliant with contract terms.' },

  // CM001
  { id: 'MLI005', costModelId: 'CM001', item: 'Processing Fee', cost: 2.50, priorForCost: 2.40, rateOfChange: 4.17, allowableChangeFrequency: 'Quarterly', noted: true, status: 'Approved', agentSummary: 'Processing fee within quarterly allowance of 5%.' },
  { id: 'MLI006', costModelId: 'CM001', item: 'Quality Testing', cost: 1.20, priorForCost: 1.15, rateOfChange: 4.35, allowableChangeFrequency: 'Annually', noted: true, status: 'Approved', agentSummary: 'QA costs compliant with annual review terms.' },
  { id: 'MLI007', costModelId: 'CM001', item: 'Overhead Allocation', cost: 0.95, priorForCost: 0.90, rateOfChange: 5.56, allowableChangeFrequency: 'Annually', noted: false, status: 'Flagged', agentSummary: 'Overhead exceeds 5% threshold. Review recommended.' },
];

// --- Freight Line Items ---
export interface FreightLineItem {
  id: string;
  costModelId: string;
  freightLocation: string;
  lessThan10000: number;
  twentyThousand: number;
  ftl: number;
  targetOrderBracket: string;
  freightPerCS: number;
}

export const freightLineItems: FreightLineItem[] = [
  // CM006
  { id: 'FLI001', costModelId: 'CM006', freightLocation: 'Aberdeen, MD', lessThan10000: 2.45, twentyThousand: 2.15, ftl: 2.00, targetOrderBracket: '20,000 lbs', freightPerCS: 2.15 },
  { id: 'FLI002', costModelId: 'CM006', freightLocation: 'Conklin, NY', lessThan10000: 2.00, twentyThousand: 2.40, ftl: 1.00, targetOrderBracket: '>10,000 lbs', freightPerCS: 2.00 },
  { id: 'FLI003', costModelId: 'CM006', freightLocation: 'Phoenix, AZ', lessThan10000: 3.48, twentyThousand: 3.52, ftl: 3.00, targetOrderBracket: '>10,000 lbs', freightPerCS: 3.48 },
  { id: 'FLI004', costModelId: 'CM006', freightLocation: 'Piscataway, NJ', lessThan10000: 2.23, twentyThousand: 1.72, ftl: 1.20, targetOrderBracket: 'FTL', freightPerCS: 1.20 },

  // CM001
  { id: 'FLI005', costModelId: 'CM001', freightLocation: 'Chicago, IL', lessThan10000: 1.80, twentyThousand: 1.50, ftl: 1.20, targetOrderBracket: 'FTL', freightPerCS: 1.20 },
  { id: 'FLI006', costModelId: 'CM001', freightLocation: 'Houston, TX', lessThan10000: 2.10, twentyThousand: 1.85, ftl: 1.50, targetOrderBracket: '20,000 lbs', freightPerCS: 1.85 },
  { id: 'FLI007', costModelId: 'CM001', freightLocation: 'Los Angeles, CA', lessThan10000: 3.20, twentyThousand: 2.80, ftl: 2.40, targetOrderBracket: '>10,000 lbs', freightPerCS: 2.80 },
];

// --- Delivered Pricing ---
export interface DeliveredPricingItem {
  id: string;
  costModelId: string;
  location: string;
  deliveredPricePerCS: number;
}

export const deliveredPricingItems: DeliveredPricingItem[] = [
  // CM006
  { id: 'DPI001', costModelId: 'CM006', location: 'Aberdeen, MD', deliveredPricePerCS: 27.46 },
  { id: 'DPI002', costModelId: 'CM006', location: 'Conklin, NY', deliveredPricePerCS: 27.81 },
  { id: 'DPI003', costModelId: 'CM006', location: 'Phoenix, AZ', deliveredPricePerCS: 28.79 },
  { id: 'DPI004', costModelId: 'CM006', location: 'Piscataway, NJ', deliveredPricePerCS: 26.81 },

  // CM001
  { id: 'DPI005', costModelId: 'CM001', location: 'Chicago, IL', deliveredPricePerCS: 13.60 },
  { id: 'DPI006', costModelId: 'CM001', location: 'Houston, TX', deliveredPricePerCS: 14.25 },
  { id: 'DPI007', costModelId: 'CM001', location: 'Los Angeles, CA', deliveredPricePerCS: 15.20 },
];

// Keep legacy line items for backward compatibility
export interface CostModelLineItem {
  id: string;
  costModelId: string;
  component: string;
  category: string;
  vendorPrice: number;
  marketPrice: number;
  variance: number;
  contractRef: string;
  status: 'Match' | 'Variance' | 'Discrepancy';
}

export const costModelLineItems: CostModelLineItem[] = [
  { id: 'LI001', costModelId: 'CM001', component: 'Raw Soy Beans', category: 'Raw Material', vendorPrice: 4.80, marketPrice: 4.65, variance: 3.23, contractRef: 'C001 - Section 2.1', status: 'Variance' },
  { id: 'LI002', costModelId: 'CM001', component: 'Processing Fee', category: 'Manufacturing', vendorPrice: 2.50, marketPrice: 2.40, variance: 4.17, contractRef: 'C001 - Section 2.3', status: 'Variance' },
  { id: 'LI003', costModelId: 'CM001', component: 'Quality Testing', category: 'QA/QC', vendorPrice: 1.20, marketPrice: 1.15, variance: 4.35, contractRef: 'C001 - Section 5.2', status: 'Match' },
  { id: 'LI004', costModelId: 'CM001', component: 'Packaging', category: 'Packaging', vendorPrice: 0.85, marketPrice: 0.80, variance: 6.25, contractRef: 'C001 - Section 3.5', status: 'Variance' },
  { id: 'LI005', costModelId: 'CM001', component: 'Logistics', category: 'Transportation', vendorPrice: 1.80, marketPrice: 1.50, variance: 20.0, contractRef: 'C001 - Section 4.1', status: 'Discrepancy' },
  { id: 'LI006', costModelId: 'CM001', component: 'Overhead Allocation', category: 'Overhead', vendorPrice: 0.95, marketPrice: 0.90, variance: 5.56, contractRef: 'C001 - Section 2.6', status: 'Match' },
  { id: 'LI007', costModelId: 'CM001', component: 'Insurance', category: 'Insurance', vendorPrice: 0.15, marketPrice: 0.12, variance: 25.0, contractRef: 'C001 - Section 8.1', status: 'Discrepancy' },
  { id: 'LI008', costModelId: 'CM001', component: 'Margin', category: 'Vendor Margin', vendorPrice: 0.15, marketPrice: 0.00, variance: 0, contractRef: 'N/A', status: 'Match' },
];