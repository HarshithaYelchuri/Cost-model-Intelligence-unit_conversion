import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { Upload, FileText, Check, ChevronRight, ChevronLeft, X, AlertCircle, Loader2, Pencil } from 'lucide-react';
import { Breadcrumbs, PageHeader, Card, Button, Select } from '../components/ui-shared';
import {
  uploadCostModelExcel,
  fetchVendors,
  fetchProducts,
  fetchContracts,
  fetchCostModelById,
  fetchContractExtractedIngredients,
  createCostModel,
  createIngredientLineItem,
  createManufacturingLineItem,
  createFreightLineItem,
  type VendorResponse,
  type ProductResponse,
  type ExtractedIngredientApiRow,
} from '../api/apiClient';
import {
  resolveIngredientSection,
  isPackagingSuppliesExtractedName,
} from '../utils/extractedIngredientSections';
import {
  CostModelIngredientsGrid,
  type CostModelIngredientsGridHandle,
} from '../components/cost-model/CostModelIngredientsGrid';
import { toast } from 'sonner';
import { motion } from 'motion/react';

/** Same category as backend `CONTRACT_EXTRACTED_INGREDIENT_LINE_CATEGORY` (materials / raw). */
const CONTRACT_MATERIALS_LINE_CATEGORY = 'Materials & ingredients';

const CONTRACT_MANUFACTURING_SECTION = 'Manufacturing & conversion costs';
/** Freight / logistics bucket in contract extract (same table as materials — `contract_extracted_ingredients`). */
const CONTRACT_PACKAGING_LOGISTICS_SECTION = 'Packaging & logistics';

function isMaterialsContractExtractedRow(row: ExtractedIngredientApiRow): boolean {
  if (row.status === 'Ignored') return false;
  const lc = row.line_category?.trim();
  const section = resolveIngredientSection(row);
  // Packaging supplies (bottles, film, etc.) belong with raw materials, not the Freight matrix.
  if (section === CONTRACT_PACKAGING_LOGISTICS_SECTION && isPackagingSuppliesExtractedName(row.extracted_name)) {
    return true;
  }
  return !lc || lc === CONTRACT_MATERIALS_LINE_CATEGORY;
}

function isManufacturingContractExtractedRow(row: ExtractedIngredientApiRow): boolean {
  if (row.status === 'Ignored') return false;
  return resolveIngredientSection(row) === CONTRACT_MANUFACTURING_SECTION;
}

function isFreightContractExtractedRow(row: ExtractedIngredientApiRow): boolean {
  if (row.status === 'Ignored') return false;
  if (resolveIngredientSection(row) !== CONTRACT_PACKAGING_LOGISTICS_SECTION) return false;
  return !isPackagingSuppliesExtractedName(row.extracted_name);
}

function mapManufacturingRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    item: String(row.item ?? ''),
    cost: Number(row.cost ?? 0),
  };
}

function mapFreightRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    freightLocation: String(row.freight_location ?? ''),
    freightPerCS: Number(row.freight_per_cs ?? 0),
  };
}

function mapDeliveredRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    location: String(row.location ?? ''),
    deliveredPricePerCS: Number(row.delivered_price_per_cs ?? 0),
  };
}

