import { useState, useEffect, useRef, useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { createPortal } from 'react-dom';
import {
  Save, ArrowLeft, Search, X, Leaf, Building2, Package, DollarSign, Plus,
  CheckCircle2, ChevronDown, Check, FileX, FileCheck, FileText, Info, AlertCircle, Zap,
} from 'lucide-react';
import { Breadcrumbs, PageHeader, Card, Button } from '../components/ui-shared';
import { fetchVendors, fetchIngredients, fetchAllVendorSources, mapApiIngredientListItemToUi } from '../api/apiClient';
import {
  createProduct,
  updateProduct,
  fetchProductById,
  fetchProductBom,
  addBomItem,
  updateBomItem,
  deleteBomItem,
  type ProductCreatePayload,
} from '../services/productService';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';

const CATEGORIES = ['Extracts', 'Cocoa Products', 'Sweeteners', 'Proteins', 'Starches', 'Flavors', 'Acids', 'Vitamins', 'Blends'];

/** Rounded BOM-derived estimate stored as product ``unit_cost`` JSON for the current UTC month (server-side key). */
function roundEstimatedUnitCost(n: number): number {
  return Math.round(n * 100) / 100;
}

/** BOM line / footer totals: up to 3 decimals, trim trailing zeros. */
function formatBomItemCost(n: number): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 3 });
}

const inputClass = (hasError: boolean = false) =>
  `w-full px-3 py-2 bg-card border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors ${hasError ? 'border-destructive' : 'border-border'}`;

// ─── CategoryCombobox ─────────────────────────────────────────────────────────
interface CategoryComboboxProps {
  value: string;
  onChange: (value: string) => void;
  options: string[];
}

