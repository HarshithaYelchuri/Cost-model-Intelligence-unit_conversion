import type { ExtractedIngredientApiRow } from '../api/apiClient';

/** Section key for the "Materials & ingredients" tab on Review & confirm — must match grouping logic. */
export const MATERIALS_INGREDIENTS_SECTION = 'Materials & ingredients';

export const INGREDIENT_SECTION_ORDER = [
  MATERIALS_INGREDIENTS_SECTION,
  'Manufacturing & conversion costs',
  'Packaging & logistics',
  'Fees, indices & adjustments',
  'Other',
] as const;

export function inferIngredientLineCategory(name: string): string {
  const n = name.toLowerCase();
  if (
    /\blabor\b|\boverhead\b|\bmfr\b|conversion|processing fee|co-?pack|manufactur/.test(n)
  ) {
    return 'Manufacturing & conversion costs';
  }
  if (/\bfreight\b|\bshipping\b|logistics|warehous|pallet|packaging material/.test(n)) {
    return 'Packaging & logistics';
  }
  if (/\bfee\b|surcharge|index|escalation|cpi|admin/.test(n)) {
    return 'Fees, indices & adjustments';
  }
  return MATERIALS_INGREDIENTS_SECTION;
}

export function resolveIngredientSection(ing: ExtractedIngredientApiRow): string {
  const c = ing.line_category?.trim();
  if (c) return c;
  return inferIngredientLineCategory(ing.extracted_name);
}

/**
 * Product / consumable packaging lines (should seed under Ingredients), as opposed to
 * freight, shipping, or warehouse-movement charges (Freight tab).
 * Used when contract `line_category` is `Packaging & logistics`.
 */
export function isPackagingSuppliesExtractedName(name: string): boolean {
  const raw = (name || '').trim();
  if (!raw) return false;
  const n = raw.toLowerCase();
  // Pure movement lines — keep on Freight even if the word "logistics" appears elsewhere.
  if (/^(freight|shipping|ftl|ltl|drayage)\s*$/i.test(raw)) {
    return false;
  }
  return (
    /\bpackaging\b/.test(n) ||
    /\bpack\s+material|\bpackaging\s+material/.test(n) ||
    /\b(pouch|bottle|carton|corrugat|closure|sleeve|tray|jar|blister|overwrap|shrink\s*film|stretch\s*wrap|label\b|lid\b|cap\b|can\b|flexible\s+pack|rigid\s+pack|inner\s+pack|outer\s+pack|primary\s+pack|secondary\s+pack|bundle\s+wrap|pallet\s*wrap|film\b|foil\b|pouch\s*film)/i.test(
      n
    )
  );
}

const SECTION_ORDER_LIST = INGREDIENT_SECTION_ORDER as readonly string[];

export function ingredientSectionSortKey(section: string): number {
  const i = SECTION_ORDER_LIST.indexOf(section);
  return i === -1 ? SECTION_ORDER_LIST.length : i;
}

/** Count of line items in the same bucket as the Review & confirm "Materials & ingredients" tab. */
export function countMaterialsIngredientsLineItems(
  ingredients: ExtractedIngredientApiRow[]
): number {
  return ingredients.filter((ing) => resolveIngredientSection(ing) === MATERIALS_INGREDIENTS_SECTION)
    .length;
}
