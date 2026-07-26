export const complianceTrendData = [
  { month: 'Jul', compliance: 82, target: 90 },
  { month: 'Aug', compliance: 85, target: 90 },
  { month: 'Sep', compliance: 78, target: 90 },
  { month: 'Oct', compliance: 88, target: 90 },
  { month: 'Nov', compliance: 91, target: 90 },
  { month: 'Dec', compliance: 87, target: 90 },
  { month: 'Jan', compliance: 93, target: 90 },
  { month: 'Feb', compliance: 90, target: 90 },
  { month: 'Mar', compliance: 94, target: 90 },
];

export const vendorPerformanceData = [
  { vendor: 'Givaudan SA', score: 98, contracts: 9, onTime: 100, variance: -0.8 },
  { vendor: 'Cargill Inc.', score: 92, contracts: 12, onTime: 95, variance: -2.3 },
  { vendor: 'BASF SE', score: 91, contracts: 4, onTime: 98, variance: 1.2 },
  { vendor: 'Ingredion Inc.', score: 89, contracts: 6, onTime: 92, variance: -1.2 },
  { vendor: 'Symrise AG', score: 89, contracts: 7, onTime: 94, variance: -3.4 },
  { vendor: 'ADM', score: 85, contracts: 8, onTime: 88, variance: 6.7 },
  { vendor: 'DSM-Firmenich', score: 82, contracts: 6, onTime: 90, variance: 11.3 },
  { vendor: 'Kerry Group', score: 72, contracts: 5, onTime: 85, variance: 12.5 },
];

export const varianceHeatmapData = [
  { vendor: 'Cargill', rawMaterial: 3.2, processing: 4.2, packaging: 6.3, logistics: 20.0, overhead: 5.6 },
  { vendor: 'ADM', rawMaterial: 5.1, processing: 2.8, packaging: 3.5, logistics: 8.2, overhead: 4.1 },
  { vendor: 'Ingredion', rawMaterial: 1.8, processing: 3.5, packaging: 2.1, logistics: 5.4, overhead: 2.8 },
  { vendor: 'Kerry', rawMaterial: 21.9, processing: 18.2, packaging: 8.5, logistics: 12.3, overhead: 15.0 },
  { vendor: 'BASF', rawMaterial: 2.5, processing: 1.8, packaging: 3.2, logistics: 4.5, overhead: 2.1 },
  { vendor: 'Givaudan', rawMaterial: 0.5, processing: 1.2, packaging: 0.8, logistics: 2.1, overhead: 1.5 },
];

export const marketPriceData = [
  { date: 'Jan', vanillaBeans: 265, cocoaButter: 7.9, soybeans: 6.5, cornSyrup: 1.8, citricAcid: 1.4 },
  { date: 'Feb', vanillaBeans: 272, cocoaButter: 8.1, soybeans: 6.3, cornSyrup: 1.82, citricAcid: 1.42 },
  { date: 'Mar', vanillaBeans: 285, cocoaButter: 8.45, soybeans: 6.2, cornSyrup: 1.85, citricAcid: 1.45 },
  { date: 'Apr', vanillaBeans: 278, cocoaButter: 8.3, soybeans: 6.4, cornSyrup: 1.83, citricAcid: 1.43 },
  { date: 'May', vanillaBeans: 290, cocoaButter: 8.5, soybeans: 6.1, cornSyrup: 1.87, citricAcid: 1.46 },
  { date: 'Jun', vanillaBeans: 295, cocoaButter: 8.6, soybeans: 6.0, cornSyrup: 1.9, citricAcid: 1.48 },
];

export const spendByCategoryData = [
  { name: 'Raw Materials', value: 12500000, color: '#4F46E5' },
  { name: 'Flavors & Fragrances', value: 6230000, color: '#14B8A6' },
  { name: 'Sweeteners', value: 3780000, color: '#8B5CF6' },
  { name: 'Proteins', value: 2890000, color: '#F59E0B' },
  { name: 'Vitamins & Nutrition', value: 2100000, color: '#EF4444' },
  { name: 'Other', value: 1850000, color: '#64748B' },
];
