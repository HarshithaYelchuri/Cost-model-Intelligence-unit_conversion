import { useState, useEffect, useMemo, type ReactNode } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router';
import {
  FileText,
  Check,
  X,
  MessageSquare,
  ChevronDown,
  ChevronUp,
  Leaf,
} from 'lucide-react';
import {
  Breadcrumbs,
  PageHeader,
  Card,
  StatusBadge,
  Button,
  Select,
  DataTable,
  formatDate,
  formatCurrency,
} from '../components/ui-shared';
import {
  fetchContractById,
  fetchContractTerms,
  fetchContractPreview,
  patchContractTerm,
  approveAllTerms,
  fetchContractPdfObjectUrl,
  getContractDocumentUrl,
  fetchContractExtractedIngredients,
  createContractTerm,
  CONTRACT_TERM_CATEGORIES,
  mapPreviewTermToContractTerm,
  mapPreviewIngredientToApiRow,
  type ContractResponse,
  type ContractTermResponse,
  type ExtractedIngredientApiRow,
} from '../api/apiClient';
import { toast } from 'sonner';
import {
  resolveIngredientSection,
  ingredientSectionSortKey,
} from '../utils/extractedIngredientSections';

const FALLBACK_PDF =
  'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf';

/** Show a short excerpt in the list; full text behind "Show full wording". */
const TERM_VALUE_PREVIEW_CHARS = 260;

/**
 * Bold every numeric run in `text` (digits with optional internal decimals, e.g. 7, 12, 3.2.1).
 * All other characters stay regular weight.
 */
function renderTextWithBoldNumbers(text: string, keyPrefix: string): ReactNode {
  const re = /\d+(?:\.\d+)*/g;
  const chunks: ReactNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  let i = 0;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) {
      chunks.push(
        <span key={`${keyPrefix}t${i++}`} className="font-normal text-foreground/80">
          {text.slice(last, match.index)}
        </span>
      );
    }
    chunks.push(
      <span key={`${keyPrefix}n${i++}`} className="font-semibold text-foreground/80">
        {match[0]}
      </span>
    );
    last = re.lastIndex;
  }
  if (last < text.length) {
    chunks.push(
      <span key={`${keyPrefix}t${i++}`} className="font-normal text-foreground/80">
        {text.slice(last)}
      </span>
    );
  }
  return chunks.length ? (
    <>{chunks}</>
  ) : (
    <span className="font-normal text-foreground/80">{text}</span>
  );
}

/** "Source: " / "Source: Section " regular; every number in the reference tail is bold. */
function formatTermSourceLine(pageRef: string): ReactNode {
  const ref = pageRef.trim();
  const sectionMatch = ref.match(/^Section\s+(.+)$/i);
  if (sectionMatch) {
    return (
      <>
        <span className="font-normal text-foreground/80">Source: Section </span>
        {renderTextWithBoldNumbers(sectionMatch[1], 's')}
      </>
    );
  }
  return (
    <>
      <span className="font-normal text-foreground/80">Source: </span>
      {renderTextWithBoldNumbers(ref, 'g')}
    </>
  );
}

