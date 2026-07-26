import { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router';
import {
  Save,
  ArrowLeft,
  FileText,
  Building2,
  Calendar,
  DollarSign,
  Tag,
  CheckCircle2,
} from 'lucide-react';
import {
  Breadcrumbs,
  PageHeader,
  Card,
  Button,
  Select,
  StatusBadge,
  formatCurrency,
  formatDate,
} from '../components/ui-shared';
import { motion } from 'motion/react';
import {
  fetchContractById,
  fetchVendors,
  updateContract,
  type ContractResponse,
  type VendorResponse,
} from '../api/apiClient';
import { toast } from 'sonner';

const TYPE_OPTIONS = [
  'Master Agreement',
  'Purchase Order',
  'Amendment',
  'Renewal',
] as const;

const STATUS_OPTIONS = [
  'Active',
  'Pending Review',
  'Expired',
  'Under Negotiation',
  'AI Processing',
  'Superseded',
] as const;

const inputClass =
  'w-full px-3 py-2 bg-card border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors';
const inputStyle = { fontSize: '0.8125rem' as const };

function toDateInput(iso: string): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

function buildVendorOptions(
  vendors: VendorResponse[],
  contract: ContractResponse | null,
  vendorId: string
): { value: string; label: string }[] {
  const opts: { value: string; label: string }[] = [];
  const ids = new Set(vendors.map((v) => v.id));
  if (contract && vendorId && !ids.has(vendorId)) {
    opts.push({
      value: vendorId,
      label: contract.vendor_name || 'Current vendor',
    });
  }
  vendors.forEach((v) => opts.push({ value: v.id, label: v.name }));
  return opts;
}

export function ContractFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [contract, setContract] = useState<ContractResponse | null>(null);
  const [vendors, setVendors] = useState<VendorResponse[]>([]);

  const [title, setTitle] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [type, setType] = useState<string>(TYPE_OPTIONS[0]);
  const [status, setStatus] = useState<string>(STATUS_OPTIONS[1]);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [totalValue, setTotalValue] = useState('');

  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    (async () => {
      try {
        const [c, vList] = await Promise.all([
          fetchContractById(id),
          fetchVendors(),
        ]);
        if (cancelled) return;
        if (!c) {
          toast.error('Contract not found');
          navigate('/contracts');
          return;
        }
        if (c.is_archived === true) {
          toast.error('Archived contracts cannot be edited');
          navigate(`/contracts/${id}`);
          return;
        }
        setContract(c);
        setVendors(vList);
        setTitle(c.title);
        setVendorId(c.vendor_id);
        setType(c.type);
        setStatus(c.status);
        setStartDate(toDateInput(c.start_date));
        setEndDate(toDateInput(c.end_date));
        setTotalValue(c.total_value != null ? String(c.total_value) : '');
      } catch {
        if (!cancelled) {
          toast.error('Failed to load contract');
          navigate('/contracts');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id, navigate]);

  const vendorSelectOptions = useMemo(
    () => buildVendorOptions(vendors, contract, vendorId),
    [vendors, contract, vendorId]
  );

  const typeOptions = useMemo(() => {
    const base = TYPE_OPTIONS.map((t) => ({ value: t, label: t }));
    if (contract && !TYPE_OPTIONS.includes(contract.type as (typeof TYPE_OPTIONS)[number])) {
      return [{ value: contract.type, label: contract.type }, ...base];
    }
    return base;
  }, [contract]);

  const statusOptions = useMemo(() => {
    const base = STATUS_OPTIONS.map((s) => ({ value: s, label: s }));
    if (
      contract &&
      !STATUS_OPTIONS.includes(contract.status as (typeof STATUS_OPTIONS)[number])
    ) {
      return [{ value: contract.status, label: contract.status }, ...base];
    }
    return base;
  }, [contract]);

  const completedFields = useMemo(() => {
    let n = 0;
    if (title.trim()) n++;
    if (vendorId) n++;
    if (type) n++;
    if (status) n++;
    if (startDate && endDate) n++;
    return n;
  }, [title, vendorId, type, status, startDate, endDate]);
  const totalFields = 6;

  const handleSave = async () => {
    if (!id || !contract) return;

    const tv = totalValue.trim();
    let total_value: number | null | undefined = undefined;
    if (tv === '') total_value = null;
    else {
      const n = Number(tv);
      if (Number.isNaN(n)) {
        toast.error('Total value must be a number');
        return;
      }
      total_value = n;
    }

    setSaving(true);
    try {
      await updateContract(id, {
        title: title.trim() || contract.title,
        vendor_id: vendorId,
        type,
        status,
        start_date: startDate,
        end_date: endDate,
        total_value,
      });
      toast.success('Contract updated successfully');
      navigate(`/contracts/${id}`);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'Failed to save contract';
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

  return (
    <div>
      <Breadcrumbs
        items={[
          { label: 'Contracts', path: '/contracts' },
          { label: contract.title, path: `/contracts/${id}` },
          { label: 'Edit' },
        ]}
      />
      <PageHeader
        title="Edit contract"
        subtitle="Update title, vendor, type, status, term dates, and total contract value."
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              type="button"
              onClick={() => navigate(`/contracts/${id}`)}
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </Button>
            <Button buttonType="button" onClick={handleSave} disabled={saving}>
              {saving ? (
                <motion.div
                  animate={{ rotate: 360 }}
                  transition={{
                    duration: 1,
                    repeat: Infinity,
                    ease: 'linear',
                  }}
                  className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full"
                />
              ) : (
                <Save className="w-4 h-4" />
              )}
              Save changes
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 max-w-5xl">
        {/* Sidebar */}
        <div className="lg:col-span-1 space-y-4">
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05 }}
          >
            <Card className="p-4">
              <p
                className="text-muted-foreground mb-2"
                style={{
                  fontSize: '0.6875rem',
                  fontWeight: 500,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                }}
              >
                Completion
              </p>
              <div className="flex items-center gap-3">
                <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
                  <motion.div
                    className="h-full bg-primary rounded-full"
                    initial={{ width: 0 }}
                    animate={{
                      width: `${(completedFields / totalFields) * 100}%`,
                    }}
                    transition={{ duration: 0.3 }}
                  />
                </div>
                <span
                  className="text-muted-foreground"
                  style={{ fontSize: '0.75rem' }}
                >
                  {completedFields}/{totalFields}
                </span>
              </div>
            </Card>
          </motion.div>

          <Card className="p-4">
            <p
              className="text-muted-foreground mb-3"
              style={{
                fontSize: '0.6875rem',
                fontWeight: 500,
                textTransform: 'uppercase',
                letterSpacing: '0.05em',
              }}
            >
              Contract
            </p>
            <div className="space-y-3">
              <div>
                <div
                  className="text-muted-foreground"
                  style={{ fontSize: '0.6875rem' }}
                >
                  ID
                </div>
                <div
                  className="text-foreground font-mono break-all"
                  style={{ fontSize: '0.75rem' }}
                >
                  {contract.id}
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span
                  className="text-muted-foreground"
                  style={{ fontSize: '0.6875rem' }}
                >
                  Current status
                </span>
                <StatusBadge status={contract.status} />
              </div>
              <div>
                <div
                  className="text-muted-foreground"
                  style={{ fontSize: '0.6875rem' }}
                >
                  Last modified
                </div>
                <div className="text-foreground" style={{ fontSize: '0.8125rem' }}>
                  {formatDate(contract.last_modified)}
                </div>
              </div>
            </div>
          </Card>
        </div>

        {/* Form */}
        <div className="lg:col-span-3 space-y-5">
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.08 }}
          >
            <Card className="p-5">
              <div className="flex items-center gap-2 mb-5">
                <div className="w-9 h-9 rounded-lg bg-muted border border-border flex items-center justify-center">
                  <FileText className="w-4 h-4 text-primary" />
                </div>
                <div>
                  <h3
                    className="text-foreground"
                    style={{ fontSize: '0.9375rem', fontWeight: 600 }}
                  >
                    Contract details
                  </h3>
                  <p
                    className="text-muted-foreground"
                    style={{ fontSize: '0.6875rem' }}
                  >
                    Name and classification
                  </p>
                </div>
              </div>
              <div className="space-y-4">
                <div>
                  <label
                    className="flex items-center gap-1.5 text-foreground mb-1.5"
                    style={{ fontSize: '0.8125rem' }}
                  >
                    <Tag className="w-3.5 h-3.5 text-muted-foreground" />
                    Title <span className="text-destructive">*</span>
                  </label>
                  <input
                    className={inputClass}
                    style={inputStyle}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                    maxLength={500}
                    placeholder="Contract title"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      className="flex items-center gap-1.5 text-foreground mb-1.5"
                      style={{ fontSize: '0.8125rem' }}
                    >
                      <FileText className="w-3.5 h-3.5 text-muted-foreground" />
                      Type
                    </label>
                    <Select
                      hidePlaceholderOption
                      options={typeOptions}
                      value={type}
                      onChange={setType}
                      placeholder="Type"
                    />
                  </div>
                  <div>
                    <label
                      className="flex items-center gap-1.5 text-foreground mb-1.5"
                      style={{ fontSize: '0.8125rem' }}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-muted-foreground" />
                      Status
                    </label>
                    <Select
                      hidePlaceholderOption
                      options={statusOptions}
                      value={status}
                      onChange={setStatus}
                      placeholder="Status"
                    />
                  </div>
                </div>
              </div>
            </Card>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.12 }}
          >
            <Card className="p-5">
              <div className="flex items-center gap-2 mb-5">
                <div className="w-9 h-9 rounded-lg bg-muted border border-border flex items-center justify-center">
                  <Building2 className="w-4 h-4 text-primary" />
                </div>
                <div>
                  <h3
                    className="text-foreground"
                    style={{ fontSize: '0.9375rem', fontWeight: 600 }}
                  >
                    Vendor
                  </h3>
                  <p
                    className="text-muted-foreground"
                    style={{ fontSize: '0.6875rem' }}
                  >
                    Linked vendor record
                  </p>
                </div>
              </div>
              <div>
                <label
                  className="flex items-center gap-1.5 text-foreground mb-1.5"
                  style={{ fontSize: '0.8125rem' }}
                >
                  Vendor <span className="text-destructive">*</span>
                </label>
                <Select
                  hidePlaceholderOption={vendorSelectOptions.length > 0}
                  options={vendorSelectOptions}
                  value={vendorId}
                  onChange={setVendorId}
                  placeholder="Select vendor"
                />
              </div>
            </Card>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.16 }}
          >
            <Card className="p-5">
              <div className="flex items-center gap-2 mb-5">
                <div className="w-9 h-9 rounded-lg bg-muted border border-border flex items-center justify-center">
                  <Calendar className="w-4 h-4 text-primary" />
                </div>
                <div>
                  <h3
                    className="text-foreground"
                    style={{ fontSize: '0.9375rem', fontWeight: 600 }}
                  >
                    Term & value
                  </h3>
                  <p
                    className="text-muted-foreground"
                    style={{ fontSize: '0.6875rem' }}
                  >
                    End date must be after start date
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    className="flex items-center gap-1.5 text-foreground mb-1.5"
                    style={{ fontSize: '0.8125rem' }}
                  >
                    <Calendar className="w-3.5 h-3.5 text-muted-foreground" />
                    Start date <span className="text-destructive">*</span>
                  </label>
                  <input
                    type="date"
                    className={inputClass}
                    style={inputStyle}
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label
                    className="flex items-center gap-1.5 text-foreground mb-1.5"
                    style={{ fontSize: '0.8125rem' }}
                  >
                    <Calendar className="w-3.5 h-3.5 text-muted-foreground" />
                    End date <span className="text-destructive">*</span>
                  </label>
                  <input
                    type="date"
                    className={inputClass}
                    style={inputStyle}
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    required
                  />
                </div>
                <div className="sm:col-span-2">
                  <label
                    className="flex items-center gap-1.5 text-foreground mb-1.5"
                    style={{ fontSize: '0.8125rem' }}
                  >
                    <DollarSign className="w-3.5 h-3.5 text-muted-foreground" />
                    Total value (optional)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    className={inputClass}
                    style={inputStyle}
                    value={totalValue}
                    onChange={(e) => setTotalValue(e.target.value)}
                    placeholder="0.00"
                  />
                  <p
                    className="text-muted-foreground mt-1.5"
                    style={{ fontSize: '0.6875rem' }}
                  >
                    Preview:{' '}
                    <span className="text-foreground font-medium">
                      {totalValue.trim() &&
                      !Number.isNaN(Number(totalValue))
                        ? formatCurrency(Number(totalValue))
                        : '—'}
                    </span>
                  </p>
                </div>
              </div>
            </Card>
          </motion.div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              type="button"
              onClick={() => navigate(`/contracts/${id}`)}
            >
              Cancel
            </Button>
            <Button buttonType="button" onClick={handleSave} disabled={saving}>
              {saving ? (
                <motion.div
                  animate={{ rotate: 360 }}
                  transition={{
                    duration: 1,
                    repeat: Infinity,
                    ease: 'linear',
                  }}
                  className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full"
                />
              ) : (
                <Save className="w-4 h-4" />
              )}
              Save changes
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