function CategoryCombobox({ value, onChange, options }: CategoryComboboxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchValue, setSearchValue] = useState(value);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setSearchValue(value); }, [value]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        if (searchValue.trim() && searchValue !== value) onChange(searchValue.trim());
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [searchValue, value, onChange]);

  const filteredOptions = options.filter(opt => opt.toLowerCase().includes(searchValue.toLowerCase()));

  return (
    <div ref={wrapperRef} className="relative">
      <div className="relative">
        <input
          type="text"
          value={searchValue}
          onChange={e => { setSearchValue(e.target.value); setIsOpen(true); }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={e => {
            if (e.key === 'Enter' && searchValue.trim()) { e.preventDefault(); onChange(searchValue.trim()); setIsOpen(false); }
            else if (e.key === 'Escape') setIsOpen(false);
          }}
          placeholder="Select or type a category..."
          className={inputClass(false)}
          style={{ fontSize: '0.8125rem', paddingRight: '2.5rem' }}
        />
        <button type="button" onClick={() => setIsOpen(!isOpen)}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground transition-colors">
          <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>
      <AnimatePresence>
        {isOpen && (
          <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.15 }}
            className="absolute z-50 w-full mt-1 bg-card border border-border rounded-lg shadow-lg max-h-60 overflow-y-auto">
            {filteredOptions.length > 0 ? (
              <div className="py-1">
                {filteredOptions.map(option => (
                  <button key={option} type="button"
                    onClick={() => { onChange(option); setSearchValue(option); setIsOpen(false); }}
                    className="w-full px-3 py-2 text-left hover:bg-muted transition-colors flex items-center justify-between">
                    <span className="text-foreground" style={{ fontSize: '0.8125rem' }}>{option}</span>
                    {value === option && <Check className="w-4 h-4 text-primary" />}
                  </button>
                ))}
              </div>
            ) : searchValue.trim() ? (
              <div className="py-2 px-3">
                <p className="text-muted-foreground" style={{ fontSize: '0.75rem' }}>Press Enter to add "{searchValue.trim()}"</p>
              </div>
            ) : (
              <div className="py-2 px-3">
                <p className="text-muted-foreground" style={{ fontSize: '0.75rem' }}>No categories found</p>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ─── InfoTooltip ─────────────────────────────────────────────────────────────
function InfoTooltip({ text }: { text: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative inline-flex">
      <button
        type="button"
        onMouseEnter={() => setShow(true)}
        onMouseLeave={() => setShow(false)}
        onFocus={() => setShow(true)}
        onBlur={() => setShow(false)}
        className="p-0.5 rounded text-muted-foreground hover:text-foreground transition-colors"
      >
        <Info className="w-3.5 h-3.5" />
      </button>
      <AnimatePresence>
        {show && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            transition={{ duration: 0.12 }}
            className="absolute left-1/2 -translate-x-1/2 bottom-full mb-2 w-64 px-3 py-2 bg-popover border border-border rounded-lg shadow-lg z-50 pointer-events-none"
          >
            <p className="text-foreground" style={{ fontSize: '0.75rem', lineHeight: '1.4' }}>{text}</p>
            <div className="absolute left-1/2 -translate-x-1/2 top-full w-0 h-0"
              style={{ borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderTop: '5px solid var(--border)' }} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ─── IngredientVendorSelect ───────────────────────────────────────────────────
interface VendorOption {
  /** `ingredient_vendor_sources.id` — stable key when the same vendor appears under multiple contracts. */
  sourceId: string;
  id: string;
  name: string;
  price: number;
  isPrimary: boolean;
  contractId: string | null;
  contractRef: string | null;
}
interface IngredientVendorSelectProps {
  ingredientId: string;
  vendorOptions: VendorOption[];
  value: string;
  onChange: (vendorId: string, vendorName: string, price: number) => void;
  hasError?: boolean;
}

function IngredientVendorSelect({ vendorOptions, value, onChange, hasError }: IngredientVendorSelectProps) {
  const [open, setOpen] = useState(false);
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({});
  const btnRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Close on outside click
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (
        btnRef.current && !btnRef.current.contains(e.target as Node) &&
        dropdownRef.current && !dropdownRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  // Scroll listener to close dropdown when scrolling
  useEffect(() => {
    if (!open) return;
    const handler = () => setOpen(false);
    window.addEventListener('scroll', handler, true);
    return () => window.removeEventListener('scroll', handler, true);
  }, [open]);

  const handleOpen = () => {
    if (!btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom;
    const dropdownH = Math.min(vendorOptions.length * 56 + 8, 220);
    const openUpward = spaceBelow < dropdownH + 8;

    setDropdownStyle({
      position: 'fixed',
      left: rect.left,
      width: Math.max(rect.width, 224),
      zIndex: 9999,
      ...(openUpward
        ? { bottom: window.innerHeight - rect.top + 4 }
        : { top: rect.bottom + 4 }),
    });
    setOpen(true);
  };

  const selected = vendorOptions.find(v => v.id === value);

  const dropdown = open ? createPortal(
    <div
      ref={dropdownRef}
      style={dropdownStyle}
      className="bg-popover border border-border rounded-lg shadow-xl"
    >
      {vendorOptions.length === 0 ? (
        <div className="px-3 py-3 flex items-start gap-2">
          <AlertCircle className="w-3.5 h-3.5 text-warning mt-0.5 shrink-0" />
          <p className="text-muted-foreground" style={{ fontSize: '0.75rem' }}>No vendors available for this ingredient</p>
        </div>
      ) : (
        <div className="py-1">
          {vendorOptions.map(v => (
            <div
              key={v.sourceId}
              role="button"
              tabIndex={0}
              onClick={() => { onChange(v.id, v.name, v.price); setOpen(false); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onChange(v.id, v.name, v.price);
                  setOpen(false);
                }
              }}
              className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-muted transition-colors cursor-pointer"
            >
              <Building2 className="w-3 h-3 text-teal-500 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-foreground truncate" style={{ fontSize: '0.75rem', fontWeight: 500 }}>{v.name}</span>
                  {v.contractId ? (
                    <Link
                      to={`/contracts/${v.contractId}`}
                      className="inline-flex items-center gap-0.5 text-primary hover:underline shrink-0"
                      style={{ fontSize: '0.6875rem', fontWeight: 500 }}
                      title={v.contractRef ?? 'Open contract'}
                      onClick={(e) => e.stopPropagation()}
                      onMouseDown={(e) => e.stopPropagation()}
                    >
                      <FileText className="w-3 h-3" />
                      Contract
                    </Link>
                  ) : v.contractRef ? (
                    <span className="text-muted-foreground truncate max-w-[min(200px,45vw)]" style={{ fontSize: '0.6875rem' }} title={v.contractRef}>
                      · {v.contractRef}
                    </span>
                  ) : null}
                  {v.isPrimary && (
                    <span className="px-1 py-0.5 bg-primary/10 text-primary rounded" style={{ fontSize: '0.625rem', fontWeight: 600 }}>Primary</span>
                  )}
                </div>
                <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>${v.price.toFixed(2)}/unit</span>
              </div>
              {value === v.id && <Check className="w-3 h-3 text-primary shrink-0" />}
            </div>
          ))}
        </div>
      )}
    </div>,
    document.body
  ) : null;

  const borderRing = hasError
    ? 'border-destructive ring-1 ring-destructive/20'
    : open
      ? 'border-primary ring-1 ring-primary/20'
      : 'border-border';

  return (
    <div className="relative min-w-[140px]">
      <div
        className={`flex w-full items-stretch rounded-lg border bg-card text-left transition-colors ${borderRing}`}
        style={{ fontSize: '0.75rem' }}
      >
        <button
          ref={btnRef}
          type="button"
          onClick={open ? () => setOpen(false) : handleOpen}
          className="flex min-w-0 flex-1 items-center justify-between gap-1 px-2 py-1.5 text-left focus:outline-none"
        >
          <span className={selected ? 'text-foreground truncate' : 'text-muted-foreground'}>
            {selected ? selected.name : 'Select vendor…'}
          </span>
          <ChevronDown className={`w-3 h-3 shrink-0 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {selected?.contractId ? (
          <Link
            to={`/contracts/${selected.contractId}`}
            className="inline-flex shrink-0 items-center gap-0.5 border-l border-border px-2 py-1.5 text-primary hover:bg-muted/80"
            style={{ fontSize: '0.6875rem', fontWeight: 500 }}
            title={selected.contractRef ?? 'Open contract'}
          >
            <FileText className="h-3 w-3" />
            <span className="hidden min-[380px]:inline">Contract</span>
          </Link>
        ) : null}
      </div>
      {dropdown}
    </div>
  );
}

type IngredientRow = {
  /** Stable id for this table row (BOM line id in edit mode, or a generated id for new lines). */
  lineId: string;
  id: string;
  name: string;
  quantity: string;
  unit: string;
  /** Catalog ``current_price`` / display price (same basis as list API). */
  price: number;
  /** Ingredient master ``unit`` — price is $ per this unit (server BOM math uses the same). */
  priceUnit: string;
  /** Present when this line was loaded from the API (edit mode). */
  bomLineId?: string;
};

function newIngredientLineId(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `line-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function normalizeUnitKey(unit: string): string {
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

function convertQuantityToPriceUnit(quantity: number, fromUnitRaw: string, toUnitRaw: string): number | null {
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

/** Qty in ingredient catalog ``priceUnit``; null if BOM unit cannot be converted. */
function quantityInMasterUnit(row: IngredientRow): number | null {
  const quantity = parseFloat(row.quantity) || 0;
  const converted = convertQuantityToPriceUnit(quantity, row.unit, row.priceUnit);
  if (converted != null) return converted;
  if (normalizeUnitKey(row.unit) === normalizeUnitKey(row.priceUnit)) return quantity;
  return null;
}

/** Line total = qty converted to master ``priceUnit`` × catalog ``price`` (matches server BOM). */
function getIngredientLineCost(row: IngredientRow): number {
  const q = quantityInMasterUnit(row);
  if (q == null) return 0;
  return q * row.price;
}

/**
 * Contract-linked: allow adding another row for this ingredient iff at least one vendor
 * for it is not yet assigned on some row (duplicate key = ingredient_id + vendor_id).
 * If there are no vendor sources yet, allow additional rows.
 */
function hasContractVendorSource(vs: { contractId?: string | null }): boolean {
  return vs.contractId != null && String(vs.contractId).length > 0;
}

function canAddIngredientWithAnotherVendor(
  ingredientId: string,
  selectedIngredients: IngredientRow[],
  ingredientVendors: Record<string, { vendorId: string; name: string; price: number }>,
  allVendorSources: Array<{ ingredientId: string; vendorId?: string; vendorName?: string; contractId?: string | null }>,
  notContractMapped: boolean,
): boolean {
  if (notContractMapped) return true;
  const vendorIdsForIngredient = new Set(
    allVendorSources
      .filter((vs) => vs.ingredientId === ingredientId)
      .filter((vs) => hasContractVendorSource(vs))
      .map((vs) => vs.vendorId || vs.vendorName)
      .filter((x): x is string => Boolean(x)),
  );
  if (vendorIdsForIngredient.size === 0) return true;

  const usedVendorIds = new Set(
    selectedIngredients
      .filter((si) => si.id === ingredientId)
      .map((si) => ingredientVendors[si.lineId]?.vendorId)
      .filter((x): x is string => Boolean(x)),
  );
  for (const vid of vendorIdsForIngredient) {
    if (!usedVendorIds.has(vid)) return true;
  }
  return false;
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export function ProductFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = id && id !== 'new';
  const nameRef = useRef<HTMLInputElement>(null);
  const initialBomRef = useRef<Map<string, { quantity: number; unit: string; vendor_id: string | null }>>(new Map());
  const [saving, setSaving] = useState(false);

  // Form fields
  const [form, setForm] = useState({ name: '', sku: '', category: '', targetCost: '', description: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  // Contract mapping toggle
  const [notContractMapped, setNotContractMapped] = useState(false);

  // Vendor / ingredient state
  const [selectedIngredients, setSelectedIngredients] = useState<IngredientRow[]>([]);
  const [ingredientVendors, setIngredientVendors] = useState<
    Record<string, { vendorId: string; name: string; price: number }>
  >({});
  const [ingredientSearch, setIngredientSearch] = useState('');
  const [ingredientDropdownOpen, setIngredientDropdownOpen] = useState(false);

  // Highlight pulse when vendor association changes
  const [vendorHighlight, setVendorHighlight] = useState(false);
  const prevVendorCountRef = useRef(0);

  // Data
  const [allVendors, setAllVendors] = useState<any[]>([]);
  const [allIngredients, setAllIngredients] = useState<any[]>([]);
  const [allVendorSources, setAllVendorSources] = useState<any[]>([]);

  useEffect(() => {
    fetchVendors().then(setAllVendors);
    fetchIngredients().then((items) =>
      setAllIngredients(
        (items as Record<string, unknown>[]).map((row) => {
          const ui = mapApiIngredientListItemToUi(row);
          return { id: ui.id, name: ui.name, category: ui.category, unit: ui.unit, currentPrice: ui.currentPrice };
        })
      )
    );
    fetchAllVendorSources().then(setAllVendorSources);
    if (!isEdit) setTimeout(() => nameRef.current?.focus(), 100);
  }, []);

  useEffect(() => {
    if (!isEdit || !id || id === 'new') return;
    (async () => {
      try {
        const [p, bom, rawIngredients, vsRows] = await Promise.all([
          fetchProductById(id),
          fetchProductBom(id),
          fetchIngredients(),
          fetchAllVendorSources(),
        ]);
        setAllVendorSources(vsRows);
        if (!p) {
          toast.error('Product not found');
          return;
        }
        const mapped = (rawIngredients as Record<string, unknown>[]).map((row) => {
          const ui = mapApiIngredientListItemToUi(row);
          return { id: ui.id, name: ui.name, category: ui.category, unit: ui.unit, currentPrice: ui.currentPrice };
        });
        setAllIngredients(mapped);
        setForm({
          name: p.name,
          sku: p.sku,
          category: p.category,
          targetCost: p.target_cost != null ? String(p.target_cost) : '',
          description: '',
        });
        setNotContractMapped(p.mapping_type === 'INDEPENDENT');
        const m = new Map<string, { quantity: number; unit: string; vendor_id: string | null }>();
        setSelectedIngredients(
          bom.map((b) => {
            const master = mapped.find((x) => x.id === b.ingredient_id);
            const priceUnit = master?.unit ?? b.unit;
            const q0 = Number(b.quantity);
            m.set(b.id, {
              quantity: q0,
              unit: b.unit,
              vendor_id: b.vendor_id ?? null,
            });
            return {
              lineId: b.id,
              id: b.ingredient_id,
              name: b.ingredient_name ?? '',
              quantity: String(b.quantity),
              unit: b.unit,
              price: master?.currentPrice ?? 0,
              priceUnit,
              bomLineId: b.id,
            };
          })
        );
        initialBomRef.current = m;
        const iv: Record<string, { vendorId: string; name: string; price: number }> = {};
        for (const b of bom) {
          if (b.vendor_id && b.vendor_name) {
            const src = vsRows.find(
              (s: { ingredientId: string; vendorId?: string }) =>
                s.ingredientId === b.ingredient_id && s.vendorId === b.vendor_id,
            );
            iv[b.id] = {
              vendorId: b.vendor_id,
              name: b.vendor_name,
              price: src != null ? Number(src.price) : 0,
            };
          }
        }
        setIngredientVendors(iv);
      } catch {
        toast.error('Failed to load product');
      }
    })();
  }, [isEdit, id]);

  // ── Derived: selectedVendors = distinct vendors from ingredient assignments ──
  const selectedVendors = useMemo(() => {
    const byId = new Map<string, { id: string; name: string }>();
    for (const v of Object.values(ingredientVendors)) {
      if (v.vendorId) {
        byId.set(v.vendorId, { id: v.vendorId, name: v.name });
      }
    }
    return [...byId.values()];
  }, [ingredientVendors]);

  // Trigger highlight pulse when a new vendor is auto-added
  useEffect(() => {
    if (selectedVendors.length > prevVendorCountRef.current) {
      setVendorHighlight(true);
      const t = setTimeout(() => setVendorHighlight(false), 1200);
      prevVendorCountRef.current = selectedVendors.length;
      return () => clearTimeout(t);
    }
    prevVendorCountRef.current = selectedVendors.length;
  }, [selectedVendors.length]);

  // When switching to "not contract mapped", clear ingredient vendor assignments
  useEffect(() => {
    if (notContractMapped) setIngredientVendors({});
  }, [notContractMapped]);

  // Vendor options for one row: same ingredient can appear on multiple rows with different vendors;
  // exclude vendors already chosen on other rows for that ingredient.
  const getVendorOptionsForRow = (ingredientId: string, lineId: string): VendorOption[] => {
    let pool = allVendorSources.filter((vs) => vs.ingredientId === ingredientId);
    if (!notContractMapped) {
      pool = pool.filter((vs) => hasContractVendorSource(vs));
    }
    const base: VendorOption[] = pool
      .map(vs => ({
        sourceId: vs.id,
        id: vs.vendorId || vs.vendorName,
        name: vs.vendorName,
        price: vs.price,
        isPrimary: vs.isPrimary,
        contractId: vs.contractId ?? null,
        contractRef: vs.contractRef ?? null,
      }));
    const usedElsewhere = new Set(
      selectedIngredients
        .filter(si => si.id === ingredientId && si.lineId !== lineId)
        .map(si => ingredientVendors[si.lineId]?.vendorId)
        .filter((x): x is string => Boolean(x))
    );
    const currentVendorId = ingredientVendors[lineId]?.vendorId;
    return base.filter(v => !usedElsewhere.has(v.id) || v.id === currentVendorId);
  };

  // If two rows share the same ingredient and vendor (e.g. after changing another row), keep the first row's pick.
  useEffect(() => {
    if (notContractMapped) return;
    setIngredientVendors(prev => {
      const next = { ...prev };
      let dirty = false;
      const seenIngredientVendor = new Set<string>();
      for (const row of selectedIngredients) {
        const vid = prev[row.lineId]?.vendorId;
        if (!vid) continue;
        const key = `${row.id}:${vid}`;
        if (seenIngredientVendor.has(key)) {
          delete next[row.lineId];
          dirty = true;
        } else {
          seenIngredientVendor.add(key);
        }
      }
      return dirty ? next : prev;
    });
  }, [selectedIngredients, ingredientVendors, notContractMapped]);

  const validateField = (key: string, value: string) => {
    if (key === 'name' && !value.trim()) return 'Product name is required';
    if (key === 'sku' && !value.trim()) return 'SKU is required';
    return '';
  };

  const handleChange = (key: string, value: string) => {
    setForm(prev => ({ ...prev, [key]: value }));
    if (touched[key]) {
      const err = validateField(key, value);
      setErrors(prev => err ? { ...prev, [key]: err } : (() => { const n = { ...prev }; delete n[key]; return n; })());
    }
  };

  const handleBlur = (key: string) => {
    setTouched(prev => ({ ...prev, [key]: true }));
    const err = validateField(key, (form as any)[key]);
    setErrors(prev => err ? { ...prev, [key]: err } : (() => { const n = { ...prev }; delete n[key]; return n; })());
  };

  const estimatedCost = selectedIngredients.reduce((sum, ing) => sum + getIngredientLineCost(ing), 0);

  const handleSave = async () => {
    const allErrors: Record<string, string> = {};

    // Required field validation
    ['name', 'sku'].forEach(k => {
      setTouched(prev => ({ ...prev, [k]: true }));
      const err = validateField(k, (form as any)[k]);
      if (err) allErrors[k] = err;
    });

    // Contract-linked validation
    if (!notContractMapped) {
      if (selectedVendors.length === 0) {
        allErrors['vendors'] = 'At least one vendor must be mapped for contract-linked products.';
      }
      const missingVendors = selectedIngredients.filter(ing => !ingredientVendors[ing.lineId]?.vendorId);
      if (missingVendors.length > 0) {
        allErrors['ingredientVendors'] = `Assign a vendor to: ${missingVendors.map(i => i.name).join(', ')}`;
      }
    }

    setErrors(allErrors);
    if (Object.keys(allErrors).length > 0) {
      toast.error('Please fix the highlighted errors before saving.');
      return;
    }

    if (!isEdit && selectedIngredients.length === 0) {
      toast.error('Add at least one ingredient before creating a product.');
      return;
    }

    for (const ing of selectedIngredients) {
      if (quantityInMasterUnit(ing) == null) {
        toast.error(
          `Unit "${ing.unit}" cannot be converted to this ingredient's catalog unit "${ing.priceUnit}" for ${ing.name}. Choose a compatible unit (same measure as the ingredient row).`,
        );
        return;
      }
    }

    setSaving(true);
    try {
      if (isEdit) {
        const productId = id!;
        const snapshot = initialBomRef.current;
        const currentBomIds = new Set(
          selectedIngredients.map((si) => si.bomLineId).filter((x): x is string => Boolean(x))
        );
        for (const bomId of snapshot.keys()) {
          if (!currentBomIds.has(bomId)) {
            await deleteBomItem(productId, bomId);
          }
        }
        for (const ing of selectedIngredients) {
          const vendorId = notContractMapped ? null : ingredientVendors[ing.lineId]?.vendorId ?? null;
          if (!ing.bomLineId) {
            await addBomItem(productId, {
              ingredient_id: ing.id,
              quantity: parseFloat(ing.quantity) || 0,
              unit: ing.unit,
              ...(notContractMapped ? {} : { vendor_id: vendorId! }),
            });
          } else {
            const prev = snapshot.get(ing.bomLineId);
            if (!prev) continue;
            const q = parseFloat(ing.quantity) || 0;
            const vId = notContractMapped ? null : vendorId;
            const changed =
              Math.abs(prev.quantity - q) > 1e-6 ||
              prev.unit !== ing.unit ||
              (prev.vendor_id || '') !== (vId || '');
            if (changed) {
              await updateBomItem(productId, ing.bomLineId, {
                quantity: q,
                unit: ing.unit,
                vendor_id: vId,
              });
            }
          }
        }

        const nextSnap = new Map<string, { quantity: number; unit: string; vendor_id: string | null }>();
        for (const ing of selectedIngredients) {
          if (!ing.bomLineId) continue;
          nextSnap.set(ing.bomLineId, {
            quantity: parseFloat(ing.quantity) || 0,
            unit: ing.unit,
            vendor_id: notContractMapped ? null : ingredientVendors[ing.lineId]?.vendorId ?? null,
          });
        }
        initialBomRef.current = nextSnap;

        await updateProduct(productId, {
          name: form.name,
          category: form.category || undefined,
          mapping_type: notContractMapped ? 'INDEPENDENT' : 'VENDOR_MAPPED',
          target_cost: form.targetCost.trim() ? parseFloat(form.targetCost) : null,
          unit_cost: roundEstimatedUnitCost(estimatedCost),
        });

        toast.success('Product updated successfully');
      } else {
        const ingredients = selectedIngredients.map((ing) => ({
          ingredient_id: ing.id,
          quantity: parseFloat(ing.quantity) || 0,
          unit: ing.unit,
          ...(notContractMapped
            ? {}
            : { vendor_id: ingredientVendors[ing.lineId]!.vendorId }),
        }));
        const primaryVendorId =
          !notContractMapped && selectedVendors[0]?.id ? selectedVendors[0].id : undefined;
        const body: ProductCreatePayload = {
          sku: form.sku.trim(),
          name: form.name.trim(),
          category: form.category.trim() || 'General',
          mapping_type: notContractMapped ? 'INDEPENDENT' : 'VENDOR_MAPPED',
          target_cost: form.targetCost.trim() ? parseFloat(form.targetCost) : null,
          // Server stores this under the current month-year key (e.g. Apr-2026); no manual unit cost on create.
          unit_cost: roundEstimatedUnitCost(estimatedCost),
          ...(primaryVendorId ? { primary_vendor_id: primaryVendorId } : {}),
          ingredients,
        };
        await createProduct(body);
        toast.success('Product created successfully');
      }
      navigate('/products');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Request failed';
      toast.error(msg || 'An error occurred while saving.');
    } finally {
      setSaving(false);
    }
  };

  /** Master ingredients that have at least one vendor source tied to a contract (`contract_id`). */
  const ingredientIdsWithContractSource = useMemo(() => {
    const ids = new Set<string>();
    for (const vs of allVendorSources) {
      if (hasContractVendorSource(vs)) ids.add(vs.ingredientId);
    }
    return ids;
  }, [allVendorSources]);

  /** Name search; contract-linked products only list ingredients with a contract-associated vendor source. */
  const ingredientSearchMatches = useMemo(() => {
    const q = ingredientSearch.toLowerCase().trim();
    let pool = allIngredients;
    if (!notContractMapped) {
      pool = allIngredients.filter((ing) => ingredientIdsWithContractSource.has(ing.id));
    }
    if (!q) return pool;
    return pool.filter((ing) => ing.name.toLowerCase().includes(q));
  }, [allIngredients, ingredientSearch, notContractMapped, ingredientIdsWithContractSource]);

  const vendorsDone = notContractMapped ? true : selectedVendors.length > 0;
  const sections = [
    { label: 'Details', done: !!(form.name && form.sku) },
    { label: notContractMapped ? 'Contract' : 'Vendors', done: vendorsDone },
    { label: 'Ingredients', done: selectedIngredients.length > 0 },
  ];
  const detailFieldTotal = 5;
  const completedFields = [form.name, form.sku, form.category, form.targetCost, form.description].filter(
    (v) => v.trim() !== '',
  ).length;

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Products', path: '/products' }, { label: isEdit ? 'Edit Product' : 'Add Product' }]} />
      <PageHeader
        title={isEdit ? 'Edit Product' : 'Add New Product'}
        subtitle={isEdit ? 'Update product details' : 'Create a new product with vendor and ingredient associations'}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={() => navigate('/products')}>
              <ArrowLeft className="w-4 h-4" /> Back
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? (
                <motion.div animate={{ rotate: 360 }} transition={{ duration: 1, repeat: Infinity, ease: 'linear' }} className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full" />
              ) : <Save className="w-4 h-4" />}
              {isEdit ? 'Save Changes' : 'Create Product'}
            </Button>
          </div>
        }
      />

      <div className="flex max-w-5xl flex-col gap-6 lg:h-[calc(100dvh-13rem)] lg:min-h-0 lg:flex-row lg:items-stretch">
        {/* ── Sidebar (fixed width; does not scroll with form) ─────────────── */}
        <aside className="w-full shrink-0 space-y-4 lg:w-64 lg:max-w-[16rem]">
          <Card className="p-4">
              <p className="text-muted-foreground mb-2" style={{ fontSize: '0.6875rem', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Completion</p>
              <div className="flex items-center gap-3">
                <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
                  <motion.div className="h-full bg-primary rounded-full" initial={{ width: 0 }} animate={{ width: `${(completedFields / detailFieldTotal) * 100}%` }} transition={{ duration: 0.3 }} />
                </div>
                <span className="text-muted-foreground" style={{ fontSize: '0.75rem' }}>{completedFields}/{detailFieldTotal}</span>
              </div>
          </Card>

          <Card className="p-4">
              <p className="text-muted-foreground mb-3" style={{ fontSize: '0.6875rem', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Sections</p>
              <div className="space-y-1">
                {sections.map(s => (
                  <div key={s.label} className="flex items-center gap-2 py-1.5">
                    <div className={`w-4 h-4 rounded-full flex items-center justify-center ${s.done ? 'bg-emerald-100 dark:bg-emerald-900/30' : 'bg-muted'}`}>
                      {s.done && <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />}
                    </div>
                    <span className={s.done ? 'text-foreground' : 'text-muted-foreground'} style={{ fontSize: '0.8125rem' }}>{s.label}</span>
                  </div>
                ))}
              </div>
            </Card>

            {/* Contract status indicator */}
            <Card className="p-4">
              <p className="text-muted-foreground mb-2" style={{ fontSize: '0.6875rem', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Contract Status</p>
              <motion.div
                key={notContractMapped ? 'unmapped' : 'linked'}
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.2 }}
                className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border ${
                  notContractMapped
                    ? 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800'
                    : 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800'
                }`}
              >
                {notContractMapped
                  ? <FileX className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                  : <FileCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                }
                <span
                  className={notContractMapped ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300'}
                  style={{ fontSize: '0.75rem', fontWeight: 500 }}
                >
                  {notContractMapped ? 'Contract Unmapped' : 'Contract Linked'}
                </span>
              </motion.div>
            </Card>

            {selectedIngredients.length > 0 && (
              <Card className="p-4">
                <p className="text-muted-foreground mb-2" style={{ fontSize: '0.6875rem', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Cost Estimate</p>
                <p className="text-foreground" style={{ fontSize: '1.125rem', fontWeight: 600 }}>${formatBomItemCost(estimatedCost)}</p>
                <p className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Based on {selectedIngredients.length} ingredient{selectedIngredients.length !== 1 ? 's' : ''}</p>
              </Card>
            )}
        </aside>

        {/* ── Form (only this column scrolls on large screens) ────────────── */}
        <div className="flex min-h-0 flex-1 flex-col space-y-5 lg:overflow-y-auto lg:overscroll-contain lg:pr-1 [scrollbar-gutter:stable]">

          {/* Product Details */}
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}>
            <Card className="p-5">
              <div className="flex items-center gap-2 mb-4">
                <div className="p-1.5 rounded-lg bg-primary/10"><Package className="w-4 h-4 text-primary" /></div>
                <h3 className="text-foreground" style={{ fontSize: '0.875rem', fontWeight: 600 }}>Product Details</h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>Product Name <span className="text-destructive">*</span></label>
                  <input ref={nameRef} type="text" value={form.name} disabled={!!isEdit} onChange={e => handleChange('name', e.target.value)} onBlur={() => handleBlur('name')}
                    placeholder="e.g. Vanilla Extract Premium" className={`${inputClass(!!errors.name)} disabled:opacity-60 disabled:cursor-not-allowed`} style={{ fontSize: '0.8125rem' }} />
                  {errors.name && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-destructive mt-1" style={{ fontSize: '0.6875rem' }}>{errors.name}</motion.p>}
                </div>
                <div>
                  <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>SKU <span className="text-destructive">*</span></label>
                  <input type="text" value={form.sku} disabled={!!isEdit} onChange={e => handleChange('sku', e.target.value)} onBlur={() => handleBlur('sku')}
                    placeholder="e.g. VEP-2024-001" className={`${inputClass(!!errors.sku)} disabled:opacity-60 disabled:cursor-not-allowed`} style={{ fontSize: '0.8125rem' }} />
                  {errors.sku && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-destructive mt-1" style={{ fontSize: '0.6875rem' }}>{errors.sku}</motion.p>}
                </div>
                <div>
                  <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>Category</label>
                  <CategoryCombobox value={form.category} onChange={value => handleChange('category', value)} options={CATEGORIES} />
                </div>
                <div>
                  <label className="flex items-center gap-1.5 text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}><DollarSign className="w-3.5 h-3.5 text-muted-foreground" /> Target Cost</label>
                  <input type="number" value={form.targetCost} onChange={e => handleChange('targetCost', e.target.value)}
                    placeholder="0.00" className={inputClass()} style={{ fontSize: '0.8125rem' }} />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>Description</label>
                  <textarea value={form.description} onChange={e => handleChange('description', e.target.value)}
                    placeholder="Brief product description..." rows={2}
                    className="w-full px-3 py-2 bg-card border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors resize-none"
                    style={{ fontSize: '0.8125rem' }} />
                </div>
              </div>
            </Card>
          </motion.div>

          {/* ── Contract Association Checkbox ─────────────────────────────── */}
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 }}>
            <Card className="p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <div className={`p-1.5 rounded-lg ${notContractMapped ? 'bg-amber-500/10' : 'bg-emerald-500/10'}`}>
                    {notContractMapped
                      ? <FileX className="w-4 h-4 text-amber-500" />
                      : <FileCheck className="w-4 h-4 text-emerald-500" />
                    }
                  </div>
                  <div>
                    <h3 className="text-foreground" style={{ fontSize: '0.875rem', fontWeight: 600 }}>Contract Association</h3>
                    <p className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>Define whether this product is linked to a contract</p>
                  </div>
                </div>
                {/* Status tag */}
                <motion.span
                  key={notContractMapped ? 'unmapped-tag' : 'linked-tag'}
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.15 }}
                  className={`px-2.5 py-1 rounded-full border text-xs font-medium ${
                    notContractMapped
                      ? 'bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                      : 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                  }`}
                  style={{ fontSize: '0.6875rem' }}
                >
                  {notContractMapped ? 'Contract Unmapped Product' : 'Contract Linked Product'}
                </motion.span>
              </div>

              {/* Checkbox row */}
              <label className={`flex items-start gap-3 p-4 rounded-xl border-2 cursor-pointer transition-all duration-200 ${
                notContractMapped
                  ? 'border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-900/10'
                  : 'border-border hover:border-border/80 hover:bg-muted/30'
              }`}>
                {/* Custom checkbox */}
                <div className="relative mt-0.5 shrink-0">
                  <input
                    type="checkbox"
                    checked={notContractMapped}
                    onChange={e => setNotContractMapped(e.target.checked)}
                    className="sr-only"
                  />
                  <div
                    className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-all duration-200 ${
                      notContractMapped
                        ? 'bg-amber-500 border-amber-500'
                        : 'bg-card border-border'
                    }`}
                  >
                    <AnimatePresence>
                      {notContractMapped && (
                        <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={{ duration: 0.1 }}>
                          <Check className="w-3 h-3 text-white" />
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>

                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-foreground" style={{ fontSize: '0.875rem', fontWeight: 500 }}>
                      Product is NOT associated with any contract
                    </span>
                    <InfoTooltip text="Products not associated with contracts allow flexible ingredient sourcing without vendor restrictions." />
                  </div>
                  <p className="text-muted-foreground mt-0.5" style={{ fontSize: '0.75rem', lineHeight: '1.4' }}>
                    If enabled, the product can be created without vendor mapping. Ingredients can be added independently.
                  </p>
                </div>
              </label>

              {/* Informational banner */}
              <AnimatePresence>
                {notContractMapped && (
                  <motion.div
                    initial={{ opacity: 0, height: 0, marginTop: 0 }}
                    animate={{ opacity: 1, height: 'auto', marginTop: 12 }}
                    exit={{ opacity: 0, height: 0, marginTop: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden"
                  >
                    <div className="flex items-start gap-2.5 px-3.5 py-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg">
                      <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                      <div>
                        <p className="text-amber-800 dark:text-amber-200" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>Vendor mapping disabled</p>
                        <p className="text-amber-700 dark:text-amber-300 mt-0.5" style={{ fontSize: '0.75rem' }}>
                          The vendor association section is hidden. Ingredients will be added without vendor restrictions.
                        </p>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </Card>
          </motion.div>

          {/* ── Vendor Association — auto-populated from ingredient vendor picks ── */}
          <AnimatePresence>
            {!notContractMapped && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.25, ease: 'easeInOut' }}
                className="overflow-hidden"
              >
                <motion.div
                  animate={vendorHighlight ? { boxShadow: '0 0 0 2px var(--color-primary)' } : { boxShadow: '0 0 0 0px transparent' }}
                  transition={{ duration: 0.3 }}
                  className="rounded-xl"
                >
                  <Card className="p-5">
                    {/* Header */}
                    <div className="flex items-center justify-between mb-1">
                      <div className="flex items-center gap-2">
                        <motion.div
                          className="p-1.5 rounded-lg bg-teal-500/10"
                          animate={vendorHighlight ? { scale: [1, 1.2, 1] } : {}}
                          transition={{ duration: 0.4 }}
                        >
                          <Building2 className="w-4 h-4 text-teal-500" />
                        </motion.div>
                        <div>
                          <div className="flex items-center gap-1.5">
                            <h3 className="text-foreground" style={{ fontSize: '0.875rem', fontWeight: 600 }}>
                              Auto-added vendors based on ingredient selection
                            </h3>
                            <span className="px-1.5 py-0.5 bg-primary/10 text-primary rounded" style={{ fontSize: '0.625rem', fontWeight: 600, letterSpacing: '0.03em' }}>AUTO</span>
                          </div>
                          <p className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>
                            Vendors are automatically added when selected for ingredients.
                          </p>
                        </div>
                      </div>
                      {/* Count badge */}
                      <AnimatePresence mode="wait">
                        <motion.span
                          key={selectedVendors.length}
                          initial={{ opacity: 0, scale: 0.8 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, scale: 0.8 }}
                          transition={{ duration: 0.2 }}
                          className={`px-2 py-0.5 rounded-full border ${
                            selectedVendors.length > 0
                              ? 'bg-teal-50 dark:bg-teal-900/20 border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300'
                              : 'bg-muted border-border text-muted-foreground'
                          }`}
                          style={{ fontSize: '0.6875rem', fontWeight: 500 }}
                        >
                          {selectedVendors.length > 0
                            ? `${selectedVendors.length} vendor${selectedVendors.length !== 1 ? 's' : ''} selected`
                            : 'No vendors yet'}
                        </motion.span>
                      </AnimatePresence>
                    </div>

                    {/* Validation error */}
                    {errors.vendors && (
                      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                        className="flex items-center gap-2 mt-3 px-3 py-2 bg-destructive/10 border border-destructive/20 rounded-lg">
                        <AlertCircle className="w-3.5 h-3.5 text-destructive shrink-0" />
                        <p className="text-destructive" style={{ fontSize: '0.75rem' }}>{errors.vendors}</p>
                      </motion.div>
                    )}

                    {/* Auto-chips area */}
                    <div className={`mt-3 min-h-[44px] rounded-lg border-2 border-dashed px-3 py-2.5 transition-colors ${
                      selectedVendors.length > 0
                        ? 'border-teal-200 dark:border-teal-800 bg-teal-50/40 dark:bg-teal-900/10'
                        : 'border-border bg-muted/30'
                    }`}>
                      {selectedVendors.length === 0 ? (
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <Zap className="w-3.5 h-3.5 shrink-0" />
                          <span style={{ fontSize: '0.8125rem' }}>
                            Select a vendor in an ingredient row below to auto-populate this section
                          </span>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <AnimatePresence>
                            {selectedVendors.map(v => (
                              <motion.div
                                key={v.id}
                                layout
                                initial={{ opacity: 0, scale: 0.75, y: -4 }}
                                animate={{ opacity: 1, scale: 1, y: 0 }}
                                exit={{ opacity: 0, scale: 0.75, y: -4 }}
                                transition={{ type: 'spring', stiffness: 400, damping: 25 }}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-teal-50 dark:bg-teal-900/20 text-teal-700 dark:text-teal-400 rounded-lg border border-teal-200 dark:border-teal-800"
                                style={{ fontSize: '0.8125rem' }}
                                title="Auto-added from ingredient selection"
                              >
                                <Building2 className="w-3 h-3 shrink-0" />
                                <span>{v.name}</span>
                                <Zap className="w-2.5 h-2.5 shrink-0 opacity-50" />
                              </motion.div>
                            ))}
                          </AnimatePresence>
                        </div>
                      )}
                    </div>

                    {/* Helper note */}
                    <p className="mt-2 text-muted-foreground flex items-center gap-1" style={{ fontSize: '0.6875rem' }}>
                      <Zap className="w-3 h-3 shrink-0" />
                      This list updates automatically — assign vendors to each ingredient row below
                    </p>
                  </Card>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ── Ingredients ──────────────────────────────────────────────── */}
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }}>
            <Card className="p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-emerald-500/10"><Leaf className="w-4 h-4 text-emerald-500" /></div>
                  <div>
                    <h3 className="text-foreground" style={{ fontSize: '0.875rem', fontWeight: 600 }}>Ingredients</h3>
                    <p className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>
                      {notContractMapped
                        ? 'Add ingredients freely — no vendor restrictions apply'
                        : 'Only ingredients with a contract-linked vendor source are listed — each row needs a vendor'}
                    </p>
                  </div>
                </div>
                {selectedIngredients.length > 0 && (
                  <span className="px-2 py-0.5 bg-muted rounded-full text-muted-foreground" style={{ fontSize: '0.6875rem' }}>
                    {selectedIngredients.length} ingredient{selectedIngredients.length !== 1 ? 's' : ''}
                  </span>
                )}
              </div>

              {errors.ingredientVendors && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                  className="flex items-start gap-2 mb-3 px-3 py-2.5 bg-destructive/10 border border-destructive/20 rounded-lg">
                  <AlertCircle className="w-3.5 h-3.5 text-destructive shrink-0 mt-0.5" />
                  <p className="text-destructive" style={{ fontSize: '0.75rem' }}>{errors.ingredientVendors}</p>
                </motion.div>
              )}

              {/* Ingredient Table */}
              <AnimatePresence>
                {selectedIngredients.length > 0 && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mb-4 overflow-hidden bg-card rounded-lg border border-border">
                    <table className="w-full">
                      <thead>
                        <tr className="bg-muted/30 border-b border-border">
                          <th className="text-left px-3 py-2 text-muted-foreground" style={{ fontSize: '0.6875rem', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Ingredient</th>
                          <th className="text-left px-3 py-2 text-muted-foreground w-24" style={{ fontSize: '0.6875rem', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Qty</th>
                          <th className="text-left px-3 py-2 text-muted-foreground w-28" style={{ fontSize: '0.6875rem', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Unit</th>
                          {/* Vendor column only for contract-linked */}
                          {!notContractMapped && (
                            <th className="text-left px-3 py-2 text-muted-foreground w-44" style={{ fontSize: '0.6875rem', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                              Vendor <span className="text-destructive">*</span>
                            </th>
                          )}
                          <th className="text-right px-3 py-2 text-muted-foreground w-20" style={{ fontSize: '0.6875rem', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Cost</th>
                          <th className="px-3 py-2 w-10"></th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedIngredients.map(ing => {
                          const lineCost = getIngredientLineCost(ing);
                          const vendorOptions = getVendorOptionsForRow(ing.id, ing.lineId);
                          const assignedVendorId = ingredientVendors[ing.lineId]?.vendorId || '';
                          const hasVendorError = !notContractMapped && !!errors.ingredientVendors && !assignedVendorId;

                          return (
                            <motion.tr key={ing.lineId} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, height: 0 }} className="border-t border-border hover:bg-muted/30 transition-colors">
                              <td className="px-3 py-2">
                                <div className="flex items-center gap-2">
                                  <Leaf className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                  <span className="text-foreground truncate" style={{ fontSize: '0.8125rem' }}>{ing.name}</span>
                                </div>
                              </td>
                              <td className="px-3 py-2">
                                <input type="number" value={ing.quantity}
                                  onChange={e => setSelectedIngredients(prev => prev.map(si => si.lineId === ing.lineId ? { ...si, quantity: e.target.value } : si))}
                                  className="w-full px-2 py-1 bg-card border border-border rounded text-foreground focus:outline-none focus:ring-1 focus:ring-primary/20 focus:border-primary"
                                  style={{ fontSize: '0.8125rem' }} placeholder="0" />
                              </td>
                              <td className="px-3 py-2">
                                {(() => {
                                  const weightUnits = ['mg', 'g', 'kg', 'oz', 'lb'];
                                  const volumeUnits = ['ml', 'L', 'fl oz', 'tsp', 'tbsp', 'cup', 'gal'];
                                  const countUnits = ['unit', 'pcs', 'pkg'];
                                  const nu = normalizeUnitKey(ing.unit);
                                  const isWeight = weightUnits.some((u) => normalizeUnitKey(u) === nu);
                                  const isVolume = volumeUnits.some((u) => normalizeUnitKey(u) === nu);
                                  const baseOptions = isWeight ? weightUnits : isVolume ? volumeUnits : [...weightUnits, ...volumeUnits, ...countUnits];
                                  const options = baseOptions.includes(ing.unit) ? baseOptions : [ing.unit, ...baseOptions];
                                  return (
                                    <select
                                      value={ing.unit}
                                      onChange={e => setSelectedIngredients(prev =>
                                        prev.map(si => si.lineId === ing.lineId ? { ...si, unit: e.target.value } : si)
                                      )}
                                      className="w-full px-1.5 py-1 bg-card border border-border rounded text-foreground focus:outline-none focus:ring-1 focus:ring-primary/20 focus:border-primary cursor-pointer"
                                      style={{ fontSize: '0.8125rem' }}
                                    >
                                      {options.map(u => <option key={u} value={u}>{u}</option>)}
                                    </select>
                                  );
                                })()}
                              </td>

                              {/* Vendor dropdown — contract-linked only */}
                              {!notContractMapped && (
                                <td className="px-3 py-2">
                                  <IngredientVendorSelect
                                    ingredientId={ing.id}
                                    vendorOptions={vendorOptions}
                                    value={assignedVendorId}
                                    onChange={(vendorId, vendorName, price) => {
                                      const duplicatePair = selectedIngredients.some(
                                        (r) =>
                                          r.id === ing.id &&
                                          r.lineId !== ing.lineId &&
                                          ingredientVendors[r.lineId]?.vendorId === vendorId,
                                      );
                                      if (duplicatePair) {
                                        toast.error('This ingredient already uses that vendor on another row. Pick a different vendor.');
                                        return;
                                      }
                                      setIngredientVendors((prev) => ({
                                        ...prev,
                                        [ing.lineId]: { vendorId, name: vendorName, price },
                                      }));
                                    }}
                                    hasError={hasVendorError}
                                  />
                                </td>
                              )}

                              <td className="px-3 py-2 text-right text-foreground" style={{ fontSize: '0.8125rem' }}>
                                {lineCost > 0 ? `$${formatBomItemCost(lineCost)}` : '—'}
                              </td>
                              <td className="px-3 py-2">
                                <button onClick={() => {
                                  setSelectedIngredients(prev => prev.filter(si => si.lineId !== ing.lineId));
                                  setIngredientVendors(prev => { const n = { ...prev }; delete n[ing.lineId]; return n; });
                                }}
                                  className="p-1 hover:bg-red-50 dark:hover:bg-red-900/20 rounded text-muted-foreground hover:text-destructive transition-colors">
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </motion.tr>
                          );
                        })}
                      </tbody>
                      {estimatedCost > 0 && (
                        <tfoot>
                          <tr className="border-t border-border bg-muted/30">
                            <td colSpan={notContractMapped ? 3 : 4} className="px-3 py-2 text-right text-muted-foreground" style={{ fontSize: '0.75rem', fontWeight: 500 }}>Estimated Total</td>
                            <td className="px-3 py-2 text-right text-foreground" style={{ fontSize: '0.8125rem', fontWeight: 600 }}>${formatBomItemCost(estimatedCost)}</td>
                            <td></td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Ingredient Search */}
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input type="text" value={ingredientSearch}
                  onChange={e => { setIngredientSearch(e.target.value); setIngredientDropdownOpen(true); }}
                  onFocus={() => setIngredientDropdownOpen(true)}
                  placeholder={notContractMapped ? 'Search ingredients by name…' : 'Search contract-linked ingredients…'}
                  className="w-full pl-10 pr-3 py-2 bg-card border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                  style={{ fontSize: '0.8125rem' }} />
                {ingredientDropdownOpen && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setIngredientDropdownOpen(false)} />
                    <div className="absolute top-full mt-1 left-0 right-0 bg-popover border border-border rounded-lg shadow-xl z-20 max-h-48 overflow-y-auto">
                      {ingredientSearchMatches.length === 0 ? (
                        <div className="px-3 py-2.5 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                          {!notContractMapped && ingredientIdsWithContractSource.size === 0
                            ? 'No ingredients have a contract-linked vendor source yet. Link materials from a contract or add a vendor source with a contract on the ingredient.'
                            : 'No matching ingredients.'}
                        </div>
                      ) : (
                      ingredientSearchMatches.slice(0, 6).map((ing) => {
                        const vendorComboAvailable = canAddIngredientWithAnotherVendor(
                          ing.id,
                          selectedIngredients,
                          ingredientVendors,
                          allVendorSources,
                          notContractMapped,
                        );
                        const addDisabled = !notContractMapped && !vendorComboAvailable;
                        return (
                        <button
                          key={ing.id}
                          type="button"
                          disabled={addDisabled}
                          title={
                            addDisabled
                              ? 'All vendors for this ingredient are already assigned on other rows'
                              : undefined
                          }
                          className={`flex items-center gap-3 w-full px-3 py-2 text-left transition-colors ${
                            addDisabled
                              ? 'opacity-50 cursor-not-allowed'
                              : 'hover:bg-secondary'
                          }`}
                          onClick={() => {
                            if (addDisabled) return;
                            setSelectedIngredients((prev) => [
                              ...prev,
                              {
                                lineId: newIngredientLineId(),
                                id: ing.id,
                                name: ing.name,
                                quantity: '',
                                unit: ing.unit,
                                price: ing.currentPrice,
                                priceUnit: ing.unit,
                              },
                            ]);
                            setIngredientSearch('');
                            setIngredientDropdownOpen(false);
                          }}
                        >
                          <Leaf className="w-4 h-4 text-emerald-500" />
                          <div className="flex-1 min-w-0">
                            <div className="text-foreground truncate" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{ing.name}</div>
                            <div className="text-muted-foreground truncate" style={{ fontSize: '0.6875rem' }}>
                              {ing.category} · ${ing.currentPrice.toFixed(2)}/{ing.unit}
                              {!notContractMapped && (() => {
                                const srcs = allVendorSources.filter(
                                  (vs: { ingredientId: string; contractId?: string | null }) =>
                                    vs.ingredientId === ing.id && hasContractVendorSource(vs),
                                );
                                return srcs.length > 0
                                  ? <span className="ml-1 text-teal-600 dark:text-teal-400">· {srcs.length} contract vendor{srcs.length > 1 ? 's' : ''}</span>
                                  : <span className="ml-1 text-amber-600 dark:text-amber-400">· no contract vendors</span>;
                              })()}
                            </div>
                          </div>
                          <Plus className="w-4 h-4 text-muted-foreground shrink-0" />
                        </button>
                        );
                      })
                    )}
                    </div>
                  </>
                )}
              </div>
            </Card>
          </motion.div>

          {/* Bottom Actions */}
          <div className="flex items-center justify-between pt-2 pb-6">
            <Button variant="ghost" onClick={() => navigate('/products')}>Cancel</Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? (
                <motion.div animate={{ rotate: 360 }} transition={{ duration: 1, repeat: Infinity, ease: 'linear' }} className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full" />
              ) : <Save className="w-4 h-4" />}
              {isEdit ? 'Save Changes' : 'Create Product'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}