export function HITLReviewPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [contract, setContract] = useState<ContractResponse | null>(null);
  const [terms, setTerms] = useState<ContractTermResponse[]>([]);
  const [ingredients, setIngredients] = useState<ExtractedIngredientApiRow[]>([]);
  const [selectedTerm, setSelectedTerm] = useState<string | null>(null);
  const [expandedContextTermId, setExpandedContextTermId] = useState<string | null>(null);
  const [expandedValueTermId, setExpandedValueTermId] = useState<string | null>(null);
  const [pdfSrc, setPdfSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeLineItemSection, setActiveLineItemSection] = useState('');

  /** Brief highlight (ring) after deep-link from cost-model summary links */
  const [highlightTermId, setHighlightTermId] = useState<string | null>(null);
  const [highlightIngredientId, setHighlightIngredientId] = useState<string | null>(null);

  /** Add term form (non-archived, not post-approve) */
  const [showAddTerm, setShowAddTerm] = useState(false);
  const [newClause, setNewClause] = useState('');
  const [newCategory, setNewCategory] = useState<string>(CONTRACT_TERM_CATEGORIES[0]);
  const [newExtractedValue, setNewExtractedValue] = useState('');
  const [newPageRef, setNewPageRef] = useState('');

  useEffect(() => {
    if (!id) return;
    let blobRevoke: string | null = null;
    let cancelled = false;

    (async () => {
      setLoading(true);
      try {
        const c = await fetchContractById(id);
        if (cancelled) return;
        if (!c) {
          toast.error('Contract not found');
          navigate('/contracts');
          return;
        }
        setContract(c);

        const preview = await fetchContractPreview(id);
        if (cancelled) return;

        if (preview) {
          setTerms(
            preview.terms.map((t) =>
              mapPreviewTermToContractTerm(t as unknown as Record<string, unknown>, id)
            )
          );
          setIngredients(
            preview.extracted_ingredients.map((ing) =>
              mapPreviewIngredientToApiRow(
                ing as unknown as Record<string, unknown>,
                id,
                c.title,
                c.vendor_name ?? null
              )
            )
          );
          if (preview.terms.length > 0) setSelectedTerm(String(preview.terms[0].id));

          if (preview.document_url) {
            setPdfSrc(preview.document_url);
          } else {
            const blob = await fetchContractPdfObjectUrl(id);
            if (cancelled) return;
            if (blob) {
              blobRevoke = blob;
              setPdfSrc(blob);
            } else {
              try {
                const sas = await getContractDocumentUrl(id);
                if (sas.document_url) setPdfSrc(sas.document_url);
                else setPdfSrc(FALLBACK_PDF);
              } catch {
                setPdfSrc(FALLBACK_PDF);
              }
            }
          }
        } else {
          const [t, ing] = await Promise.all([
            fetchContractTerms(id),
            fetchContractExtractedIngredients(id).catch(() => [] as ExtractedIngredientApiRow[]),
          ]);
          if (cancelled) return;
          setTerms(t);
          setIngredients(ing);
          if (t.length > 0) setSelectedTerm(t[0].id);

          const blob = await fetchContractPdfObjectUrl(id);
          if (cancelled) return;
          if (blob) {
            blobRevoke = blob;
            setPdfSrc(blob);
          } else {
            try {
              const sas = await getContractDocumentUrl(id);
              if (sas.document_url) setPdfSrc(sas.document_url);
              else setPdfSrc(FALLBACK_PDF);
            } catch {
              setPdfSrc(FALLBACK_PDF);
            }
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      if (blobRevoke) URL.revokeObjectURL(blobRevoke);
    };
  }, [id, navigate]);

  const isArchived = contract?.is_archived === true;
  /** Locked when backend says contract is Active (post-approval) or archived — not local-only state. */
  const contractActive = contract?.status === 'Active';
  const contractOnHold = contract?.status === 'On Hold';
  const readOnly = isArchived || contractActive;

  const refreshTerms = async () => {
    if (!id) return;
    const t = await fetchContractTerms(id);
    setTerms(t);
  };

  const handleVerify = async (termId: string) => {
    if (readOnly) return;
    setSaving(true);
    try {
      await patchContractTerm(termId, { status: 'Verified' });
      toast.success('Term marked verified');
      await refreshTerms();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDispute = async (termId: string) => {
    if (readOnly) return;
    setSaving(true);
    try {
      await patchContractTerm(termId, { status: 'Disputed' });
      toast.success('Term marked disputed');
      await refreshTerms();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  };

  const handleApproveAll = async () => {
    if (readOnly || !id) return;
    setSaving(true);
    try {
      await approveAllTerms(id);
      toast.success('All terms approved; contract status updated');
      const c = await fetchContractById(id);
      if (c) setContract(c);
      await refreshTerms();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Approve failed');
    } finally {
      setSaving(false);
    }
  };

  const handleRejectAll = async () => {
    if (readOnly || !id) return;
    setSaving(true);
    try {
      for (const term of terms) {
        await patchContractTerm(term.id, { status: 'Disputed' });
      }
      toast.success('All terms marked disputed');
      await refreshTerms();
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  };

  const ingredientsBySection = useMemo(() => {
    const map = new Map<string, ExtractedIngredientApiRow[]>();
    for (const ing of ingredients) {
      const s = resolveIngredientSection(ing);
      if (!map.has(s)) map.set(s, []);
      map.get(s)!.push(ing);
    }
    const keys = [...map.keys()].sort(
      (a, b) =>
        ingredientSectionSortKey(a) - ingredientSectionSortKey(b) || a.localeCompare(b)
    );
    return keys.map((k) => [k, map.get(k)!] as const);
  }, [ingredients]);

  const lineItemSectionKeys = useMemo(
    () => ingredientsBySection.map(([k]) => k),
    [ingredientsBySection]
  );

  useEffect(() => {
    if (lineItemSectionKeys.length === 0) return;
    if (!lineItemSectionKeys.includes(activeLineItemSection)) {
      setActiveLineItemSection(lineItemSectionKeys[0]);
    }
  }, [lineItemSectionKeys, activeLineItemSection]);

  /** Deep links from cost-model validation summaries: ?term= / ?ingredient= */
  useEffect(() => {
    if (!id) return;
    const termId = searchParams.get('term');
    const ingId = searchParams.get('ingredient');
    if (termId && terms.length > 0) {
      const found = terms.some((t) => t.id === termId);
      if (found) {
        setSelectedTerm(termId);
        setHighlightTermId(termId);
        window.setTimeout(() => {
          document.getElementById(`hitl-term-${termId}`)?.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
          });
        }, 80);
        setSearchParams(
          (p) => {
            const n = new URLSearchParams(p);
            n.delete('term');
            return n;
          },
          { replace: true }
        );
      }
    }
    if (ingId && ingredients.length > 0) {
      const ing = ingredients.find((x) => x.id === ingId);
      if (ing) {
        setActiveLineItemSection(resolveIngredientSection(ing));
        setHighlightIngredientId(ingId);
        window.setTimeout(() => {
          document.getElementById(`hitl-ingredient-${ingId}`)?.scrollIntoView({
            behavior: 'smooth',
            block: 'center',
          });
        }, 120);
        setSearchParams(
          (p) => {
            const n = new URLSearchParams(p);
            n.delete('ingredient');
            return n;
          },
          { replace: true }
        );
      }
    }
  }, [id, terms, ingredients, searchParams, setSearchParams]);

  const activeLineItemRows = useMemo(() => {
    const pair = ingredientsBySection.find(([k]) => k === activeLineItemSection);
    return pair ? pair[1] : [];
  }, [ingredientsBySection, activeLineItemSection]);

  const resetAddTermForm = () => {
    setNewClause('');
    setNewCategory(CONTRACT_TERM_CATEGORIES[0]);
    setNewExtractedValue('');
    setNewPageRef('');
  };

  const handleCreateTerm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !id) return;
    const clause = newClause.trim();
    const extracted = newExtractedValue.trim();
    if (!clause) {
      toast.error('Clause is required');
      return;
    }
    if (!extracted) {
      toast.error('Extracted value is required');
      return;
    }
    setSaving(true);
    try {
      const created = await createContractTerm(id, {
        clause,
        category: newCategory,
        extracted_value: extracted,
        confidence: 85,
        page_ref: newPageRef.trim() || undefined,
        status: 'Needs Review',
      });
      toast.success('Term added');
      resetAddTermForm();
      setShowAddTerm(false);
      await refreshTerms();
      setSelectedTerm(created.id);
      setExpandedContextTermId(null);
      setExpandedValueTermId(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to add term';
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  if (loading || !contract) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground">
        Loading...
      </div>
    );
  }

  const disputeAllDisabled = readOnly || saving || terms.length === 0;
  const approveAllDisabled = readOnly || saving || contractOnHold;
  const disputeAllTitle = isArchived
    ? 'Archived contract — bulk actions are disabled'
    : contractActive
      ? 'Contract is approved and locked'
      : terms.length === 0
        ? 'No terms to dispute'
        : undefined;
  const approveAllTitle = isArchived
    ? 'Archived contract — bulk actions are disabled'
    : contractOnHold
      ? 'Contract is on hold until Materials & ingredients extraction is resolved'
      : contractActive
        ? 'Contract is already active'
        : undefined;

  return (
    <div>
      <Breadcrumbs
        items={[
          { label: 'Contracts', path: '/contracts' },
          { label: contract.title, path: `/contracts/${id}` },
          { label: 'Review & confirm' },
        ]}
      />
      <PageHeader
        title="Review & confirm"
        subtitle={contract.title}
        titleAddon={
          contractActive ? (
            <span
              className="inline-flex items-center gap-1.5 shrink-0 text-emerald-700 dark:text-emerald-400 font-normal"
              style={{ fontSize: '0.8125rem' }}
            >
              <Check className="w-3 h-3 shrink-0" aria-hidden />
              Contract activated on {formatDate(contract.last_modified)}
            </span>
          ) : null
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => navigate(`/contracts/${id}`)}>
              Back
            </Button>
            <Button
              variant="danger"
              onClick={handleRejectAll}
              disabled={disputeAllDisabled}
              title={disputeAllDisabled ? disputeAllTitle : undefined}
            >
              <X className="w-4 h-4" /> Dispute all
            </Button>
            <Button
              onClick={handleApproveAll}
              disabled={approveAllDisabled}
              title={approveAllDisabled ? approveAllTitle : undefined}
            >
              <Check className="w-4 h-4" /> Approve all
            </Button>
          </div>
        }
      />

      {contractOnHold && !isArchived && (
        <div className="mb-4 p-4 rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-900/20 text-amber-900 dark:text-amber-100 text-sm">
          <strong>On hold</strong> — required Materials & ingredients fields (price, unit, MOQ where applicable)
          could not be extracted reliably after multiple attempts. You can still review terms and line items;
          <strong> approving the contract is disabled </strong>
          until extraction is fixed or the contract status is updated. Verify the contract and reupload the updated contract.
        </div>
      )}

      {isArchived && (
        <div className="mb-4 p-4 rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-900/20 text-amber-900 dark:text-amber-100 text-sm">
          <strong>Archived contract</strong> — review actions are disabled. You can still view
          terms and extracted ingredients from the database.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 min-h-[calc(100vh-240px)]">
        {/* Terms */}
        <Card className="flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-background flex items-center justify-between shrink-0 gap-2 flex-wrap">
            <span className="text-foreground text-sm font-medium">Extracted terms</span>
            <span className="text-muted-foreground text-xs">{terms.length} terms</span>
          </div>

          {showAddTerm && !readOnly && (
            <form
              onSubmit={handleCreateTerm}
              className="px-4 py-3 border-b border-border bg-muted/20 space-y-3"
            >
              <p className="text-muted-foreground text-xs">
                Add a manual term. Clause + category must be unique per contract.
              </p>
              <div>
                <label className="block text-muted-foreground text-xs mb-1">Clause</label>
                <input
                  type="text"
                  value={newClause}
                  onChange={(e) => setNewClause(e.target.value)}
                  maxLength={255}
                  className="w-full bg-card border border-border rounded-lg px-3 py-2 text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                  placeholder="Short title (e.g. Payment terms)"
                  disabled={saving}
                />
              </div>
              <div>
                <label className="block text-muted-foreground text-xs mb-1">Category</label>
                <Select
                  hidePlaceholderOption
                  options={CONTRACT_TERM_CATEGORIES.map((c) => ({ value: c, label: c }))}
                  value={newCategory}
                  onChange={setNewCategory}
                />
              </div>
              <div>
                <label className="block text-muted-foreground text-xs mb-1">Extracted value</label>
                <textarea
                  value={newExtractedValue}
                  onChange={(e) => setNewExtractedValue(e.target.value)}
                  rows={3}
                  className="w-full bg-card border border-border rounded-lg px-3 py-2 text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 resize-y min-h-[72px]"
                  placeholder="Summary or exact wording you want stored for this term"
                  disabled={saving}
                />
              </div>
              <div>
                <label className="block text-muted-foreground text-xs mb-1">
                  Document location (optional)
                </label>
                <input
                  type="text"
                  value={newPageRef}
                  onChange={(e) => setNewPageRef(e.target.value)}
                  maxLength={100}
                  className="w-full bg-card border border-border rounded-lg px-3 py-2 text-foreground text-sm focus:outline-none focus:ring-2 focus:ring-primary/20"
                  placeholder="e.g. Section 4.2, Exhibit A"
                  disabled={saving}
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  buttonType="button"
                  variant="secondary"
                  onClick={() => {
                    setShowAddTerm(false);
                    resetAddTermForm();
                  }}
                  disabled={saving}
                >
                  Cancel
                </Button>
                <Button buttonType="submit" disabled={saving}>
                  {saving ? 'Saving…' : 'Save term'}
                </Button>
              </div>
            </form>
          )}

          <div className="flex-1 overflow-y-auto divide-y divide-border max-h-[55vh]">
            {terms.map((term) => {
              const longValue = term.extracted_value.length > TERM_VALUE_PREVIEW_CHARS;
              const showFullValue = expandedValueTermId === term.id;
              const valueDisplay =
                !longValue || showFullValue
                  ? term.extracted_value
                  : `${term.extracted_value.slice(0, TERM_VALUE_PREVIEW_CHARS).trimEnd()}…`;
              return (
              <div
                key={term.id}
                id={`hitl-term-${term.id}`}
                className={`p-4 cursor-pointer transition-all duration-300 hover:bg-muted/50 rounded-lg ${
                  selectedTerm === term.id ? 'bg-muted/30' : ''
                } ${
                  highlightTermId === term.id
                    ? 'border border-yellow-500 bg-yellow-50/70 dark:bg-yellow-950/25'
                    : 'border border-transparent'
                }`}
                onClick={() => setSelectedTerm(term.id)}
              >
                <div className="flex items-start justify-between gap-2 mb-1">
                  <div className="flex-1 min-w-0">
                    <div className="text-foreground text-sm font-semibold leading-snug">{term.clause}</div>
                    <div className="text-muted-foreground text-xs mt-1">
                      {term.page_ref?.trim()
                        ? formatTermSourceLine(term.page_ref)
                        : 'Not cited — locate in PDF'}
                    </div>
                  </div>
                  <StatusBadge status={term.status} />
                </div>
                <div className="mt-2">
                  <span className="inline-block px-2 py-0.5 bg-secondary rounded text-muted-foreground text-xs mb-2">
                    {term.category}
                  </span>
                  <p className="text-foreground text-sm leading-relaxed whitespace-pre-wrap break-words">
                    {valueDisplay}
                  </p>
                  {longValue && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedValueTermId(showFullValue ? null : term.id);
                      }}
                      className="text-primary text-xs font-medium mt-1 hover:underline"
                    >
                      {showFullValue ? 'Show less' : 'Show full wording'}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandedContextTermId(
                      expandedContextTermId === term.id ? null : term.id
                    );
                  }}
                  className="flex items-center gap-1 text-primary mt-3 text-xs font-medium"
                >
                  <MessageSquare className="w-3 h-3" />
                  Reviewer context
                  {expandedContextTermId === term.id ? (
                    <ChevronUp className="w-3 h-3" />
                  ) : (
                    <ChevronDown className="w-3 h-3" />
                  )}
                </button>
                {expandedContextTermId === term.id && (
                  <div className="mt-2 p-3 bg-muted/40 dark:bg-muted/20 rounded-lg border border-border">
                    <p className="text-muted-foreground text-xs leading-relaxed">
                      This row is filed under <strong className="text-foreground">{term.category}</strong>.
                      Use the <strong className="text-foreground">Source</strong> line to find the passage in
                      the PDF, then confirm the summary matches the contract before verifying.
                    </p>
                  </div>
                )}

                <div className="flex items-center gap-2 mt-3">
                  <button
                    type="button"
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                      term.status === 'Verified' || readOnly
                        ? 'bg-emerald-50/50 text-emerald-700/50 border-emerald-200/60 cursor-not-allowed dark:bg-emerald-950/50 dark:text-emerald-500/70 dark:border-emerald-800/50'
                        : 'bg-emerald-50 border-emerald-200/80 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950 dark:border-emerald-600/55 dark:text-emerald-200 dark:hover:bg-emerald-900 dark:hover:border-emerald-500/60'
                    }`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleVerify(term.id);
                    }}
                    disabled={term.status === 'Verified' || readOnly || saving}
                    title={
                      readOnly && contractActive
                        ? 'Contract is approved; term actions are locked'
                        : readOnly && isArchived
                          ? 'Archived — actions disabled'
                          : term.status === 'Verified'
                            ? 'Already verified'
                            : undefined
                    }
                  >
                    <Check className="w-3 h-3" /> Verify
                  </button>
                  <button
                    type="button"
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                      readOnly
                        ? 'bg-red-50/30 text-red-400/50 border-red-200/50 cursor-not-allowed dark:bg-red-950/45 dark:text-red-500/65 dark:border-red-900/50'
                        : 'bg-red-50 border-red-200/80 text-red-800 hover:bg-red-100 dark:bg-red-950 dark:border-red-600/50 dark:text-red-200 dark:hover:bg-red-900 dark:hover:border-red-500/55'
                    }`}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDispute(term.id);
                    }}
                    disabled={readOnly || saving}
                    title={
                      readOnly && contractActive
                        ? 'Contract is approved; term actions are locked'
                        : readOnly && isArchived
                          ? 'Archived — actions disabled'
                          : undefined
                    }
                  >
                    <X className="w-3 h-3" /> Dispute
                  </button>
                </div>
              </div>
            );
            })}
            {terms.length === 0 && (
              <div className="p-8 text-center text-muted-foreground text-sm">No terms yet.</div>
            )}
          </div>
        </Card>

        {/* PDF */}
        <Card className="flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-border bg-background flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-primary" />
              <span className="text-foreground text-sm font-medium">Contract PDF</span>
            </div>
            <span className="text-muted-foreground text-xs">
              {contract.vendor_name} · {formatDate(contract.start_date)}
            </span>
          </div>
          <div className="flex-1 min-h-[320px] bg-muted/30">
            {pdfSrc ? (
              <iframe title="Contract PDF" src={pdfSrc} className="w-full h-full min-h-[420px] border-0" />
            ) : (
              <div className="p-8 text-center text-muted-foreground text-sm">No PDF</div>
            )}
          </div>
        </Card>

        
      </div>

      {ingredients.length > 0 && (
        <div className="mt-6 border border-border rounded-xl overflow-hidden">
          <div className="px-4 sm:px-5 pt-4 sm:pt-5 pb-0 bg-card">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between lg:gap-4">
              <div className="flex items-start gap-2 min-w-0">
                <Leaf className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <h3
                    className="text-foreground font-semibold"
                    style={{ fontSize: '0.9375rem' }}
                  >
                    Extracted line items
                  </h3>
                  <p className="text-muted-foreground mt-0.5" style={{ fontSize: '0.75rem' }}>
                    Select a cost category to view line items.
                  </p>
                </div>
              </div>
              <div className="w-full lg:w-auto lg:max-w-[min(100%,42rem)] min-w-0 overflow-x-auto lg:overflow-visible">
                <div className="inline-flex flex-nowrap lg:flex lg:flex-wrap items-center justify-start lg:justify-end gap-0.5 bg-secondary rounded-lg p-0.5 min-w-min max-w-full">
                  {ingredientsBySection.map(([section]) => (
                    <button
                      key={section}
                      type="button"
                      onClick={() => setActiveLineItemSection(section)}
                      className={`px-2.5 py-1.5 rounded-md transition-all whitespace-nowrap shrink-0 ${
                        activeLineItemSection === section
                          ? 'bg-card text-foreground shadow-sm'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                      style={{
                        fontSize: '0.75rem',
                        fontWeight: activeLineItemSection === section ? 500 : 400,
                      }}
                    >
                      {section}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div className="px-2 sm:px-4 pb-4 pt-3 bg-card border-t border-border">
            {activeLineItemRows.length === 0 ? (
              <p className="text-center text-muted-foreground text-sm py-6">
                No line items in this category.
              </p>
            ) : (
              <DataTable
                rowDomId={(r: ExtractedIngredientApiRow) =>
                  r.id ? `hitl-ingredient-${r.id}` : undefined
                }
                rowClassName={(r: ExtractedIngredientApiRow) =>
                  highlightIngredientId && r.id === highlightIngredientId
                    ? 'bg-yellow-50/80 dark:bg-yellow-950/25 shadow-[inset_0_0_0_1px_rgb(234_179_8)]'
                    : undefined
                }
                columns={[
                  {
                    key: 'extracted_name',
                    label: 'Line item',
                    sortable: true,
                  },
                  // {
                  //   key: 'extracted_code',
                  //   label: 'Code',
                  //   render: (r: ExtractedIngredientApiRow) => r.extracted_code || '—',
                  // },
                  {
                    key: 'price_unit',
                    label: 'Price / unit',
                    render: (r: ExtractedIngredientApiRow) => {
                      const price =
                        r.extracted_price != null ? formatCurrency(r.extracted_price) : '—';
                      const u = r.extracted_unit?.trim() || '—';
                      return (
                        <span className="text-muted-foreground tabular-nums">
                          {price} / {u}
                        </span>
                      );
                    },
                  },
                  {
                    key: 'moq',
                    label: 'MOQ',
                    render: (r: ExtractedIngredientApiRow) => {
                      const q = r.minimum_order_quantity;
                      const u = r.minimum_order_quantity_unit?.trim();
                      if (q === 0 && (!u || u === '0')) return '—';
                      return `${q} ${u && u !== '0' ? u : ''}`.trim();
                    },
                  },
                  {
                    key: 'status',
                    label: 'Status',
                    render: (r: ExtractedIngredientApiRow) => (
                      <StatusBadge status={r.status} />
                    ),
                  },
                  {
                    key: 'matched_ingredient_name',
                    label: 'Matched',
                    render: (r: ExtractedIngredientApiRow) =>
                      r.matched_ingredient_name || '—',
                  },
                ]}
                data={activeLineItemRows}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
