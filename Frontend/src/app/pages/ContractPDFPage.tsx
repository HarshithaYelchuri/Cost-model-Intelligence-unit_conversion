import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router';
import { FileText, Download, ExternalLink } from 'lucide-react';
import { Breadcrumbs, PageHeader, Card, Button, formatDate } from '../components/ui-shared';
import {
  fetchContractById,
  fetchContractPreview,
  fetchContractPdfObjectUrl,
  getContractDocumentUrl,
  type ContractResponse,
} from '../api/apiClient';

const FALLBACK_PDF =
  'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf';

export function ContractPDFPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [contract, setContract] = useState<ContractResponse | null>(null);
  const [pdfSrc, setPdfSrc] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let blobRevoke: string | null = null;
    let cancelled = false;

    (async () => {
      setLoadError(null);
      const c = await fetchContractById(id);
      if (cancelled) return;
      if (!c) {
        setLoadError('Contract not found');
        return;
      }
      setContract(c);

      const preview = await fetchContractPreview(id);
      if (cancelled) return;
      if (preview?.document_url) {
        setPdfSrc(preview.document_url);
        return;
      }

      const localBlob = await fetchContractPdfObjectUrl(id);
      if (cancelled) return;
      if (localBlob) {
        blobRevoke = localBlob;
        setPdfSrc(localBlob);
        return;
      }
      try {
        const sas = await getContractDocumentUrl(id);
        if (cancelled) return;
        if (sas.document_url) {
          setPdfSrc(sas.document_url);
          return;
        }
      } catch {
        /* Azure / SAS not available */
      }
      if (!cancelled) {
        setPdfSrc(FALLBACK_PDF);
        setLoadError(
          'Could not load contract PDF from the API (seed local file or Azure). Showing W3C placeholder PDF.'
        );
      }
    })();

    return () => {
      cancelled = true;
      if (blobRevoke) URL.revokeObjectURL(blobRevoke);
    };
  }, [id]);

  if (!contract) {
    return (
      <div className="flex items-center justify-center h-64 text-muted-foreground">
        {loadError && !contract ? loadError : 'Loading...'}
      </div>
    );
  }

  const isArchived = contract.is_archived === true;

  return (
    <div>
      <Breadcrumbs
        items={[
          { label: 'Contracts', path: '/contracts' },
          { label: contract.title, path: `/contracts/${id}` },
          { label: 'PDF Viewer' },
        ]}
      />
      <PageHeader
        title="Contract PDF"
        subtitle={contract.title}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => navigate(`/contracts/${id}`)}>
              Back to contract
            </Button>
            {pdfSrc && (
              <a href={pdfSrc} target="_blank" rel="noreferrer">
                <Button variant="secondary" buttonType="button">
                  <ExternalLink className="w-4 h-4" /> Open in new tab
                </Button>
              </a>
            )}
            <a href={pdfSrc || FALLBACK_PDF} download={`${contract.title}.pdf`}>
              <Button variant="secondary" buttonType="button">
                <Download className="w-4 h-4" /> Download
              </Button>
            </a>
          </div>
        }
      />

      {isArchived && (
        <div className="mb-4 p-3 rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-900/20 text-amber-900 dark:text-amber-200 text-sm">
          This contract is <strong>archived</strong>. PDF is view-only.
        </div>
      )}

      {loadError && (
        <div className="mb-4 p-3 rounded-lg border border-border bg-muted/50 text-muted-foreground text-sm">
          {loadError}
        </div>
      )}

      <Card className="overflow-hidden">
        <div className="px-4 py-3 border-b border-border bg-background flex items-center gap-2">
          <FileText className="w-4 h-4 text-primary" />
          <span className="text-foreground text-sm font-medium">Document preview</span>
          <span className="text-muted-foreground text-xs ml-auto">
            {contract.vendor_name} · {formatDate(contract.start_date)} –{' '}
            {formatDate(contract.end_date)}
          </span>
        </div>
        <div className="bg-muted/30 min-h-[70vh]">
          {pdfSrc ? (
            <iframe
              title="Contract PDF"
              src={pdfSrc}
              className="w-full min-h-[70vh] border-0"
            />
          ) : (
            <div className="flex items-center justify-center min-h-[400px] text-muted-foreground text-sm">
              No PDF URL available.
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
