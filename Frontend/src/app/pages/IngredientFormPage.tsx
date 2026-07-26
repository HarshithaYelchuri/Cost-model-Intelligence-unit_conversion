import { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Save, ArrowLeft, Leaf, DollarSign, Beaker, Tag, Hash, CheckCircle2, Building2, ChevronDown, PlusCircle, Check, Info } from 'lucide-react';
import { Breadcrumbs, PageHeader, Card, Button } from '../components/ui-shared';
import {
  fetchVendors,
  fetchIngredientsForList,
  fetchIngredientById,
  createIngredientApi,
  updateIngredientApi,
} from '../api/apiClient';
import { motion, AnimatePresence } from 'motion/react';
import { toast } from 'sonner';

// Add Ingredient Form - No modal popups, subtle inline hints only
const INITIAL_CATEGORIES = ['Natural Extracts', 'Fats & Oils', 'Sweeteners', 'Proteins', 'Starches', 'Fruit Products', 'Acids', 'Vitamins', 'Essential Oils'];
const UNITS = ['kg', 'g', 'L', 'mL', 'oz', 'lb'];

const inputClass = (hasError: boolean = false) =>
  `w-full px-3 py-2 bg-card border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors ${hasError ? 'border-destructive' : 'border-border'}`;

const selectClass = 'w-full px-3 py-2 bg-card border border-border rounded-lg text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors';

// CategoryCombobox component for dynamic category selection
interface CategoryComboboxProps {
  value: string;
  onChange: (value: string) => void;
  categories: string[];
  onAddCategory: (category: string) => void;
}

