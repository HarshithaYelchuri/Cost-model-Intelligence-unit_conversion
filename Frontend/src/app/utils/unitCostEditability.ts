/**
 * Unit cost is editable when (number of cost models for the contract) % allowable_change_period === 0.
 * `allowable_change_period` comes from contract_extracted_ingredients.rules (months cadence).
 */
export function isUnitCostEditableByContractModelCount(
  contractCostModelCount: number,
  allowableChangePeriod: number | null | undefined
): boolean {
  const n = allowableChangePeriod;
  if (n == null || n <= 0) return true;
  return contractCostModelCount % n === 0;
}
