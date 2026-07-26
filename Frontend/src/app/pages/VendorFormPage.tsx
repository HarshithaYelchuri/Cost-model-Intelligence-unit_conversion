import React, { useState, useEffect, useRef } from "react";
import { useParams, useNavigate } from "react-router";
import {
  Save,
  ArrowLeft,
  Building2,
  User,
  MapPin,
  Globe,
  Mail,
  Phone,
  Hash,
  Tag,
  CheckCircle2,
  ChevronDown,
  Check,
  PlusCircle,
} from "lucide-react";
import {
  Breadcrumbs,
  PageHeader,
  Card,
  Button,
} from "../components/ui-shared";
import {
  fetchVendorById,
  createVendor,
  updateVendor,
} from "../api/apiClient";
import { motion, AnimatePresence } from "motion/react";
import { toast } from "sonner";

const STATUS_OPTIONS = ["Active", "Inactive", "Pending"];
const CATEGORY_OPTIONS = [
  "Ingredients Supplier",
  "Packaging Supplier",
  "Flavor House",
  "Chemical Supplier",
  "Logistics Partner",
  "Contract Manufacturer",
];
const DEFAULT_COUNTRY_OPTIONS = [
  "United States",
  "Germany",
  "Switzerland",
  "Japan",
  "Netherlands",
  "France",
  "United Kingdom",
  "China",
  "India",
  "Brazil",
  "Mexico",
  "Canada",
];

interface FieldProps {
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  children: React.ReactNode;
  icon?: React.ReactNode;
}

function FormField({
  label,
  required,
  hint,
  error,
  children,
  icon,
}: FieldProps) {
  return (
    <div>
      <label
        className="flex items-center gap-1.5 text-foreground mb-1.5"
        style={{ fontSize: "0.8125rem" }}
      >
        {icon && (
          <span className="text-muted-foreground">{icon}</span>
        )}
        {label}
        {required && (
          <span className="text-destructive">*</span>
        )}
      </label>
      {children}
      {error ? (
        <motion.p
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-destructive mt-1"
          style={{ fontSize: "0.6875rem" }}
        >
          {error}
        </motion.p>
      ) : hint ? (
        <p
          className="text-muted-foreground mt-1"
          style={{ fontSize: "0.6875rem" }}
        >
          {hint}
        </p>
      ) : null}
    </div>
  );
}

const inputClass = (hasError: boolean) =>
  `w-full px-3 py-2 bg-card border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors ${hasError ? "border-destructive" : "border-border"}`;

const selectClass =
  "w-full px-3 py-2 bg-card border border-border rounded-lg text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-colors";

// CategoryCombobox component for dynamic category selection
interface CategoryComboboxProps {
  value: string;
  onChange: (value: string) => void;
  options: string[];
}