function CategoryCombobox({ value, onChange, categories, onAddCategory }: CategoryComboboxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchValue, setSearchValue] = useState(value);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSearchValue(value);
  }, [value]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        // If user typed something, set it as the value
        if (searchValue.trim() && searchValue !== value) {
          onChange(searchValue.trim());
          if (!categories.some(cat => cat.toLowerCase() === searchValue.trim().toLowerCase())) {
            onAddCategory(searchValue.trim());
          }
        }
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [searchValue, value, onChange, categories, onAddCategory]);

  const filteredCategories = categories.filter(cat => 
    cat.toLowerCase().includes(searchValue.toLowerCase())
  );

  // Check if the search value is a new category (not in existing categories)
  const isNewCategory = searchValue.trim() && 
    !categories.some(cat => cat.toLowerCase() === searchValue.trim().toLowerCase());

  const handleSelect = (category: string) => {
    onChange(category);
    setSearchValue(category);
    setIsOpen(false);
  };

  const handleAddNew = () => {
    if (searchValue.trim()) {
      const newCategory = searchValue.trim();
      onAddCategory(newCategory);
      onChange(newCategory);
      setSearchValue(newCategory);
      setIsOpen(false);
      toast.success(`Category "${newCategory}" added successfully`);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearchValue(e.target.value);
    setIsOpen(true);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && searchValue.trim()) {
      e.preventDefault();
      const newCategory = searchValue.trim();
      onChange(newCategory);
      if (!categories.some(cat => cat.toLowerCase() === newCategory.toLowerCase())) {
        onAddCategory(newCategory);
        toast.success(`Category "${newCategory}" added successfully`);
      }
      setIsOpen(false);
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  return (
    <div ref={wrapperRef} className="relative">
      <div className="relative">
        <input
          type="text"
          value={searchValue}
          onChange={handleInputChange}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder="Select or type a category..."
          className={inputClass(false)}
          style={{ fontSize: '0.8125rem', paddingRight: '2.5rem' }}
        />
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground transition-colors"
        >
          <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>

      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.15 }}
            className="absolute z-50 w-full mt-1 bg-card border border-border rounded-lg shadow-lg max-h-60 overflow-y-auto"
          >
            <div className="py-1">
              {filteredCategories.map((category) => (
                <button
                  key={category}
                  type="button"
                  onClick={() => handleSelect(category)}
                  className="w-full px-3 py-2 text-left hover:bg-muted transition-colors flex items-center justify-between group"
                >
                  <span className="text-foreground" style={{ fontSize: '0.8125rem' }}>{category}</span>
                  {value === category && <Check className="w-4 h-4 text-primary" />}
                </button>
              ))}
              
              {/* Add new category option */}
              {isNewCategory && (
                <>
                  {filteredCategories.length > 0 && (
                    <div className="border-t border-border my-1" />
                  )}
                  <button
                    type="button"
                    onClick={handleAddNew}
                    className="w-full px-3 py-2 text-left hover:bg-muted transition-colors flex items-center gap-2 group"
                  >
                    <PlusCircle className="w-4 h-4 text-primary" />
                    <span className="text-foreground" style={{ fontSize: '0.8125rem' }}>
                      Add "<span className="text-primary" style={{ fontWeight: 500 }}>{searchValue.trim()}</span>"
                    </span>
                  </button>
                </>
              )}
              
              {/* No results message */}
              {filteredCategories.length === 0 && !isNewCategory && (
                <div className="px-3 py-6 text-center text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                  No categories found
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function IngredientFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = id && id !== 'new';
  const nameRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({ name: '', code: '', category: '', unit: 'kg', currentPrice: '', vendor: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [existingIngredients, setExistingIngredients] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);
  const [categories, setCategories] = useState<string[]>(INITIAL_CATEGORIES);
  const [existingIngredientHint, setExistingIngredientHint] = useState<{ show: boolean; ingredient: any } | null>(null);

  useEffect(() => {
    fetchIngredientsForList().then(setExistingIngredients).catch(() => setExistingIngredients([]));
    fetchVendors().then(setVendors).catch(() => setVendors([]));
    if (!isEdit) setTimeout(() => nameRef.current?.focus(), 100);
  }, [isEdit]);

  useEffect(() => {
    if (!isEdit || !id) return;
    let cancelled = false;
    (async () => {
      const row = await fetchIngredientById(id);
      if (cancelled || !row) return;
      const r = row as Record<string, unknown>;
      const cat = String(r.category ?? '');
      if (cat) {
        setCategories((prev) =>
          prev.some((c) => c.toLowerCase() === cat.toLowerCase()) ? prev : [...prev, cat]
        );
      }
      setForm({
        name: String(r.name ?? ''),
        code: String(r.code ?? ''),
        category: cat,
        unit: String(r.unit ?? 'kg'),
        currentPrice:
          r.current_price != null && r.current_price !== ''
            ? String(r.current_price)
            : '',
        vendor: String(r.primary_vendor_name ?? r.primary_vendor ?? ''),
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [isEdit, id]);

  const handleAddCategory = (newCategory: string) => {
    if (!categories.some(cat => cat.toLowerCase() === newCategory.toLowerCase())) {
      setCategories(prev => [...prev, newCategory]);
    }
  };

  const checkForExistingIngredient = (name: string, category: string) => {
    if (!name.trim() || !category.trim() || isEdit) {
      setExistingIngredientHint(null);
      return;
    }
    
    // Check if ingredient with same name + category exists
    const match = existingIngredients.find(ing =>
      ing.name.toLowerCase() === name.toLowerCase() &&
      ing.category.toLowerCase() === category.toLowerCase()
    );
    
    if (match) {
      setExistingIngredientHint({ show: true, ingredient: match });
    } else {
      setExistingIngredientHint(null);
    }
  };

  const validateField = (key: string, value: string) => {
    if (key === 'name' && !value.trim()) return 'Ingredient name is required';
    if (key === 'code' && !value.trim()) return 'Code is required';
    return '';
  };

  const handleChange = (key: string, value: string) => {
    setForm(prev => ({ ...prev, [key]: value }));
    if (touched[key]) {
      const err = validateField(key, value);
      setErrors(prev => err ? { ...prev, [key]: err } : (() => { const n = { ...prev }; delete n[key]; return n; })());
    }
    
    // Check for existing ingredient when name or category changes
    if (key === 'name' && value.trim() && form.category) {
      checkForExistingIngredient(value, form.category);
    } else if (key === 'category' && value.trim() && form.name) {
      checkForExistingIngredient(form.name, value);
    }
  };

  const handleBlur = (key: string) => {
    setTouched(prev => ({ ...prev, [key]: true }));
    const err = validateField(key, (form as any)[key]);
    setErrors(prev => err ? { ...prev, [key]: err } : (() => { const n = { ...prev }; delete n[key]; return n; })());
  };

  const handleSave = async () => {
    const allErrors: Record<string, string> = {};
    ['name', 'code'].forEach(k => {
      setTouched(prev => ({ ...prev, [k]: true }));
      const err = validateField(k, (form as any)[k]);
      if (err) allErrors[k] = err;
    });
    setErrors(allErrors);
    if (Object.keys(allErrors).length > 0) {
      toast.error('Please fix the highlighted errors before saving.');
      return;
    }

    setSaving(true);
    try {
      const priceNum = parseFloat(form.currentPrice);
      const current_price = Number.isFinite(priceNum) ? priceNum : undefined;
      const vendorRow = form.vendor ? vendors.find((v) => v.name === form.vendor) : undefined;

      if (isEdit) {
        await updateIngredientApi(id!, {
          name: form.name,
          category: form.category,
          unit: form.unit,
          ...(current_price !== undefined ? { current_price } : {}),
          ...(vendorRow ? { vendor_id: vendorRow.id } : {}),
        });
        toast.success('Ingredient updated successfully');
      } else {
        await createIngredientApi({
          code: form.code,
          name: form.name,
          category: form.category,
          unit: form.unit,
          ...(current_price !== undefined ? { current_price } : {}),
          ...(vendorRow ? { vendor_id: vendorRow.id } : {}),
        });
        toast.success(
          vendorRow
            ? `Ingredient "${form.name}" created with vendor "${vendorRow.name}"`
            : `Ingredient "${form.name}" created — open the Unmapped Ingredients tab to assign a supplier`
        );
      }
      navigate('/ingredients');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'An error occurred while saving.';
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = () => {
    navigate('/ingredients');
  };

  const completedFields = Object.entries(form).filter(([_, v]) => v.trim() !== '').length;
  const totalFields = Object.keys(form).length;

  const sections = [
    { label: 'Identity', done: !!(form.name && form.code) },
    { label: 'Classification', done: !!(form.category && form.unit) },
    { label: 'Pricing & Source', done: !!(form.currentPrice || form.vendor) },
  ];

  return (
    <div>
      <Breadcrumbs items={[{ label: 'Raw Materials', path: '/ingredients' }, { label: isEdit ? 'Edit Raw Material' : 'Add Raw Material' }]} />
      <PageHeader
        title={isEdit ? 'Edit Raw Material' : 'Add New Raw Material'}
        subtitle={isEdit ? 'Update raw material details' : 'Register a new raw material in the master list'}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={() => navigate('/ingredients')}>
              <ArrowLeft className="w-4 h-4" /> Back
            </Button>
            <Button onClick={() => handleSave()} disabled={saving}>
              {saving ? (
                <motion.div animate={{ rotate: 360 }} transition={{ duration: 1, repeat: Infinity, ease: 'linear' }} className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full" />
              ) : <Save className="w-4 h-4" />}
              {isEdit ? 'Save Changes' : 'Create Raw Material'}
            </Button>
          </div>
        }
      />

      <div className="flex max-w-5xl flex-col gap-6 lg:h-[calc(100dvh-13rem)] lg:min-h-0 lg:flex-row lg:items-stretch">
        {/* Sidebar — fixed width; does not scroll with form */}
        <aside className="w-full shrink-0 space-y-4 lg:w-64 lg:max-w-[16rem]">
          <Card className="p-4">
              <p className="text-muted-foreground mb-2" style={{ fontSize: '0.6875rem', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Completion</p>
              <div className="flex items-center gap-3">
                <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
                  <motion.div className="h-full bg-primary rounded-full" initial={{ width: 0 }} animate={{ width: `${(completedFields / totalFields) * 100}%` }} transition={{ duration: 0.3 }} />
                </div>
                <span className="text-muted-foreground" style={{ fontSize: '0.75rem' }}>{completedFields}/{totalFields}</span>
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

          {form.currentPrice && (
            <Card className="p-4">
              <p className="text-muted-foreground mb-1" style={{ fontSize: '0.6875rem', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Price</p>
              <p className="text-foreground" style={{ fontSize: '1.125rem', fontWeight: 600 }}>${parseFloat(form.currentPrice || '0').toFixed(2)}</p>
              <p className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>per {form.unit}</p>
            </Card>
          )}
        </aside>

        {/* Form — scrolls on large screens */}
        <div className="flex min-h-0 flex-1 flex-col space-y-5 lg:overflow-y-auto lg:overscroll-contain lg:pr-1 [scrollbar-gutter:stable]">
          {/* Identity */}
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}>
            <Card className="p-5">
              <div className="flex items-center gap-2 mb-4">
                <div className="p-1.5 rounded-lg bg-emerald-500/10"><Leaf className="w-4 h-4 text-emerald-500" /></div>
                <h3 className="text-foreground" style={{ fontSize: '0.875rem', fontWeight: 600 }}>Identity</h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="flex items-center gap-1.5 text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                    <Leaf className="w-3.5 h-3.5 text-muted-foreground" /> Ingredient Name <span className="text-destructive">*</span>
                  </label>
                  <input ref={nameRef} type="text" value={form.name} disabled={!!isEdit} onChange={e => handleChange('name', e.target.value)} onBlur={() => handleBlur('name')}
                    placeholder="e.g. Vanilla Beans (Grade A)" className={`${inputClass(!!errors.name)} disabled:opacity-60 disabled:cursor-not-allowed`} style={{ fontSize: '0.8125rem' }} />
                  {errors.name && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-destructive mt-1" style={{ fontSize: '0.6875rem' }}>{errors.name}</motion.p>}
                  
                  {/* Subtle inline hint for existing ingredient */}
                  <AnimatePresence>
                    {existingIngredientHint?.show && !errors.name && (
                      <motion.div
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.2 }}
                        className="flex items-start gap-1.5 mt-1.5 px-2 py-1.5 bg-blue-50 dark:bg-blue-900/10 border border-blue-200 dark:border-blue-800/30 rounded-md"
                      >
                        <Info className="w-3 h-3 text-blue-600 dark:text-blue-400 mt-0.5 flex-shrink-0" />
                        <p className="text-blue-700 dark:text-blue-300" style={{ fontSize: '0.6875rem', lineHeight: '1.4' }}>
                          This ingredient already exists in Master Ingredients with category "{existingIngredientHint.ingredient.category}". You can still proceed.
                        </p>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
                <div>
                  <label className="flex items-center gap-1.5 text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                    <Hash className="w-3.5 h-3.5 text-muted-foreground" /> Code <span className="text-destructive">*</span>
                  </label>
                  <input type="text" value={form.code} disabled={!!isEdit} onChange={e => handleChange('code', e.target.value)} onBlur={() => handleBlur('code')}
                    placeholder="e.g. VB-GA-001" className={`${inputClass(!!errors.code)} disabled:opacity-60 disabled:cursor-not-allowed`} style={{ fontSize: '0.8125rem' }} />
                  {errors.code && <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-destructive mt-1" style={{ fontSize: '0.6875rem' }}>{errors.code}</motion.p>}
                  <p className="text-muted-foreground mt-1" style={{ fontSize: '0.6875rem' }}>Unique identifier for this ingredient</p>
                </div>
              </div>
            </Card>
          </motion.div>

          {/* Classification */}
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
            <Card className="p-5">
              <div className="flex items-center gap-2 mb-4">
                <div className="p-1.5 rounded-lg bg-indigo-500/10"><Beaker className="w-4 h-4 text-indigo-500" /></div>
                <h3 className="text-foreground" style={{ fontSize: '0.875rem', fontWeight: 600 }}>Classification</h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="flex items-center gap-1.5 text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                    <Tag className="w-3.5 h-3.5 text-muted-foreground" /> Category
                  </label>
                  <CategoryCombobox
                    value={form.category}
                    onChange={value => handleChange('category', value)}
                    categories={categories}
                    onAddCategory={handleAddCategory}
                  />
                </div>
                <div>
                  <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>Unit of Measure</label>
                  <div className="flex gap-1.5 flex-wrap">
                    {UNITS.map(u => (
                      <button key={u} onClick={() => handleChange('unit', u)}
                        className={`px-3 py-1.5 rounded-lg border transition-all ${form.unit === u
                          ? 'bg-primary/10 border-primary text-primary'
                          : 'bg-card border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                        }`}
                        style={{ fontSize: '0.8125rem' }}>
                        {u}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </Card>
          </motion.div>

          {/* Pricing & Source */}
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 }}>
            <Card className="p-5">
              <div className="flex items-center gap-2 mb-4">
                <div className="p-1.5 rounded-lg bg-amber-500/10"><DollarSign className="w-4 h-4 text-amber-500" /></div>
                <h3 className="text-foreground" style={{ fontSize: '0.875rem', fontWeight: 600 }}>Pricing & Source</h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="flex items-center gap-1.5 text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                    <DollarSign className="w-3.5 h-3.5 text-muted-foreground" /> Current Price
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>$</span>
                    <input type="number" value={form.currentPrice} onChange={e => handleChange('currentPrice', e.target.value)}
                      placeholder="0.00" className="w-full pl-7 pr-3 py-2 bg-card border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors"
                      style={{ fontSize: '0.8125rem' }} />
                  </div>
                  <p className="text-muted-foreground mt-1" style={{ fontSize: '0.6875rem' }}>Price per {form.unit}</p>
                </div>
                <div>
                  <label className="flex items-center gap-1.5 text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                    <Building2 className="w-3.5 h-3.5 text-muted-foreground" /> Select Vendor
                  </label>
                  <select value={form.vendor} onChange={e => handleChange('vendor', e.target.value)} className={selectClass} style={{ fontSize: '0.8125rem' }}>
                    <option value="">No supplier selected</option>
                    {vendors.map(v => <option key={v.id} value={v.name}>{v.name}</option>)}
                  </select>
                </div>
              </div>
            </Card>
          </motion.div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-4">
            <Button variant="ghost" onClick={handleCancel}>Cancel</Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? 'Saving...' : (isEdit ? 'Update Raw Material' : 'Add Raw Material')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}