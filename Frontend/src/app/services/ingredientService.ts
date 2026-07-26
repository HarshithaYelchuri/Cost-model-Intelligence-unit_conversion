import { apiCall } from '../api/apiClient';

export interface IngredientProductUsage {
  product_id: string;
  product_name: string;
  vendor_id: string | null;
  vendor_name: string | null;
  quantity: number;
  unit: string;
  cost: number | null;
  percentage: number | null;
}

export async function fetchIngredientProductUsages(ingredientId: string): Promise<IngredientProductUsage[]> {
  return apiCall<IngredientProductUsage[]>(`/ingredients/${ingredientId}/product-usages`);
}