export function CostModelUploadPage() {
  const isValidPeriod = (val: string) => {
    return /^[A-Z][a-z]{2}-\d{4}$/.test(val);
  };
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [vendor, setVendor] = useState('');
  const [product, setProduct] = useState('');
  const [contract, setContract] = useState('');
  const [name, setName] = useState('');
  const [period, setPeriod] = useState('');
  const [region, setRegion] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadActionSuccess, setUploadActionSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const [vendors, setVendors] = useState<VendorResponse[]>([]);
  const [products, setProducts] = useState<ProductResponse[]>([]);
  const [contracts, setContracts] = useState<any[]>([]);
  const contractsRef = useRef<any[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [step2Mode, setStep2Mode] = useState<'file' | 'manual'>('file');
  const [manualCostModelId, setManualCostModelId] = useState<string | null>(null);
  const [manualLineCount, setManualLineCount] = useState(0);
  const [manualSetupLoading, setManualSetupLoading] = useState(false);
  const [manualSetupError, setManualSetupError] = useState<string | null>(null);
  const [manualGridKey, setManualGridKey] = useState(0);
  const [editDataTab, setEditDataTab] = useState<
    'ingredients' | 'manufacturing' | 'freight' | 'totalCost'
  >('ingredients');
  const [editModelSnapshot, setEditModelSnapshot] = useState<any>(null);
  const [isSavingManualEdits, setIsSavingManualEdits] = useState(false);
  const [manualWorkflowLoading, setManualWorkflowLoading] = useState(false);
  const manualCreateStartedRef = useRef(false);
  const prevStep2ModeRef = useRef<'file' | 'manual'>(step2Mode);
  const ingredientsGridRef = useRef<CostModelIngredientsGridHandle>(null);

  const steps = [
    { num: 1, label: 'Vendor, Contract & Model' },
    { num: 2, label: 'Upload or Edit Data' },
    { num: 3, label: 'Preview & Submit' },
  ];

  useEffect(() => {
    Promise.all([
      fetchVendors().then(setVendors),
      fetchProducts().then(setProducts),
      fetchContracts().then(setContracts),
    ])
      .catch((e) => toast.error(e instanceof Error ? e.message : 'Failed to load data'))
      .finally(() => setLoadingData(false));
  }, []);

  useEffect(() => {
    contractsRef.current = contracts;
  }, [contracts]);

  useEffect(() => {
    setUploadActionSuccess(false);
  }, [file]);

  useEffect(() => {
    setManualCostModelId(null);
    setManualLineCount(0);
    setManualSetupError(null);
    manualCreateStartedRef.current = false;
  }, [vendor, contract, name, product, period, region]);

  useEffect(() => {
    if (prevStep2ModeRef.current === 'manual' && step2Mode === 'file') {
      setManualCostModelId(null);
      setManualLineCount(0);
      manualCreateStartedRef.current = false;
      setManualSetupError(null);
    }
    prevStep2ModeRef.current = step2Mode;
  }, [step2Mode]);

  useEffect(() => {
    if (!manualCostModelId) {
      setEditModelSnapshot(null);
      return;
    }
    let cancelled = false;
    fetchCostModelById(manualCostModelId)
      .then((m) => {
        if (!cancelled) setEditModelSnapshot(m);
      })
      .catch(() => {
        if (!cancelled) setEditModelSnapshot(null);
      });
    return () => {
      cancelled = true;
    };
  }, [manualCostModelId, manualGridKey]);

  useEffect(() => {
    const items = editModelSnapshot?.ingredient_line_items;
    if (Array.isArray(items)) {
      setManualLineCount(items.length);
    }
  }, [editModelSnapshot]);

  useEffect(() => {
    if (!manualCostModelId) setEditDataTab('ingredients');
  }, [manualCostModelId]);

  useEffect(() => {
    if (step !== 2 || step2Mode !== 'manual' || !vendor || !contract || !name) return;
    if (manualCostModelId || manualCreateStartedRef.current) return;

    let cancelled = false;
    manualCreateStartedRef.current = true;
    setManualSetupLoading(true);
    setManualSetupError(null);

    (async () => {
      try {
        const contractId = contract;
        let extractedRows: ExtractedIngredientApiRow[] = [];
        try {
          extractedRows = await fetchContractExtractedIngredients(contractId);
        } catch {
          extractedRows = [];
        }

        const materialsRows = extractedRows.filter(isMaterialsContractExtractedRow);
        materialsRows.sort(
          (a, b) => new Date(a.extracted_at).getTime() - new Date(b.extracted_at).getTime()
        );

        const manufacturingRows = extractedRows.filter(isManufacturingContractExtractedRow);
        manufacturingRows.sort(
          (a, b) => new Date(a.extracted_at).getTime() - new Date(b.extracted_at).getTime()
        );

        const freightRows = extractedRows.filter(isFreightContractExtractedRow);
        freightRows.sort(
          (a, b) => new Date(a.extracted_at).getTime() - new Date(b.extracted_at).getTime()
        );

        const cm = await createCostModel({
          name,
          vendor_id: vendor,
          contract_id: contractId,
          ...(product ? { product_id: product } : {}),
          ...(period ? { period } : {}),
          ...(region ? { region } : {}),
          status: 'EXTRACTED',
        });
        const newId = String(cm.id);
        let seeded = 0;
        let seededMfg = 0;
        let seededFreight = 0;

        for (const ext of materialsRows) {
          if (cancelled) return;
          const unit =
            ext.extracted_unit != null && String(ext.extracted_unit).trim() !== ''
              ? String(ext.extracted_unit)
              : 'kg';
          const unitCost = ext.extracted_price != null ? Number(ext.extracted_price) : 0;
          await createIngredientLineItem(newId, {
            ingredient_name: String(ext.extracted_name || 'Ingredient').trim() || 'Ingredient',
            quantity: 0,
            unit_cost: unitCost,
            units_per_case: 0,
            total_cost: 0,
            unit,
            ...(ext.matched_ingredient_id != null
              ? { ingredient_id: String(ext.matched_ingredient_id) }
              : {}),
            contract_extracted_ingredient_id: String(ext.id),
          });
          seeded += 1;
        }

        for (const ext of manufacturingRows) {
          if (cancelled) return;
          const cost = ext.extracted_price != null ? Number(ext.extracted_price) : undefined;
          await createManufacturingLineItem(newId, {
            item: String(ext.extracted_name || 'Manufacturing').trim() || 'Manufacturing',
            ...(cost !== undefined ? { cost } : {}),
            contract_extracted_ingredient_id: String(ext.id),
            validation_status: 'PENDING',
            review_status: 'PENDING',
          });
          seededMfg += 1;
        }

        for (const ext of freightRows) {
          if (cancelled) return;
          const freightPerCs = ext.extracted_price != null ? Number(ext.extracted_price) : undefined;
          await createFreightLineItem(newId, {
            freight_location: String(ext.extracted_name || 'Location').trim() || 'Location',
            ...(freightPerCs !== undefined ? { freight_per_cs: freightPerCs } : {}),
          });
          seededFreight += 1;
        }

        if (!cancelled) {
          setManualCostModelId(newId);
          setManualGridKey((k) => k + 1);
          const titleNow = contractsRef.current.find((c) => String(c.id) === String(contractId))
            ?.title as string | undefined;
          const contractLabel = titleNow ?? 'this contract';
          const anySeeded = seeded > 0 || seededMfg > 0 || seededFreight > 0;
          if (anySeeded) {
            const parts: string[] = [];
            if (seeded > 0) {
              parts.push(`${seeded} material line${seeded === 1 ? '' : 's'}`);
            }
            if (seededMfg > 0) {
              parts.push(`${seededMfg} manufacturing line${seededMfg === 1 ? '' : 's'}`);
            }
            if (seededFreight > 0) {
              parts.push(`${seededFreight} freight line${seededFreight === 1 ? '' : 's'}`);
            }
            toast.success(`Loaded ${parts.join(', ')} from ${contractLabel} (contract extract)`);
          } else if (extractedRows.length === 0) {
            toast.success('No extracted ingredients for this contract yet — add lines below');
          } else if (materialsRows.length === 0 && manufacturingRows.length === 0 && freightRows.length === 0) {
            toast.success(
              'No matching contract lines for materials, manufacturing, or freight — add lines manually or review extraction'
            );
          } else {
            toast.success('You can add ingredient lines below');
          }
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Failed to start manual entry';
        if (!cancelled) {
          setManualSetupError(msg);
          toast.error(msg);
        }
        manualCreateStartedRef.current = false;
      } finally {
        if (!cancelled) setManualSetupLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      manualCreateStartedRef.current = false;
    };
  }, [step, step2Mode, vendor, contract, name, product, period, region, manualCostModelId]);

  const manufacturingPreview = Array.isArray(editModelSnapshot?.manufacturing_line_items)
    ? editModelSnapshot.manufacturing_line_items.map((r: Record<string, unknown>) =>
        mapManufacturingRow(r)
      )
    : [];
  const freightPreview = Array.isArray(editModelSnapshot?.freight_line_items)
    ? editModelSnapshot.freight_line_items.map((r: Record<string, unknown>) => mapFreightRow(r))
    : [];
  const deliveredPreview = Array.isArray(editModelSnapshot?.delivered_pricing_items)
    ? editModelSnapshot.delivered_pricing_items.map((r: Record<string, unknown>) =>
        mapDeliveredRow(r)
      )
    : [];

  const handleSaveManualIngredientEdits = async () => {
    if (!ingredientsGridRef.current || !manualCostModelId) return;
    setIsSavingManualEdits(true);
    try {
      await ingredientsGridRef.current.saveEdits();
      toast.success('Ingredient edits saved');
      const m = await fetchCostModelById(manualCostModelId);
      setEditModelSnapshot(m);
      setManualGridKey((k) => k + 1);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setIsSavingManualEdits(false);
    }
  };

  const goToPreviewStep = async () => {
    if (step2Mode === 'manual') {
      try {
        if (ingredientsGridRef.current) {
          await ingredientsGridRef.current.saveEdits();
        }
        setManualGridKey((k) => k + 1);
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Could not save ingredient lines');
        return;
      }
    }
    setStep(3);
  };

  const vendorOptions = vendors.map((v) => ({ value: v.id, label: v.name }));
  const productOptions = products.map((p) => ({ value: p.id, label: p.name }));
  const contractOptions = contracts.map((c) => ({ value: c.id, label: c.title }));

  const handleFileSelect = (f: File) => {
    const n = f.name.toLowerCase();
    if (!n.endsWith('.xlsx') && !n.endsWith('.xls') && !n.endsWith('.csv')) {
      toast.error('Please upload .xlsx, .xls, or .csv');
      return;
    }
    if (f.size > 10 * 1024 * 1024) {
      toast.error('File size must be less than 10MB');
      return;
    }
    setFile(f);
    setUploadActionSuccess(false);
    if (!name) {
      setName(f.name.replace(/\.(xlsx|xls)$/i, ''));
    }
  };

  const handleUpload = async () => {
    if (!file || !vendor || !name || !contract) {
      toast.error('Vendor, contract, name, and file are required');
      return;
    }

    setUploading(true);
    setUploadActionSuccess(false);
    setError(null);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('vendor_id', vendor);
      if (product) formData.append('product_id', product);
      formData.append('contract_id', contract);
      formData.append('name', name);
      if (period) formData.append('period', period);
      if (region) formData.append('region', region);

      const result = await uploadCostModelExcel(formData);

      toast.success(result.message || 'Cost model uploaded successfully');
      setUploading(false);
      setUploadActionSuccess(true);
      await new Promise((r) => setTimeout(r, 500));
      setUploadActionSuccess(false);
      navigate(`/cost-models/${result.cost_model_id}`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Upload failed';
      setError(message);
      toast.error(message);
      setUploading(false);
      setUploadActionSuccess(false);
    }
  };

  /** Persist table edits, then open the cost model (no automatic validation). */
  const handleManualSaveAndOpen = async () => {
    if (!manualCostModelId) {
      toast.error('No cost model to save');
      return;
    }
    if (manualLineCount < 1) {
      toast.error('Add at least one ingredient line');
      return;
    }
    setManualWorkflowLoading(true);
    setError(null);
    try {
      if (ingredientsGridRef.current) {
        await ingredientsGridRef.current.saveEdits();
      }
      const m = await fetchCostModelById(manualCostModelId);
      setEditModelSnapshot(m);
      setManualGridKey((k) => k + 1);
      toast.success('Cost model saved');
      navigate(`/cost-models/${manualCostModelId}`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Save failed';
      setError(message);
      toast.error(message);
    } finally {
      setManualWorkflowLoading(false);
    }
  };

  return (
    <div className="w-full min-w-0">
      <Breadcrumbs items={[{ label: 'Cost Models', path: '/cost-models' }, { label: 'Upload' }]} />
      <PageHeader
        title="Upload Cost Model"
        subtitle="Link a vendor and contract, add pricing data (file or manual), then review and submit — processing runs on the server."
      />

      {/* Two-column wizard — vertical stepper matches Contract upload reference (plain inactive numbers, blue active ring, airy spacing) */}
      <div className="mx-auto flex w-full max-w-6xl flex-col items-stretch gap-6 md:flex-row md:items-start md:gap-8 lg:gap-10">
        <div className="shrink-0 border-border pb-6 max-md:mx-auto max-md:w-full max-md:max-w-[17rem] md:w-64 md:border-r md:border-border/80 md:pb-0 md:pr-8">
          <nav className="py-0.5 md:pt-1" aria-label="Upload steps">
            <ol className="m-0 list-none p-0">
              {steps.map((s, i) => {
                const done = step > s.num;
                const active = step === s.num;
                const pending = step < s.num;
                return (
                  <li key={s.num} className="relative flex gap-4 pb-12 last:pb-0">
                    {i < steps.length - 1 && (
                      <span
                        className={`absolute bottom-0 left-[18px] top-[2.375rem] z-0 w-px -translate-x-1/2 ${
                          step > s.num ? 'bg-success' : 'bg-border'
                        }`}
                        aria-hidden
                      />
                    )}
                    <div className="relative z-10 flex w-9 shrink-0 justify-center pt-0.5">
                      {pending ? (
                        <span className="text-center text-sm font-normal tabular-nums text-muted-foreground">
                          {s.num}
                        </span>
                      ) : (
                        <motion.div
                          animate={{ scale: active ? 1.03 : 1 }}
                          transition={{ type: 'spring', stiffness: 400, damping: 28 }}
                          className={`flex h-9 w-9 items-center justify-center rounded-full text-sm font-semibold shadow-sm ring-1 ring-black/[0.04] dark:ring-white/[0.08] ${
                            done
                              ? 'bg-success text-white'
                              : 'bg-primary text-primary-foreground'
                          }`}
                        >
                          {done ? <Check className="h-4 w-4" strokeWidth={2.5} /> : s.num}
                        </motion.div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1 pt-0.5">
                      <div
                        className={`text-sm leading-snug ${
                          active || done
                            ? 'font-semibold text-foreground'
                            : 'font-normal text-muted-foreground'
                        }`}
                      >
                        {s.label}
                      </div>
                      {active && (
                        <motion.p
                          initial={{ opacity: 0, y: 4 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.2 }}
                          className="mt-2 text-xs leading-relaxed text-muted-foreground"
                        >
                          {s.num === 1 &&
                            'Choose vendor, linked contract, optional product, and cost model name.'}
                          {s.num === 2 &&
                            'Upload an Excel workbook or enter raw materials and costs manually.'}
                          {s.num === 3 &&
                            'Confirm details, then upload or save to open the cost model.'}
                        </motion.p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </nav>
        </div>

        <div className="min-w-0 flex-1 md:min-h-0 md:flex md:flex-col">
          <motion.div
            key={step}
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.2 }}
            className="md:min-h-0 md:flex-1 md:overflow-y-auto md:pr-1 md:max-h-[calc(100dvh-12rem)]"
          >
            <div
              className={`w-full ${step === 2 && step2Mode === 'manual' ? 'max-w-5xl' : 'max-w-3xl'} ${step === 2 && step2Mode === 'manual' ? '' : 'mx-auto'}`}
            >
        {step === 1 && (
          <>
          <Card className="p-6 shadow-sm">
            <h3 className="text-foreground mb-1" style={{ fontSize: '0.9375rem', fontWeight: 600 }}>
              Select vendor, contract & context
            </h3>
            <p className="text-muted-foreground mb-4" style={{ fontSize: '0.8125rem' }}>
              Required fields are marked. Period and region override defaults when needed.
            </p>
            <div className="space-y-4">
              <div>
                <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                  Vendor <span className="text-destructive">*</span>
                </label>
                <Select
                  options={vendorOptions}
                  value={vendor}
                  onChange={setVendor}
                  placeholder="Select vendor..."
                  disabled={loadingData}
                />
              </div>
              <div>
                <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                  Product <span className="text-muted-foreground">(optional)</span>
                </label>
                <Select
                  options={productOptions}
                  value={product}
                  onChange={setProduct}
                  placeholder="Select product..."
                  disabled={loadingData}
                />
              </div>
              <div>
                <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                  Contract <span className="text-destructive">*</span>
                </label>
                <Select
                  options={contractOptions}
                  value={contract}
                  onChange={setContract}
                  placeholder="Select contract..."
                  disabled={loadingData}
                />
              </div>
              <div>
                <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                  Cost Model Name <span className="text-destructive">*</span>
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g., Q1 2025 Pricing Model"
                  className="w-full bg-card border border-border rounded-lg px-3 py-2 text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                  style={{ fontSize: '0.8125rem' }}
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                    Period (optional override)
                  </label>
                  
                  <input
                    type="text"
                    value={period}
                    onChange={(e) => setPeriod(e.target.value)}
                    placeholder="e.g., Jan-2025"
                    className="w-full bg-card border border-border rounded-lg px-3 py-2 text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                    style={{ fontSize: '0.8125rem' }}
                  />
                </div>
                <div>
                  <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                    Region (Optional)
                  </label>
                  <input
                    type="text"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    placeholder="e.g., North America"
                    className="w-full bg-card border border-border rounded-lg px-3 py-2 text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                    style={{ fontSize: '0.8125rem' }}
                  />
                </div>
              </div>
            </div>
            <div className="mt-6 flex items-center justify-between border-t border-border pt-4">
              <Button variant="ghost" onClick={() => navigate('/cost-models')}>
                <ChevronLeft className="h-4 w-4" /> Back to Cost Models
              </Button>
              <Button onClick={() => setStep(2)} disabled={!vendor || !contract || !name || loadingData}>
                Next <ChevronRight className="w-3 h-3" />
              </Button>
            </div>
          </Card>
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2.5 text-sm text-muted-foreground">
            <span className="relative flex h-3 w-3 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/75" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-500" />
            </span>
            CostModel Agent is analyzing your cost model and mapping it to contract terms…
          </div>
          </>
        )}
        {step === 2 && (
          <>
          <Card className="p-6 shadow-sm">
            <h3 className="text-foreground mb-1" style={{ fontSize: '0.9375rem', fontWeight: 600 }}>
              Add cost model data
            </h3>
            <p className="text-muted-foreground mb-4" style={{ fontSize: '0.8125rem' }}>
              Upload a workbook (.xlsx, .xls, .csv) or enter raw materials and costs manually.
            </p>
            <div className="flex flex-wrap gap-2 mb-4">
              <button
                type="button"
                onClick={() => setStep2Mode('file')}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-lg border text-sm font-medium transition-colors ${
                  step2Mode === 'file'
                    ? 'border-primary bg-primary-light text-primary'
                    : 'border-border text-muted-foreground hover:text-foreground'
                }`}
              >
                <Upload className="w-4 h-4" /> Upload file
              </button>
              <button
                type="button"
                onClick={() => setStep2Mode('manual')}
                className={`flex items-center gap-2 px-4 py-2.5 rounded-lg border text-sm font-medium transition-colors ${
                  step2Mode === 'manual'
                    ? 'border-primary bg-primary-light text-primary'
                    : 'border-border text-muted-foreground hover:text-foreground'
                }`}
              >
                <Pencil className="w-4 h-4" /> Manual Entry
              </button>
            </div>

            {step2Mode === 'file' ? (
            <div
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (e.dataTransfer.files[0]) handleFileSelect(e.dataTransfer.files[0]);
              }}
              className={`relative rounded-xl border-2 border-dashed p-12 text-center transition-colors ${
                dragOver
                  ? 'border-primary bg-primary-light'
                  : file
                    ? 'border-success bg-emerald-50 dark:bg-emerald-900/10'
                    : 'border-border hover:border-muted-foreground'
              }`}
            >
              {file ? (
                <div className="flex items-center justify-center gap-3">
                  <FileText className="w-8 h-8 text-success" />
                  <div className="text-left">
                    <div className="text-foreground" style={{ fontWeight: 500 }}>
                      {file.name}
                    </div>
                    <div className="text-muted-foreground" style={{ fontSize: '0.75rem' }}>
                      {(file.size / 1024).toFixed(1)} KB
                    </div>
                  </div>
                  <button type="button" onClick={() => setFile(null)} className="p-1 hover:bg-card rounded">
                    <X className="w-4 h-4 text-muted-foreground" />
                  </button>
                </div>
              ) : (
                <>
                  <Upload className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
                  <p className="text-foreground" style={{ fontWeight: 500 }}>
                    Drag & drop Excel file
                  </p>
                  <p className="text-muted-foreground mt-1" style={{ fontSize: '0.75rem' }}>
                    .xlsx, .xls, or .csv up to 10MB
                  </p>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="absolute inset-0 opacity-0 cursor-pointer"
                    onChange={(e) => e.target.files?.[0] && handleFileSelect(e.target.files[0])}
                  />
                </>
              )}
            </div>
            ) : (
              <div className="border border-border rounded-xl bg-background min-h-[280px] overflow-hidden flex flex-col">
                {manualSetupError && (
                  <div className="m-4 mb-0 p-3 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-sm">
                    {manualSetupError}
                  </div>
                )}
                {!manualCostModelId && !manualSetupError && (
                  <div className="flex items-center gap-2 py-12 justify-center text-muted-foreground text-sm px-4">
                    <Loader2 className="w-5 h-5 animate-spin shrink-0" /> Preparing manual entry…
                  </div>
                )}
                {manualCostModelId && (
                  <>
                    <div className="px-6 pt-6 pb-4 border-b border-border shrink-0">
                      <h2 className="text-foreground" style={{ fontSize: '1.25rem', fontWeight: 600 }}>
                        Edit data for {period.trim() || name || 'Cost model'}
                      </h2>
                      <p className="text-muted-foreground mt-0.5" style={{ fontSize: '0.8125rem' }}>
                        Review and adjust line items for this cost model
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1 px-6 pt-4 border-b border-border shrink-0">
                      {(
                        [
                          { key: 'ingredients' as const, label: 'Raw Materials' },
                          { key: 'manufacturing' as const, label: 'Manufacturing' },
                          { key: 'freight' as const, label: 'Freight' },
                          { key: 'totalCost' as const, label: 'Total Cost' },
                        ] as const
                      ).map((t) => (
                        <button
                          key={t.key}
                          type="button"
                          onClick={() => setEditDataTab(t.key)}
                          className={`px-3 py-2 rounded-t-lg border transition-colors ${
                            editDataTab === t.key
                              ? 'border-b-transparent border-border bg-card text-foreground font-medium'
                              : 'border-transparent text-muted-foreground hover:text-foreground'
                          }`}
                          style={{ fontSize: '0.8125rem' }}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-6 py-4">
                      <div
                        className={
                          editDataTab === 'ingredients' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'
                        }
                        aria-hidden={editDataTab !== 'ingredients'}
                      >
                        <CostModelIngredientsGrid
                          ref={ingredientsGridRef}
                          costModelId={manualCostModelId}
                          reloadKey={manualGridKey}
                        />
                      </div>
                      {editDataTab === 'manufacturing' && (
                        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                        <div className="min-h-0 flex-1 overflow-auto">
                          <table className="w-full">
                            <thead>
                              <tr className="border-b border-t border-border bg-background">
                                {['ITEM', 'COST'].map((h) => (
                                  <th key={h} className="text-left px-3 py-2.5">
                                    <span
                                      className="text-muted-foreground"
                                      style={{ fontSize: '0.625rem', fontWeight: 600 }}
                                    >
                                      {h}
                                    </span>
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {manufacturingPreview.length === 0 ? (
                                <tr>
                                  <td
                                    colSpan={2}
                                    className="px-3 py-6 text-muted-foreground text-center"
                                    style={{ fontSize: '0.8125rem' }}
                                  >
                                    No manufacturing lines
                                  </td>
                                </tr>
                              ) : (
                                manufacturingPreview.map(
                                  (item: { id: string; item: string; cost: number }) => (
                                    <tr key={item.id} className="border-b border-border">
                                      <td className="px-3 py-2 text-foreground" style={{ fontSize: '0.8125rem' }}>
                                        {item.item}
                                      </td>
                                      <td
                                        className="px-3 py-2 text-muted-foreground tabular-nums"
                                        style={{ fontSize: '0.8125rem' }}
                                      >
                                        {item.cost.toFixed(2)}
                                      </td>
                                    </tr>
                                  )
                                )
                              )}
                            </tbody>
                          </table>
                        </div>
                        </div>
                      )}
                      {editDataTab === 'freight' && (
                        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
                        <div className="min-h-0 flex-1 overflow-auto">
                          <table className="w-full">
                            <thead>
                              <tr className="border-b border-t border-border bg-background">
                                {['LOCATION', 'FREIGHT PER CS'].map((h) => (
                                  <th key={h} className="text-left px-3 py-2.5">
                                    <span
                                      className="text-muted-foreground"
                                      style={{ fontSize: '0.625rem', fontWeight: 600 }}
                                    >
                                      {h}
                                    </span>
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {freightPreview.length === 0 ? (
                                <tr>
                                  <td
                                    colSpan={2}
                                    className="px-3 py-6 text-muted-foreground text-center"
                                    style={{ fontSize: '0.8125rem' }}
                                  >
                                    No freight lines
                                  </td>
                                </tr>
                              ) : (
                                freightPreview.map(
                                  (item: { id: string; freightLocation: string; freightPerCS: number }) => (
                                    <tr key={item.id} className="border-b border-border">
                                      <td className="px-3 py-2 text-foreground" style={{ fontSize: '0.8125rem' }}>
                                        {item.freightLocation}
                                      </td>
                                      <td
                                        className="px-3 py-2 text-muted-foreground tabular-nums"
                                        style={{ fontSize: '0.8125rem' }}
                                      >
                                        ${item.freightPerCS.toFixed(2)}
                                      </td>
                                    </tr>
                                  )
                                )
                              )}
                            </tbody>
                          </table>
                        </div>
                        </div>
                      )}
                      {editDataTab === 'totalCost' && (
                        <div className="space-y-3 max-w-md" style={{ fontSize: '0.8125rem' }}>
                          <div className="flex justify-between gap-4 border-b border-border pb-2">
                            <span className="text-muted-foreground">Ingredients cost</span>
                            <span className="text-foreground font-medium tabular-nums">
                              ${Number(editModelSnapshot?.ingredients_cost ?? 0).toFixed(2)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-4 border-b border-border pb-2">
                            <span className="text-muted-foreground">Total FOB price</span>
                            <span className="text-foreground font-medium tabular-nums">
                              ${Number(editModelSnapshot?.total_fob_price ?? 0).toFixed(2)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-4 border-b border-border pb-2">
                            <span className="text-muted-foreground">Total cost (model)</span>
                            <span className="text-foreground font-semibold tabular-nums">
                              ${Number(editModelSnapshot?.total_cost ?? 0).toFixed(2)}
                            </span>
                          </div>
                          {deliveredPreview.length > 0 && (
                            <div className="pt-2">
                              <p className="text-muted-foreground mb-2" style={{ fontSize: '0.75rem' }}>
                                Delivered pricing
                              </p>
                              <ul className="space-y-1">
                                {deliveredPreview.map(
                                  (d: { id: string; location: string; deliveredPricePerCS: number }) => (
                                    <li key={d.id} className="flex justify-between gap-2">
                                      <span>{d.location}</span>
                                      <span className="tabular-nums">${d.deliveredPricePerCS.toFixed(2)}</span>
                                    </li>
                                  )
                                )}
                              </ul>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-border bg-card shrink-0 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setStep2Mode('file')}
                        disabled={manualSetupLoading}
                        className="px-5 py-2.5 bg-card border border-border text-muted-foreground hover:bg-secondary rounded-lg transition-colors disabled:opacity-50"
                        style={{ fontSize: '0.8125rem', fontWeight: 500 }}
                      >
                        Back
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
            <div className="mt-6 flex items-center justify-between border-t border-border pt-4">
              <Button variant="ghost" onClick={() => setStep(1)}>
                <ChevronLeft className="h-4 w-4" /> Back
              </Button>
              <Button
                onClick={() => void goToPreviewStep()}
                disabled={
                  step2Mode === 'file'
                    ? !file
                    : !manualCostModelId || manualSetupLoading
                }
              >
                Next <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          </Card>
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2.5 text-sm text-muted-foreground">
            <span className="relative flex h-3 w-3 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/75" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-500" />
            </span>
            CostModel Agent is preparing your cost model for extraction and validation…
          </div>
          </>
        )}
        {step === 3 && (
          <>
          {step2Mode === 'manual' && manualCostModelId && (
            <div
              className="sr-only pointer-events-none fixed left-0 top-0 -z-10 h-px w-px overflow-hidden opacity-0"
              aria-hidden
            >
              <CostModelIngredientsGrid
                ref={ingredientsGridRef}
                costModelId={manualCostModelId}
                reloadKey={manualGridKey}
              />
            </div>
          )}
          <Card className="p-6 shadow-sm">
            <h3 className="text-foreground mb-1" style={{ fontSize: '0.9375rem', fontWeight: 600 }}>
              Preview & submit
            </h3>
            <p className="text-muted-foreground mb-4" style={{ fontSize: '0.8125rem' }}>
              Confirm the summary below, then upload or save to open the model.
            </p>
            {error && (
              <div className="mb-4 p-3 bg-destructive/10 border border-destructive/20 rounded-lg flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-destructive mt-0.5" />
                <div className="text-destructive" style={{ fontSize: '0.8125rem' }}>
                  {error}
                </div>
              </div>
            )}
            <div className="bg-background rounded-lg p-4 space-y-3">
              <div className="flex justify-between">
                <span className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                  Vendor
                </span>
                <span style={{ fontSize: '0.8125rem', fontWeight: 500 }}>
                  {vendors.find((v) => v.id === vendor)?.name || vendor}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                  Contract
                </span>
                <span style={{ fontSize: '0.8125rem', fontWeight: 500 }}>
                  {contracts.find((c) => c.id === contract)?.title || contract}
                </span>
              </div>
              {product && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                    Product
                  </span>
                  <span style={{ fontSize: '0.8125rem', fontWeight: 500 }}>
                    {products.find((p) => p.id === product)?.name || product}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                  Name
                </span>
                <span style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{name}</span>
              </div>
              {period && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                    Period
                  </span>
                  <span style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{period}</span>
                </div>
              )}
              {region && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                    Region
                  </span>
                  <span style={{ fontSize: '0.8125rem', fontWeight: 500 }}>{region}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                  Data source
                </span>
                <span style={{ fontSize: '0.8125rem', fontWeight: 500 }}>
                  {step2Mode === 'manual'
                    ? `Manual entry · ${manualLineCount} ingredient line${manualLineCount === 1 ? '' : 's'}`
                    : file?.name || '—'}
                </span>
              </div>
            </div>
            <div className="mt-6 flex items-center justify-between border-t border-border pt-4">
              <Button variant="ghost" onClick={() => setStep(2)} disabled={uploading || manualWorkflowLoading}>
                <ChevronLeft className="h-4 w-4" /> Back
              </Button>
              <div className="flex items-center gap-2">
                {(uploading || uploadActionSuccess) && step2Mode === 'file' && (
                  <span className="inline-flex h-5 w-5 items-center justify-center shrink-0" aria-hidden>
                    {uploading ? (
                      <Loader2 className="h-4 w-4 animate-spin text-primary" />
                    ) : (
                      <Check className="h-4 w-4 text-emerald-600" strokeWidth={2.5} />
                    )}
                  </span>
                )}
                {step2Mode === 'manual' ? (
                  <div className="flex items-center gap-2 flex-wrap justify-end">
                    <Button
                      variant="secondary"
                      onClick={() => void handleSaveManualIngredientEdits()}
                      disabled={
                        isSavingManualEdits ||
                        manualWorkflowLoading ||
                        !manualCostModelId ||
                        manualLineCount < 1
                      }
                    >
                      {isSavingManualEdits ? 'Saving…' : 'Save'}
                    </Button>
                    <Button
                      onClick={() => void handleManualSaveAndOpen()}
                      disabled={
                        manualWorkflowLoading ||
                        isSavingManualEdits ||
                        !manualCostModelId ||
                        manualLineCount < 1
                      }
                      className="inline-flex items-center gap-2"
                    >
                      {manualWorkflowLoading ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                          Saving…
                        </>
                      ) : (
                        'Save & open'
                      )}
                    </Button>
                  </div>
                ) : (
                  <Button onClick={handleUpload} disabled={uploading || uploadActionSuccess}>
                    {uploading ? 'Uploading...' : 'Upload & extract'}
                  </Button>
                )}
              </div>
            </div>
          </Card>
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-border/70 bg-muted/30 px-3 py-2.5 text-sm text-muted-foreground">
            <span className="relative flex h-3 w-3 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400/75" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-500" />
            </span>
            CostModel Agent is preparing your cost model for validation and system checks…
          </div>
          </>
        )}
            </div>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