function CategoryCombobox({
  value,
  onChange,
  options,
}: CategoryComboboxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchValue, setSearchValue] = useState(value);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSearchValue(value);
  }, [value]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
        // If user typed something, set it as the value
        if (searchValue.trim() && searchValue !== value) {
          onChange(searchValue.trim());
        }
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () =>
      document.removeEventListener(
        "mousedown",
        handleClickOutside,
      );
  }, [searchValue, value, onChange]);

  const filteredOptions = options.filter((opt) =>
    opt.toLowerCase().includes(searchValue.toLowerCase()),
  );

  // Check if the search value is a new category (not in existing options)
  const isNewCategory =
    searchValue.trim() &&
    !options.some(
      (opt) =>
        opt.toLowerCase() === searchValue.trim().toLowerCase(),
    );

  const handleSelect = (option: string) => {
    onChange(option);
    setSearchValue(option);
    setIsOpen(false);
  };

  const handleAddNew = () => {
    if (searchValue.trim()) {
      onChange(searchValue.trim());
      setSearchValue(searchValue.trim());
      setIsOpen(false);
    }
  };

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    setSearchValue(e.target.value);
    setIsOpen(true);
  };

  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (e.key === "Enter" && searchValue.trim()) {
      e.preventDefault();
      onChange(searchValue.trim());
      setIsOpen(false);
    } else if (e.key === "Escape") {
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
          style={{
            fontSize: "0.8125rem",
            paddingRight: "2.5rem",
          }}
        />
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground transition-colors"
        >
          <ChevronDown
            className={`w-4 h-4 transition-transform ${isOpen ? "rotate-180" : ""}`}
          />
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
              {filteredOptions.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => handleSelect(option)}
                  className="w-full px-3 py-2 text-left hover:bg-muted transition-colors flex items-center justify-between group"
                >
                  <span
                    className="text-foreground"
                    style={{ fontSize: "0.8125rem" }}
                  >
                    {option}
                  </span>
                  {value === option && (
                    <Check className="w-4 h-4 text-primary" />
                  )}
                </button>
              ))}

              {/* Add new category option */}
              {isNewCategory && (
                <>
                  {filteredOptions.length > 0 && (
                    <div className="border-t border-border my-1" />
                  )}
                  <button
                    type="button"
                    onClick={handleAddNew}
                    className="w-full px-3 py-2 text-left hover:bg-muted transition-colors flex items-center gap-2 group"
                  >
                    <PlusCircle className="w-4 h-4 text-primary" />
                    <span
                      className="text-foreground"
                      style={{ fontSize: "0.8125rem" }}
                    >
                      Add "
                      <span
                        className="text-primary"
                        style={{ fontWeight: 500 }}
                      >
                        {searchValue.trim()}
                      </span>
                      "
                    </span>
                  </button>
                </>
              )}

              {/* No results message */}
              {filteredOptions.length === 0 &&
                !isNewCategory && (
                  <div className="py-2 px-3">
                    <p
                      className="text-muted-foreground"
                      style={{ fontSize: "0.75rem" }}
                    >
                      No categories found
                    </p>
                  </div>
                )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// CountryCombobox: same behavior as CategoryCombobox; options come from session state
interface CountryComboboxProps {
  value: string;
  onChange: (value: string) => void;
  options: string[];
}

function CountryCombobox({
  value,
  onChange,
  options,
}: CountryComboboxProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchValue, setSearchValue] = useState(value);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSearchValue(value);
  }, [value]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        wrapperRef.current &&
        !wrapperRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
        if (searchValue.trim() && searchValue !== value) {
          onChange(searchValue.trim());
        }
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () =>
      document.removeEventListener(
        "mousedown",
        handleClickOutside,
      );
  }, [searchValue, value, onChange]);

  const filteredOptions = options.filter((opt) =>
    opt.toLowerCase().includes(searchValue.toLowerCase()),
  );

  const isNewCountry =
    searchValue.trim() &&
    !options.some(
      (opt) =>
        opt.toLowerCase() === searchValue.trim().toLowerCase(),
    );

  const handleSelect = (option: string) => {
    onChange(option);
    setSearchValue(option);
    setIsOpen(false);
  };

  const handleAddNew = () => {
    if (searchValue.trim()) {
      onChange(searchValue.trim());
      setSearchValue(searchValue.trim());
      setIsOpen(false);
    }
  };

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    setSearchValue(e.target.value);
    setIsOpen(true);
  };

  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (e.key === "Enter" && searchValue.trim()) {
      e.preventDefault();
      onChange(searchValue.trim());
      setIsOpen(false);
    } else if (e.key === "Escape") {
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
          placeholder="Select or type a country..."
          className={inputClass(false)}
          style={{
            fontSize: "0.8125rem",
            paddingRight: "2.5rem",
          }}
        />
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground transition-colors"
        >
          <ChevronDown
            className={`w-4 h-4 transition-transform ${isOpen ? "rotate-180" : ""}`}
          />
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
              {filteredOptions.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => handleSelect(option)}
                  className="w-full px-3 py-2 text-left hover:bg-muted transition-colors flex items-center justify-between group"
                >
                  <span
                    className="text-foreground"
                    style={{ fontSize: "0.8125rem" }}
                  >
                    {option}
                  </span>
                  {value === option && (
                    <Check className="w-4 h-4 text-primary" />
                  )}
                </button>
              ))}

              {isNewCountry && (
                <>
                  {filteredOptions.length > 0 && (
                    <div className="border-t border-border my-1" />
                  )}
                  <button
                    type="button"
                    onClick={handleAddNew}
                    className="w-full px-3 py-2 text-left hover:bg-muted transition-colors flex items-center gap-2 group"
                  >
                    <PlusCircle className="w-4 h-4 text-primary" />
                    <span
                      className="text-foreground"
                      style={{ fontSize: "0.8125rem" }}
                    >
                      + Add &apos;{searchValue.trim()}&apos;
                    </span>
                  </button>
                </>
              )}

              {filteredOptions.length === 0 &&
                !isNewCountry && (
                  <div className="py-2 px-3">
                    <p
                      className="text-muted-foreground"
                      style={{ fontSize: "0.75rem" }}
                    >
                      No countries found
                    </p>
                  </div>
                )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function VendorFormPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const isEdit = id && id !== "new";
  const nameRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    name: "",
    code: "",
    category: "",
    contactName: "",
    contactEmail: "",
    phone: "",
    address: "",
    country: "",
    status: "Active",
  });
  const [errors, setErrors] = useState<Record<string, string>>(
    {},
  );
  const [touched, setTouched] = useState<
    Record<string, boolean>
  >({});
  const [countryOptions, setCountryOptions] = useState<string[]>(
    () => [...DEFAULT_COUNTRY_OPTIONS],
  );

  useEffect(() => {
    if (!isEdit) {
      setCountryOptions([...DEFAULT_COUNTRY_OPTIONS]);
    }
  }, [isEdit, id]);

  useEffect(() => {
    if (isEdit && id) {
      fetchVendorById(id).then((v) => {
        if (v) {
          const country = (v.country ?? "").trim();
          if (country) {
            setCountryOptions((prev) => {
              if (
                prev.some(
                  (c) =>
                    c.toLowerCase() === country.toLowerCase(),
                )
              ) {
                return prev;
              }
              return [...prev, country];
            });
          }
          setForm({
            name: v.name,
            code: v.code,
            category: v.category,
            contactName: v.contact_name ?? "",
            contactEmail: v.contact_email ?? "",
            phone: v.phone ?? "",
            address: v.address ?? "",
            country: v.country ?? "",
            status: v.status,
          });
        } else {
          toast.error("Vendor not found. It may have been deleted.");
        }
      });
    } else if (!isEdit) {
      setTimeout(() => nameRef.current?.focus(), 100);
    }
  }, [id, isEdit]);

  const validateField = (key: string, value: string) => {
    if (key === "name" && !value.trim())
      return "Vendor name is required";
    if (key === "code" && !value.trim())
      return "Vendor code is required";
    if (key === "contactEmail" && !value.trim())
      return "Contact email is required";
    if (
      key === "contactEmail" &&
      value.trim() &&
      !/\S+@\S+\.\S+/.test(value)
    )
      return "Invalid email format";
    return "";
  };

  const handleChange = (key: string, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (touched[key]) {
      const err = validateField(key, value);
      setErrors((prev) =>
        err
          ? { ...prev, [key]: err }
          : (() => {
              const n = { ...prev };
              delete n[key];
              return n;
            })(),
      );
    }
  };

  const handleBlur = (key: string) => {
    setTouched((prev) => ({ ...prev, [key]: true }));
    const err = validateField(key, (form as any)[key]);
    setErrors((prev) =>
      err
        ? { ...prev, [key]: err }
        : (() => {
            const n = { ...prev };
            delete n[key];
            return n;
          })(),
    );
  };

  const handleCountryChange = (country: string) => {
    const trimmed = country.trim();
    handleChange("country", trimmed);
    if (!trimmed) return;
    setCountryOptions((prev) => {
      if (
        prev.some(
          (c) => c.toLowerCase() === trimmed.toLowerCase(),
        )
      ) {
        return prev;
      }
      return [...prev, trimmed];
    });
  };

  const handleSave = async () => {
    const allTouched: Record<string, boolean> = {};
    const allErrors: Record<string, string> = {};
    ["name", "code", "contactEmail"].forEach((k) => {
      allTouched[k] = true;
      const err = validateField(k, (form as any)[k]);
      if (err) allErrors[k] = err;
    });
    setTouched((prev) => ({ ...prev, ...allTouched }));
    setErrors(allErrors);

    if (Object.keys(allErrors).length > 0) {
      toast.error(
        "Please fix the highlighted errors before saving.",
      );
      return;
    }

    setSaving(true);
    try {
      if (isEdit) {
        await updateVendor(id!, {
          name: form.name,
          code: form.code,
          category: form.category,
          contact_name: form.contactName,
          contact_email: form.contactEmail,
          phone: form.phone,
          address: form.address,
          country: form.country,
          status: form.status,
        });
        toast.success("Vendor updated successfully");
      } else {
        await createVendor({
          name: form.name,
          code: form.code,
          category: form.category,
          contact_name: form.contactName,
          contact_email: form.contactEmail,
          phone: form.phone,
          address: form.address,
          country: form.country,
          status: form.status,
        });
        toast.success("Vendor created successfully");
      }
      navigate("/vendors");
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "An error occurred while saving.";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const completedFields = Object.entries(form).filter(
    ([_, v]) => v.trim() !== "",
  ).length;
  const totalFields = Object.keys(form).length;

  return (
    <div>
      <Breadcrumbs
        items={[
          { label: "Vendors", path: "/vendors" },
          { label: isEdit ? "Edit Vendor" : "Add Vendor" },
        ]}
      />
      <PageHeader
        title={isEdit ? "Edit Vendor" : "Add New Vendor"}
        subtitle={
          isEdit
            ? "Update vendor information"
            : "Register a new vendor in the system"
        }
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              onClick={() => navigate("/vendors")}
            >
              <ArrowLeft className="w-4 h-4" /> Back
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? (
                <motion.div
                  animate={{ rotate: 360 }}
                  transition={{
                    duration: 1,
                    repeat: Infinity,
                    ease: "linear",
                  }}
                  className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full"
                />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {isEdit ? "Save Changes" : "Create Vendor"}
            </Button>
          </div>
        }
      />

      <div className="flex max-w-5xl flex-col gap-6 lg:h-[calc(100dvh-13rem)] lg:min-h-0 lg:flex-row lg:items-stretch">
        {/* Left sidebar — fixed width; does not scroll with form */}
        <aside className="w-full shrink-0 space-y-4 lg:w-64 lg:max-w-[16rem]">
          <Card className="p-4">
              <p
                className="text-muted-foreground mb-2"
                style={{
                  fontSize: "0.6875rem",
                  fontWeight: 500,
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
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
                  style={{ fontSize: "0.75rem" }}
                >
                  {completedFields}/{totalFields}
                </span>
              </div>
          </Card>

          <Card className="p-4">
              <p
                className="text-muted-foreground mb-3"
                style={{
                  fontSize: "0.6875rem",
                  fontWeight: 500,
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
                }}
              >
                Sections
              </p>
              <div className="space-y-1">
                {[
                  {
                    label: "Company",
                    done: !!(form.name && form.code),
                  },
                  {
                    label: "Contact",
                    done: !!(
                      form.contactName && form.contactEmail
                    ),
                  },
                  { label: "Location", done: !!form.country },
                ].map((s) => (
                  <div
                    key={s.label}
                    className="flex items-center gap-2 py-1.5"
                  >
                    <div
                      className={`w-4 h-4 rounded-full flex items-center justify-center ${s.done ? "bg-emerald-100 dark:bg-emerald-900/30" : "bg-muted"}`}
                    >
                      {s.done && (
                        <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                      )}
                    </div>
                    <span
                      className={`${s.done ? "text-foreground" : "text-muted-foreground"}`}
                      style={{ fontSize: "0.8125rem" }}
                    >
                      {s.label}
                    </span>
                  </div>
                ))}
              </div>
          </Card>
        </aside>

        {/* Right — form only (scrolls on large screens) */}
        <div className="flex min-h-0 flex-1 flex-col space-y-5 lg:overflow-y-auto lg:overscroll-contain lg:pr-1 [scrollbar-gutter:stable]">
          {/* Company Information */}
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05 }}
          >
            <Card className="p-5">
              <div className="flex items-center gap-2 mb-4">
                <div className="p-1.5 rounded-lg bg-primary/10">
                  <Building2 className="w-4 h-4 text-primary" />
                </div>
                <h3
                  className="text-foreground"
                  style={{
                    fontSize: "0.875rem",
                    fontWeight: 600,
                  }}
                >
                  Company Information
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label="Vendor Name"
                  required
                  error={errors.name}
                  icon={<Building2 className="w-3.5 h-3.5" />}
                >
                  <input
                    ref={nameRef}
                    type="text"
                    value={form.name}
                    disabled={!!isEdit}
                    onChange={(e) =>
                      handleChange("name", e.target.value)
                    }
                    onBlur={() => handleBlur("name")}
                    placeholder="e.g. Cargill Inc."
                    className={`${inputClass(!!errors.name)} disabled:opacity-60 disabled:cursor-not-allowed`}
                    style={{ fontSize: "0.8125rem" }}
                  />
                </FormField>
                <FormField
                  label="Vendor Code"
                  required
                  error={errors.code}
                  hint="Unique identifier for this vendor"
                  icon={<Hash className="w-3.5 h-3.5" />}
                >
                  <input
                    type="text"
                    value={form.code}
                    disabled={!!isEdit}
                    onChange={(e) =>
                      handleChange("code", e.target.value)
                    }
                    onBlur={() => handleBlur("code")}
                    placeholder="e.g. CARG-001"
                    className={`${inputClass(!!errors.code)} disabled:opacity-60 disabled:cursor-not-allowed`}
                    style={{ fontSize: "0.8125rem" }}
                  />
                </FormField>
                <FormField
                  label="Category"
                  icon={<Tag className="w-3.5 h-3.5" />}
                >
                  <CategoryCombobox
                    value={form.category}
                    onChange={(e) =>
                      handleChange("category", e)
                    }
                    options={CATEGORY_OPTIONS}
                  />
                </FormField>
                <FormField label="Status">
                  <select
                    value={form.status}
                    onChange={(e) =>
                      handleChange("status", e.target.value)
                    }
                    className={selectClass}
                    style={{ fontSize: "0.8125rem" }}
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </FormField>
              </div>
            </Card>
          </motion.div>

          {/* Contact Details */}
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
          >
            <Card className="p-5">
              <div className="flex items-center gap-2 mb-4">
                <div className="p-1.5 rounded-lg bg-indigo-500/10">
                  <User className="w-4 h-4 text-indigo-500" />
                </div>
                <h3
                  className="text-foreground"
                  style={{
                    fontSize: "0.875rem",
                    fontWeight: 600,
                  }}
                >
                  Contact Details
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label="Contact Name"
                  icon={<User className="w-3.5 h-3.5" />}
                >
                  <input
                    type="text"
                    value={form.contactName}
                    onChange={(e) =>
                      handleChange(
                        "contactName",
                        e.target.value,
                      )
                    }
                    placeholder="Primary contact full name"
                    className={inputClass(false)}
                    style={{ fontSize: "0.8125rem" }}
                  />
                </FormField>
                <FormField
                  label="Contact Email"
                  required
                  error={errors.contactEmail}
                  icon={<Mail className="w-3.5 h-3.5" />}
                >
                  <input
                    type="email"
                    value={form.contactEmail}
                    onChange={(e) =>
                      handleChange(
                        "contactEmail",
                        e.target.value,
                      )
                    }
                    onBlur={() => handleBlur("contactEmail")}
                    placeholder="contact@company.com"
                    className={inputClass(
                      !!errors.contactEmail,
                    )}
                    style={{ fontSize: "0.8125rem" }}
                  />
                </FormField>
                <FormField
                  label="Phone"
                  icon={<Phone className="w-3.5 h-3.5" />}
                >
                  <input
                    type="tel"
                    value={form.phone}
                    onChange={(e) =>
                      handleChange("phone", e.target.value)
                    }
                    placeholder="+1 (555) 000-0000"
                    className={inputClass(false)}
                    style={{ fontSize: "0.8125rem" }}
                  />
                </FormField>
              </div>
            </Card>
          </motion.div>

          {/* Location */}
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
          >
            <Card className="p-5">
              <div className="flex items-center gap-2 mb-4">
                <div className="p-1.5 rounded-lg bg-teal-500/10">
                  <MapPin className="w-4 h-4 text-teal-500" />
                </div>
                <h3
                  className="text-foreground"
                  style={{
                    fontSize: "0.875rem",
                    fontWeight: 600,
                  }}
                >
                  Location
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormField
                  label="Address"
                  icon={<MapPin className="w-3.5 h-3.5" />}
                >
                  <input
                    type="text"
                    value={form.address}
                    onChange={(e) =>
                      handleChange("address", e.target.value)
                    }
                    placeholder="Full business address"
                    className={inputClass(false)}
                    style={{ fontSize: "0.8125rem" }}
                  />
                </FormField>
                <FormField
                  label="Country"
                  icon={<Globe className="w-3.5 h-3.5" />}
                >
                  <CountryCombobox
                    value={form.country}
                    onChange={handleCountryChange}
                    options={countryOptions}
                  />
                </FormField>
              </div>
            </Card>
          </motion.div>

          {/* Bottom Actions */}
          <div className="flex items-center justify-between pt-2 pb-6">
            <Button
              variant="ghost"
              onClick={() => navigate("/vendors")}
            >
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saving}>
              {saving ? (
                <motion.div
                  animate={{ rotate: 360 }}
                  transition={{
                    duration: 1,
                    repeat: Infinity,
                    ease: "linear",
                  }}
                  className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full"
                />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {isEdit ? "Save Changes" : "Create Vendor"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}