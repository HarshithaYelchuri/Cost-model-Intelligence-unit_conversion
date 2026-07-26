/**
 * BOM / ingredient unit normalization — keep in sync with Backend ``product_bom.normalize_unit_key``
 * and Frontend ``ProductFormPage`` conversion tables.
 */

export function normalizeUnitKey(unit: string): string {
  const normalized = unit.trim().toLowerCase();
  const aliases: Record<string, string> = {
    l: 'L',
    ml: 'ml',
    'm l': 'ml',
    milliliter: 'ml',
    millilitre: 'ml',
    milliliters: 'ml',
    millilitres: 'ml',
    liters: 'L',
    litres: 'L',
    liter: 'L',
    litre: 'L',
    ltr: 'L',
    ltrs: 'L',
    gram: 'g',
    grams: 'g',
    gm: 'g',
    gms: 'g',
    kilogram: 'kg',
    kilograms: 'kg',
    kgs: 'kg',
    milligram: 'mg',
    milligrams: 'mg',
    ounce: 'oz',
    ounces: 'oz',
    pound: 'lb',
    pounds: 'lb',
    lbs: 'lb',
    unit: 'unit',
    units: 'unit',
    pc: 'pcs',
    piece: 'pcs',
    pieces: 'pcs',
    package: 'pkg',
    packages: 'pkg',
  };
  return aliases[normalized] ?? normalized;
}

/** Convert ``quantity`` expressed in ``fromUnit`` into ``toUnit`` when both are in the same mass or volume family. */
export function convertQuantityToTargetUnit(
  quantity: number,
  fromUnitRaw: string,
  toUnitRaw: string
): number | null {
  const fromUnit = normalizeUnitKey(fromUnitRaw);
  const toUnit = normalizeUnitKey(toUnitRaw);
  if (fromUnit === toUnit) return quantity;

  const weightToGram: Record<string, number> = {
    mg: 0.001,
    g: 1,
    kg: 1000,
    oz: 28.349523125,
    lb: 453.59237,
  };
  const volumeToMl: Record<string, number> = {
    ml: 1,
    L: 1000,
    'fl oz': 29.5735295625,
    tsp: 4.92892159375,
    tbsp: 14.78676478125,
    cup: 236.5882365,
    gal: 3785.411784,
  };

  const wf = weightToGram[fromUnit];
  const wt = weightToGram[toUnit];
  if (wf != null && wt != null) {
    return (quantity * wf) / wt;
  }
  const vf = volumeToMl[fromUnit];
  const vt = volumeToMl[toUnit];
  if (vf != null && vt != null) {
    return (quantity * vf) / vt;
  }
  return null;
}

/** Quantity in ingredient catalog (master) unit; null if BOM unit cannot be converted. */
export function quantityInCatalogUnit(
  quantity: number,
  bomUnitRaw: string,
  catalogUnitRaw: string
): number | null {
  const converted = convertQuantityToTargetUnit(quantity, bomUnitRaw, catalogUnitRaw);
  if (converted != null) return converted;
  if (normalizeUnitKey(bomUnitRaw) === normalizeUnitKey(catalogUnitRaw)) return quantity;
  return null;
}

/**
 * Display string: cost for one ingredient master unit, using the line total and BOM qty/unit shown in the UI.
 * Example: total $0.25 for 500 ml with master unit L → ``$0.50/L``.
 */
export function formatBomLineCostPerMasterUnit(
  lineTotal: number,
  quantityDisplayed: number,
  bomUnit: string,
  catalogUnit: string
): string {
  const u = (catalogUnit || '').trim();
  if (!u) return '—';
  const qm = quantityInCatalogUnit(quantityDisplayed, bomUnit, u);
  if (qm == null || qm <= 0 || !Number.isFinite(lineTotal)) return '—';
  const per = lineTotal / qm;
  if (!Number.isFinite(per) || per < 0) return '—';
  const abs = Math.abs(per);
  let num: string;
  if (abs >= 0.01) num = per.toFixed(2);
  else if (abs >= 0.0001) num = per.toFixed(4);
  else num = per.toPrecision(2);
  return `$${num}/${u}`;
}
