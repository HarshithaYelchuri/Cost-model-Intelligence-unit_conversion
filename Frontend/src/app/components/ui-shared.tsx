import React, {
  ReactNode,
  useState,
  useEffect,
  useRef,
} from "react";
import {
  ChevronRight,
  TrendingUp,
  TrendingDown,
  ChevronDown,
  ChevronUp,
  LayoutGrid,
  List,
  Filter,
  X,
  ChevronLeft as ChevronLeftIcon,
  Download,
  MoreVertical,
  Search,
} from "lucide-react";
import { NavLink } from "react-router";
import { motion, AnimatePresence } from "motion/react";

// --- Status Badge ---
interface BadgeProps {
  status: string;
  variant?: "default" | "ai";
}

const statusColors: Record<string, string> = {
  Active:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800",
  /** Agent pipeline finished (contract list); matches Active pill styling. */
  Done:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800",
  Inactive: "bg-muted text-muted-foreground border-border",
  Pending:
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800",
  "Pending Review":
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800",
  "Pending Validation":
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800",
  Expired: "bg-muted text-text-muted border-border",
  "Under Negotiation":
    "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-400 dark:border-blue-800",
  "On Hold":
    "bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-900/25 dark:text-rose-200 dark:border-rose-800",
  "System Processing":
    "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-900/30 dark:text-purple-400 dark:border-purple-800",
  "AI Processing":
    "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-900/30 dark:text-purple-400 dark:border-purple-800",
  Superseded: "bg-muted text-muted-foreground border-border",
  Approved:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800",
  Draft: "bg-muted text-muted-foreground border-border",
  Validated:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800",
  VALIDATED:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800",
  UPLOADED: "bg-muted text-muted-foreground border-border",
  EXTRACTED:
    "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-400 dark:border-blue-800",
  PENDING:
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800",
  PENDING_REVIEW:
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800",
  APPROVED:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800",
  Rejected:
    "bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800",
  Passed:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800",
  Failed:
    "bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800",
  "In Progress":
    "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-400 dark:border-blue-800",
  Discontinued: "bg-muted text-text-muted border-border",
  Available:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800",
  Limited:
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800",
  Unavailable:
    "bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800",
  Match:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800",
  Variance:
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800",
  Discrepancy:
    "bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800",
  Verified:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800",
  "Needs Review":
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800",
  Disputed:
    "bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800",
  Pass: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800",
  Fail: "bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800",
  Warning:
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800",
  Linked:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800",
  "Created New":
    "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/30 dark:text-blue-400 dark:border-blue-800",
  Ignored: "bg-muted text-muted-foreground border-border",
};

/** Cost model pipeline statuses: show Title Case in the badge. */
const COST_MODEL_PIPELINE_LABEL: Record<string, string> = {
  PENDING: "Pending",
  PENDING_REVIEW: "Pending",
  VALIDATED: "Validated",
  EXTRACTED: "Extracted",
  UPLOADED: "Uploaded",
  APPROVED: "Approved",
};

export function StatusBadge({ status }: BadgeProps) {
  const colors =
    statusColors[status] ||
    "bg-muted text-muted-foreground border-border";
  const label = COST_MODEL_PIPELINE_LABEL[status] ?? status;
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded-full border ${colors}`}
      style={{ fontSize: "0.6875rem", fontWeight: 500 }}
    >
      {label}
    </span>
  );
}

// --- AI Confidence Badge ---
export function ConfidenceBadge({ value }: { value: number }) {
  const color =
    value >= 80
      ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-400 dark:border-emerald-800"
      : value >= 60
        ? "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/30 dark:text-amber-400 dark:border-amber-800"
        : "bg-red-50 text-red-700 border-red-200 dark:bg-red-900/30 dark:text-red-400 dark:border-red-800";
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border ${color}`}
      style={{ fontSize: "0.6875rem", fontWeight: 500 }}
    >
      <span className="w-1.5 h-1.5 rounded-full bg-current opacity-60" />
      {value}%
    </span>
  );
}

// --- KPI Card ---
interface KPICardProps {
  label: string;
  value: string;
  change: number;
  changeLabel: string;
  icon: ReactNode;
}

export function KPICard({
  label,
  value,
  change,
  changeLabel,
  icon,
}: KPICardProps) {
  const isPositive = change >= 0;
  return (
    <motion.div
      whileHover={{
        y: -2,
        boxShadow: "0 8px 24px rgba(0,0,0,0.08)",
      }}
      transition={{ duration: 0.2 }}
      className="bg-card rounded-xl border border-border p-5 hover:shadow-lg transition-all"
    >
      <div className="flex items-start justify-between">
        <div>
          <p
            className="text-muted-foreground"
            style={{ fontSize: "0.8125rem" }}
          >
            {label}
          </p>
          <p
            className="text-foreground mt-1"
            style={{
              fontSize: "1.75rem",
              fontWeight: 600,
              letterSpacing: "-0.025em",
              lineHeight: 1.2,
            }}
          >
            {value}
          </p>
        </div>
        <div className="p-2 rounded-lg bg-muted border border-border text-primary">
          {icon}
        </div>
      </div>
      <div className="flex items-center gap-1.5 mt-3">
        {isPositive ? (
          <TrendingUp className="w-3.5 h-3.5 text-success" />
        ) : (
          <TrendingDown className="w-3.5 h-3.5 text-danger" />
        )}
        <span
          className={
            isPositive ? "text-success" : "text-danger"
          }
          style={{ fontSize: "0.75rem", fontWeight: 500 }}
        >
          {isPositive ? "+" : ""}
          {change}%
        </span>
        <span
          className="text-muted-foreground"
          style={{ fontSize: "0.75rem" }}
        >
          {changeLabel}
        </span>
      </div>
    </motion.div>
  );
}

// --- Breadcrumbs ---
interface BreadcrumbItem {
  label: string;
  path?: string;
}

export function Breadcrumbs({
  items,
}: {
  items: BreadcrumbItem[];
}) {
  return (
    <nav className="inline-flex items-center gap-1.5 mb-2 bg-white dark:bg-[#1F2937] px-3 py-2 rounded-lg border border-[#F1F5F9] dark:border-[#374151]">
      {items.map((item, i) => (
        <span key={i} className="flex items-center gap-1.5">
          {i > 0 && (
            <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8]" />
          )}
          {item.path ? (
            <NavLink
              to={item.path}
              className="text-[#4DAEC9]/70 hover:text-[#4DAEC9] transition-colors"
              style={{ fontSize: "0.8125rem" }}
            >
              {item.label}
            </NavLink>
          ) : (
            <span
              className="text-[#4DAEC9]"
              style={{ fontSize: "0.8125rem", fontWeight: 600 }}
            >
              {item.label}
            </span>
          )}
        </span>
      ))}
    </nav>
  );
}

// --- Page Header ---
interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  /** Inline content immediately after the title on the same line (e.g. status text). */
  titleAddon?: ReactNode;
}

export function PageHeader({
  title,
  subtitle,
  actions,
  titleAddon,
}: PageHeaderProps) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between mb-6">
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-3 min-w-0">
          <h1
            className="text-foreground tracking-tight"
            style={{ fontSize: "1.25rem", fontWeight: 600 }}
          >
            {title}
          </h1>
          {titleAddon}
        </div>
        {subtitle ? (
          <p
            className="text-muted-foreground mt-1"
            style={{ fontSize: "0.8125rem" }}
          >
            {subtitle}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {actions}
        </div>
      ) : null}
    </div>
  );
}

// --- Data Table with Sorting ---
interface Column<T> {
  key: string;
  label: string;
  render?: (item: T) => ReactNode;
  sortable?: boolean;
  width?: string;
}

interface DataTableProps<T> {
  columns: Column<T>[];
  data: T[];
  onRowClick?: (item: T) => void;
  emptyMessage?: string;
  pageSize?: number;
  /** Server-side pagination: total count from API */
  totalCount?: number;
  /** Server-side pagination: current page (1-based) */
  currentPage?: number;
  /** Server-side pagination: called when user changes page */
  onPageChange?: (page: number) => void;
  /** Server-side sort: called when user clicks sortable column (key, order) */
  onSort?: (sortBy: string, sortOrder: "asc" | "desc") => void;
  /** Server-side sort: current sort key for display */
  sortKey?: string | null;
  /** Server-side sort: current sort order for display */
  sortOrder?: "asc" | "desc";
  /** Optional stable DOM id per row (e.g. for deep-link scroll targets). */
  rowDomId?: (row: T) => string | undefined;
  /** Extra row classes (e.g. highlight ring for deep-linked row). */
  rowClassName?: (row: T) => string | undefined;
}

export function DataTable<T extends Record<string, any>>({
  columns,
  data,
  onRowClick,
  rowDomId,
  rowClassName,
  emptyMessage = "No data available",
  pageSize = 0,
  totalCount,
  currentPage: controlledPage,
  onPageChange,
  onSort,
  sortKey: controlledSortKey,
  sortOrder: controlledSortOrder,
}: DataTableProps<T>) {
  const [internalSortKey, setInternalSortKey] = useState<string | null>(null);
  const [internalSortDir, setInternalSortDir] = useState<"asc" | "desc">("asc");
  const [internalPage, setInternalPage] = useState(1);

  const isServerSide = totalCount != null && controlledPage != null && onPageChange != null;
  const currentPage = isServerSide ? controlledPage : internalPage;
  const handlePageChange = isServerSide ? (page: number) => onPageChange(page) : (page: number) => setInternalPage(page);
  const sortKey = onSort && controlledSortKey !== undefined ? controlledSortKey : internalSortKey;
  const sortDir = onSort && controlledSortOrder !== undefined ? controlledSortOrder : internalSortDir;

  const handleSort = (key: string) => {
    if (onSort) {
      const nextDir = sortKey === key && sortDir === "asc" ? "desc" : "asc";
      setInternalSortKey(key);
      setInternalSortDir(nextDir);
      onSort(key, nextDir);
    } else {
      if (internalSortKey === key) {
        setInternalSortDir((d) => (d === "asc" ? "desc" : "asc"));
      } else {
        setInternalSortKey(key);
        setInternalSortDir("asc");
      }
    }
  };

  const sortedData = sortKey && !isServerSide
    ? [...data].sort((a, b) => {
        const aVal = a[sortKey];
        const bVal = b[sortKey];
        if (aVal == null) return 1;
        if (bVal == null) return -1;
        const cmp =
          typeof aVal === "string"
            ? aVal.localeCompare(bVal)
            : (aVal as number) - (bVal as number);
        return sortDir === "asc" ? cmp : -cmp;
      })
    : data;

  // Pagination
  const usePagination = pageSize > 0 || isServerSide;
  const totalPages = isServerSide && totalCount != null
    ? Math.max(1, Math.ceil(totalCount / (pageSize || 1)))
    : pageSize > 0
      ? Math.ceil(sortedData.length / pageSize)
      : 1;
  const paginatedData = isServerSide
    ? data
    : usePagination && pageSize > 0
      ? sortedData.slice(
          (currentPage - 1) * pageSize,
          currentPage * pageSize,
        )
      : sortedData;

  // Reset to page 1 when data changes (client-side only)
  useEffect(() => {
    if (!isServerSide) setInternalPage(1);
  }, [data.length, isServerSide]);

  // Generate page numbers with ellipsis
  const getPageNumbers = (): (number | "...")[] => {
    if (totalPages <= 7)
      return Array.from(
        { length: totalPages },
        (_, i) => i + 1,
      );
    const pages: (number | "...")[] = [1];
    if (currentPage > 3) pages.push("...");
    for (
      let i = Math.max(2, currentPage - 1);
      i <= Math.min(totalPages - 1, currentPage + 1);
      i++
    ) {
      pages.push(i);
    }
    if (currentPage < totalPages - 2) pages.push("...");
    pages.push(totalPages);
    return pages;
  };

  return (
    <div className="overflow-visible">
      <div className="overflow-x-auto bg-card rounded-lg border border-border">
        <table className="w-full">
          <thead>
            <tr className="border-b border-border bg-muted/30">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`text-left px-5 py-3.5 ${col.sortable ? "cursor-pointer select-none hover:bg-muted/50" : ""}`}
                  style={{ width: col.width }}
                  onClick={() =>
                    col.sortable && handleSort(col.key)
                  }
                >
                  <div
                    className="flex items-center gap-1.5 text-muted-foreground"
                    style={{
                      fontSize: "0.6875rem",
                      fontWeight: 600,
                      textTransform: "uppercase",
                      letterSpacing: "0.06em",
                    }}
                  >
                    {col.label}
                    {col.sortable &&
                      (sortKey === col.key ? (
                        sortDir === "asc" ? (
                          <ChevronUp className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )
                      ) : null)}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {paginatedData.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-5 py-12 text-center text-muted-foreground"
                  style={{ fontSize: "0.875rem" }}
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              paginatedData.map((item, i) => (
                <motion.tr
                  key={item.id || i}
                  id={rowDomId?.(item)}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{
                    delay: i * 0.02,
                    duration: 0.2,
                  }}
                  className={`border-b border-border/60 last:border-0 hover:bg-muted/40 transition-colors group ${onRowClick ? "cursor-pointer" : ""} ${rowClassName?.(item) ?? ""}`}
                  onClick={() => onRowClick?.(item)}
                >
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className="px-5 py-4 text-foreground"
                      style={{ fontSize: "0.8125rem" }}
                    >
                      {col.render
                        ? col.render(item)
                        : item[col.key]}
                    </td>
                  ))}
                </motion.tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      {usePagination && totalPages > 1 && (
        <div className="px-5 py-3 border-t border-border flex items-center justify-between">
          <p
            className="text-muted-foreground"
            style={{ fontSize: "0.75rem" }}
          >
            Showing {(currentPage - 1) * (pageSize || 0) + 1}–
            {Math.min(
              currentPage * (pageSize || 0),
              isServerSide ? totalCount ?? 0 : sortedData.length,
            )}{" "}
            of {isServerSide ? totalCount : sortedData.length}
          </p>
          <div className="flex items-center gap-1">
            <button
              onClick={() => handlePageChange(Math.max(1, currentPage - 1))}
              disabled={currentPage === 1}
              className="p-1.5 rounded-lg hover:bg-border disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronLeftIcon className="w-4 h-4 text-muted-foreground" />
            </button>
            {getPageNumbers().map((page, i) =>
              page === "..." ? (
                <span
                  key={`ellipsis-${i}`}
                  className="px-2 text-muted-foreground"
                  style={{ fontSize: "0.75rem" }}
                >
                  ...
                </span>
              ) : (
                <button
                  key={page}
                  onClick={() => handlePageChange(page)}
                  className={`min-w-[32px] h-8 rounded-lg transition-all ${
                    currentPage === page
                      ? "bg-primary text-primary-foreground shadow-sm shadow-primary/20"
                      : "text-muted-foreground hover:bg-border"
                  }`}
                  style={{
                    fontSize: "0.75rem",
                    fontWeight:
                      currentPage === page ? 600 : 400,
                  }}
                >
                  {page}
                </button>
              ),
            )}
            <button
              onClick={() => handlePageChange(Math.min(totalPages, currentPage + 1))}
              disabled={currentPage === totalPages}
              className="p-1.5 rounded-lg hover:bg-border disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronRight className="w-4 h-4 text-muted-foreground" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// --- View Mode Toggle ---
export function ViewToggle({
  mode,
  onChange,
}: {
  mode: "list" | "card";
  onChange: (m: "list" | "card") => void;
}) {
  return (
    <div className="flex items-center bg-muted rounded-lg p-0.5">
      <button
        onClick={() => onChange("list")}
        className={`p-1.5 rounded-md transition-all ${mode === "list" ? "bg-card shadow-sm text-primary" : "text-muted-foreground hover:text-foreground"}`}
        title="List View"
      >
        <List className="w-4 h-4" />
      </button>
      <button
        onClick={() => onChange("card")}
        className={`p-1.5 rounded-md transition-all ${mode === "card" ? "bg-card shadow-sm text-primary" : "text-muted-foreground hover:text-foreground"}`}
        title="Card View"
      >
        <LayoutGrid className="w-4 h-4" />
      </button>
    </div>
  );
}

// --- Buttons ---
interface ButtonProps {
  children: ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  /** Native button type; default `button` so forms do not accidentally submit. */
  buttonType?: "button" | "submit" | "reset";
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  /** Native tooltip (useful when disabled to explain why). */
  title?: string;
}

export function Button({
  children,
  variant = "primary",
  size = "md",
  buttonType = "button",
  onClick,
  disabled,
  className = "",
  title,
}: ButtonProps) {
  const base =
    "inline-flex items-center justify-center gap-2 rounded-lg transition-all font-medium disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.97]";
  const variants = {
    primary:
      "bg-primary text-primary-foreground hover:bg-primary-dark shadow-sm",
    secondary:
      "bg-card text-foreground border border-border hover:bg-muted active:bg-border",
    ghost:
      "text-muted-foreground hover:bg-muted active:bg-border",
    danger:
      "bg-destructive text-white hover:bg-destructive/90 shadow-sm",
  };
  const sizes = {
    sm: "px-3 py-1.5 text-xs",
    md: "px-4 py-2 text-sm",
    lg: "px-5 py-2.5 text-sm",
  };
  return (
    <button
      type={buttonType}
      className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
      onClick={onClick}
      disabled={disabled}
      title={title}
    >
      {children}
    </button>
  );
}

// --- Search/Filter Bar ---
interface FilterBarProps {
  searchValue: string;
  onSearchChange: (v: string) => void;
  placeholder?: string;
  filters?: ReactNode;
  rightContent?: ReactNode;
  totalCount?: number;
  filteredCount?: number;
  entityName?: string;
  activeFilters?: { label: string; value: string; onClear: () => void }[];
  onClearAll?: () => void;
}

export function FilterBar({
  searchValue,
  onSearchChange,
  placeholder = "Search...",
  filters,
  rightContent,
  totalCount,
  filteredCount,
  entityName = "results",
  activeFilters,
  onClearAll,
}: FilterBarProps) {
  const [showFilters, setShowFilters] = useState(false);
  const [searchExpanded, setSearchExpanded] = useState(false);
  const hasActiveFilters = showFilters;
  const inputRef = useRef<HTMLInputElement>(null);
  const filterButtonRef = useRef<HTMLButtonElement>(null);
  const filterPanelRef = useRef<HTMLDivElement>(null);

  // Auto-expand when there's search value
  useEffect(() => {
    if (searchValue) {
      setSearchExpanded(true);
    }
  }, [searchValue]);

  // Focus input when expanded
  useEffect(() => {
    if (searchExpanded && inputRef.current) {
      inputRef.current.focus();
    }
  }, [searchExpanded]);

  // Close filters when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        filterButtonRef.current &&
        filterPanelRef.current &&
        !filterButtonRef.current.contains(e.target as Node) &&
        !filterPanelRef.current.contains(e.target as Node)
      ) {
        setShowFilters(false);
      }
    };
    if (showFilters) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [showFilters]);

  return (
    <div className="mb-2">
      {/* Count + Search/Filters Row */}
      <div className="flex items-center justify-between gap-3 mb-2">
        {/* Result Count */}
        {totalCount !== undefined && (
          <p
            className="text-muted-foreground/70"
            style={{ fontSize: "0.8125rem" }}
          >
            Showing{" "}
            <span
              className="text-foreground/70"
              style={{ fontWeight: 600 }}
            >
              {filteredCount ?? totalCount}
            </span>{" "}
            of{" "}
            <span
              className="text-foreground/70"
              style={{ fontWeight: 600 }}
            >
              {totalCount}
            </span>{" "}
            {entityName}
          </p>
        )}

        {/* Search + Filters + Right Content */}
        <div className="flex items-center gap-2 ml-auto">
          {/* Collapsible Search */}
          <div className="flex items-center">
            <AnimatePresence mode="wait">
              {searchExpanded ? (
                <motion.div
                  key="search-expanded"
                  initial={{ width: 0, opacity: 0 }}
                  animate={{ width: 280, opacity: 1 }}
                  exit={{ width: 0, opacity: 0 }}
                  transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                  className="overflow-hidden"
                >
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
                    <input
                      ref={inputRef}
                      type="text"
                      value={searchValue}
                      onChange={(e) => onSearchChange(e.target.value)}
                      onBlur={() => {
                        if (!searchValue) setSearchExpanded(false);
                      }}
                      placeholder={placeholder}
                      className="w-full pl-9 pr-3 h-9 bg-card border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
                      style={{ fontSize: "0.8125rem" }}
                    />
                  </div>
                </motion.div>
              ) : (
                <motion.button
                  key="search-collapsed"
                  initial={{ scale: 0.9, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.9, opacity: 0 }}
                  transition={{ duration: 0.15 }}
                  onClick={() => setSearchExpanded(true)}
                  className="flex items-center gap-2 px-3 h-9 bg-card hover:bg-muted border border-border rounded-lg text-muted-foreground hover:text-foreground transition-all"
                >
                  <Search className="w-4 h-4" />
                </motion.button>
              )}
            </AnimatePresence>
          </div>

          {/* Filter Button */}
          {filters && (
            <div className="relative">
              <button
                ref={filterButtonRef}
                onClick={() => setShowFilters(!showFilters)}
                className={`flex items-center gap-2 px-3 h-9 bg-card border rounded-lg transition-all ${
                  showFilters
                    ? "border-primary text-primary shadow-sm"
                    : "border-border text-muted-foreground hover:text-foreground hover:bg-muted"
                }`}
              >
                <Filter className="w-4 h-4" />
                <span style={{ fontSize: "0.8125rem", fontWeight: 500 }}>
                  Filter
                </span>
                {activeFilters && activeFilters.length > 0 && (
                  <span className="flex items-center justify-center w-5 h-5 rounded-full bg-primary text-primary-foreground text-xs font-semibold">
                    {activeFilters.length}
                  </span>
                )}
              </button>

              {/* Filter Dropdown Panel */}
              {showFilters && (
                <>
                  <div className="fixed inset-0 z-[45]" onClick={() => setShowFilters(false)} />
                  <motion.div
                    ref={filterPanelRef}
                    initial={{ opacity: 0, y: -8, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -8, scale: 0.96 }}
                    transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute right-0 top-full mt-2 z-50 bg-card border border-border rounded-lg shadow-xl min-w-[320px] max-w-[420px]"
                  >
                    {/* Filter Controls */}
                    <div className="p-3 max-h-[400px] overflow-y-auto">
                      <div className="flex flex-col gap-2.5">
                        {filters}
                      </div>
                    </div>
                  </motion.div>
                </>
              )}
            </div>
          )}

          {/* Right Content */}
          {rightContent}
        </div>
      </div>

      {/* Active Filters Row - Below FilterBar */}
      {activeFilters && activeFilters.length > 0 && (
        <motion.div
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          className="flex items-center gap-2 mb-2"
        >
          <span className="text-muted-foreground shrink-0" style={{ fontSize: "0.75rem", fontWeight: 500 }}>
            Filters:
          </span>
          <div className="flex items-center gap-1.5 flex-wrap">
            {activeFilters.map((filter, idx) => (
              <motion.div
                key={idx}
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.9 }}
                className="inline-flex items-center gap-1.5 px-2 py-1 bg-primary/10 border border-primary/20 rounded-md text-primary"
                style={{ fontSize: "0.75rem" }}
              >
                <span style={{ fontWeight: 500 }}>{filter.label}:</span>
                <span>{filter.value}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    filter.onClear();
                  }}
                  className="ml-0.5 p-0.5 hover:bg-primary/20 rounded transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              </motion.div>
            ))}
            {onClearAll && activeFilters.length > 1 && (
              <button
                onClick={onClearAll}
                className="text-muted-foreground hover:text-foreground transition-colors shrink-0"
                style={{ fontSize: "0.75rem", fontWeight: 500 }}
              >
                Clear All
              </button>
            )}
          </div>
        </motion.div>
      )}
    </div>
  );
}

// --- Select Dropdown ---
interface SelectOption {
  value: string;
  label: string;
}

export function Select({
  options,
  value,
  onChange,
  placeholder = "Select...",
  /** When true, only listed options appear (no empty “All …” row). */
  hidePlaceholderOption = false,
}: {
  options: SelectOption[];
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  hidePlaceholderOption?: boolean;
}) {
  return (
    <div className="relative w-full">
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full appearance-none bg-card border border-border rounded-lg px-3 py-2 pr-9 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
        style={{ fontSize: "0.8125rem" }}
      >
        {!hidePlaceholderOption && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
    </div>
  );
}

// --- Multi Select Dropdown with Checkboxes ---
export function MultiSelect({
  options,
  value,
  onChange,
  placeholder = "Select...",
}: {
  options: SelectOption[];
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
}) {
  const [isOpen, setIsOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const dropdownRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () =>
      document.removeEventListener(
        "mousedown",
        handleClickOutside,
      );
  }, []);

  // Position dropdown when opened
  React.useEffect(() => {
    if (isOpen && containerRef.current && dropdownRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const dropdown = dropdownRef.current;

      // Position below the button
      dropdown.style.top = `${rect.bottom + window.scrollY + 4}px`;
      dropdown.style.left = `${rect.left + window.scrollX}px`;
      dropdown.style.width = `${rect.width}px`;
    }
  }, [isOpen]);

  const handleToggle = (optionValue: string) => {
    if (value.includes(optionValue)) {
      onChange(value.filter((v) => v !== optionValue));
    } else {
      onChange([...value, optionValue]);
    }
  };

  const handleSelectAll = () => {
    if (value.length === options.length) {
      onChange([]);
    } else {
      onChange(options.map((o) => o.value));
    }
  };

  const displayText =
    value.length === 0
      ? placeholder
      : value.length === 1
        ? options.find((o) => o.value === value[0])?.label ||
          placeholder
        : `${value.length} selected`;

  return (
    <>
      <div className="relative w-full" ref={containerRef}>
        <button
          type="button"
          onClick={() => setIsOpen(!isOpen)}
          className="w-full appearance-none bg-card border border-border rounded-lg px-3 py-2 pr-9 text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary text-left"
          style={{ fontSize: "0.8125rem" }}
        >
          {displayText}
        </button>
        <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
      </div>

      {isOpen && (
        <div
          ref={dropdownRef}
          className="fixed z-[100] bg-card border border-border rounded-lg shadow-lg max-h-80 overflow-auto"
          style={{ minWidth: "200px" }}
        >
          {/* Header */}
          <div className="px-3 py-2 border-b border-border bg-muted/30 sticky top-0 z-10">
            <span
              className="text-muted-foreground"
              style={{
                fontSize: "0.6875rem",
                fontWeight: 600,
                letterSpacing: "0.05em",
              }}
            >
              SELECT VENDORS
            </span>
          </div>

          {/* Select All */}
          <div
            className="px-3 py-2 hover:bg-muted cursor-pointer border-b border-border"
            onClick={handleSelectAll}
          >
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={
                  value.length === options.length &&
                  options.length > 0
                }
                onChange={handleSelectAll}
                className="w-3.5 h-3.5 rounded border-border text-primary focus:ring-primary/20"
                onClick={(e) => e.stopPropagation()}
              />
              <span
                className="text-foreground"
                style={{
                  fontSize: "0.8125rem",
                  fontWeight: 500,
                }}
              >
                Select All
              </span>
            </div>
          </div>

          {/* Options */}
          {options.map((option) => (
            <div
              key={option.value}
              className="px-3 py-2 hover:bg-muted cursor-pointer"
              onClick={() => handleToggle(option.value)}
            >
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={value.includes(option.value)}
                  onChange={() => handleToggle(option.value)}
                  className="w-3.5 h-3.5 rounded border-border text-primary focus:ring-primary/20"
                  onClick={(e) => e.stopPropagation()}
                />
                <span
                  className="text-foreground"
                  style={{ fontSize: "0.8125rem" }}
                >
                  {option.label}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// --- Card ---
export function Card({
  children,
  className = "",
  ...props
}: {
  children: ReactNode;
  className?: string;
} & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`bg-card rounded-xl border border-border shadow-sm ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}

// --- Empty State ---
export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="p-4 rounded-full bg-muted mb-4">
        {icon}
      </div>
      <h3 className="text-foreground mb-1">{title}</h3>
      <p
        className="text-muted-foreground max-w-sm"
        style={{ fontSize: "0.875rem" }}
      >
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

// --- Loading Skeleton ---
export function Skeleton({
  className = "",
}: {
  className?: string;
}) {
  return (
    <div
      className={`animate-pulse bg-border rounded ${className}`}
    />
  );
}

// --- Tab Nav ---
interface Tab {
  key: string;
  label: string;
  count?: number;
}

export function TabNav({
  tabs,
  activeTab,
  onChange,
  rightContent,
}: {
  tabs: Tab[];
  activeTab: string;
  onChange: (key: string) => void;
  rightContent?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between border-b border-border mb-2">
      <div className="flex items-center gap-0 flex-1">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => onChange(tab.key)}
            className={`flex-1 px-4 py-2 relative transition-colors ${
              activeTab === tab.key
                ? "text-primary"
                : "text-muted-foreground hover:text-foreground"
            }`}
            style={{
              fontSize: "0.8125rem",
              fontWeight: activeTab === tab.key ? 500 : 400,
            }}
          >
            {tab.label}
            {tab.count !== undefined && (
              <span
                className={`ml-1.5 px-1.5 py-0.5 rounded-full ${activeTab === tab.key ? "bg-primary-light text-primary" : "bg-muted text-muted-foreground"}`}
                style={{ fontSize: "0.6875rem" }}
              >
                {tab.count}
              </span>
            )}
            {activeTab === tab.key && (
              <motion.div
                layoutId="tab-indicator"
                className="absolute bottom-0 left-0 right-0 h-0.5 bg-primary"
              />
            )}
          </button>
        ))}
      </div>
      {rightContent && (
        <div className="pb-2.5">{rightContent}</div>
      )}
    </div>
  );
}

// --- Confirm Dialog ---
export function ConfirmDialog({
  open,
  title,
  message,
  onConfirm,
  onCancel,
  variant = "danger",
}: {
  open: boolean;
  title: string;
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  variant?: "danger" | "primary";
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center">
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-sm"
        onClick={onCancel}
      />
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="relative bg-popover rounded-xl shadow-2xl border border-border p-6 max-w-sm w-full mx-4"
      >
        <h3 className="text-foreground mb-2">{title}</h3>
        <p
          className="text-muted-foreground mb-6"
          style={{ fontSize: "0.875rem" }}
        >
          {message}
        </p>
        <div className="flex items-center justify-end gap-3">
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            variant={
              variant === "danger" ? "danger" : "primary"
            }
            onClick={onConfirm}
          >
            Confirm
          </Button>
        </div>
      </motion.div>
    </div>
  );
}

// --- Format helpers ---
export function formatCurrency(value: number): string {
  if (value >= 1000000)
    return `$${(value / 1000000).toFixed(1)}M`;
  if (value >= 1000) return `$${(value / 1000).toFixed(0)}K`;
  return `$${value.toFixed(2)}`;
}

export function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

// --- Export Button ---
interface ExportButtonProps {
  data: Record<string, any>[];
  columns: { key: string; label: string }[];
  filename?: string;
}

export function ExportCSVButton({
  data,
  columns,
  filename = "export",
}: ExportButtonProps) {
  const handleExport = () => {
    const header = columns.map((c) => c.label).join(",");
    const rows = data.map((row) =>
      columns
        .map((c) => {
          const val = row[c.key];
          const str = val == null ? "" : String(val);
          return str.includes(",") || str.includes('"')
            ? `"${str.replace(/"/g, '""')}"`
            : str;
        })
        .join(","),
    );
    const csv = [header, ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${filename}-${new Date().toISOString().split("T")[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <button
      onClick={handleExport}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-card border border-border rounded-lg text-muted-foreground hover:bg-muted transition-colors"
      style={{ fontSize: "0.8125rem", fontWeight: 500 }}
    >
      <Download className="w-3.5 h-3.5" />
      Export
    </button>
  );
}

// --- Row Actions Menu ---
export function RowActions({
  actions,
}: {
  actions: {
    label: string;
    icon?: ReactNode;
    onClick: (e: React.MouseEvent) => void;
    variant?: "default" | "danger";
    /** When true, item is visible but not clickable (e.g. archived row) */
    disabled?: boolean;
    /** Shown on hover when disabled (native `title`) */
    disabledTitle?: string;
  }[];
}) {
  const [open, setOpen] = useState(false);
  const [openUpward, setOpenUpward] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open && buttonRef.current && menuRef.current) {
      const buttonRect =
        buttonRef.current.getBoundingClientRect();
      const menuHeight = menuRef.current.offsetHeight;
      const spaceBelow = window.innerHeight - buttonRect.bottom;
      const spaceAbove = buttonRect.top;

      // Open upward if insufficient space below and more space above
      setOpenUpward(
        spaceBelow < menuHeight + 20 && spaceAbove > spaceBelow,
      );
    }
  }, [open]);

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
        className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
      >
        <MoreVertical className="w-4 h-4" />
      </button>
      {open && (
        <>
          <div
            className="fixed inset-0 z-[100]"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
            }}
          />
          <motion.div
            ref={menuRef}
            initial={{
              opacity: 0,
              scale: 0.95,
              y: openUpward ? 4 : -4,
            }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{
              duration: 0.15,
              ease: [0.16, 1, 0.3, 1],
            }}
            className={`fixed z-[101] bg-popover border border-border rounded-lg shadow-2xl py-1 min-w-[200px] ${
              openUpward ? "bottom-full mb-1" : "top-full mt-1"
            }`}
            style={{
              left: buttonRef.current
                ? buttonRef.current.getBoundingClientRect()
                    .right - 200
                : 0,
              top: openUpward
                ? "auto"
                : buttonRef.current
                  ? buttonRef.current.getBoundingClientRect()
                      .bottom + 4
                  : 0,
              bottom: openUpward
                ? buttonRef.current
                  ? window.innerHeight -
                    buttonRef.current.getBoundingClientRect()
                      .top +
                    4
                  : 0
                : "auto",
            }}
          >
            {actions.map((action, i) =>
              action.disabled ? (
                <div
                  key={i}
                  className="relative w-full"
                  title={action.disabledTitle}
                >
                  <button
                    type="button"
                    disabled
                    onClick={(e) => e.stopPropagation()}
                    className={`w-full flex items-center gap-2 px-3 py-2 text-left opacity-50 cursor-not-allowed ${
                      action.variant === "danger"
                        ? "text-destructive"
                        : "text-muted-foreground"
                    }`}
                    style={{ fontSize: "0.8125rem" }}
                  >
                    {action.icon}
                    {action.label}
                  </button>
                </div>
              ) : (
                <button
                  key={i}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    action.onClick(e);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center gap-2 px-3 py-2 transition-colors text-left ${
                    action.variant === "danger"
                      ? "text-destructive hover:bg-red-50 dark:hover:bg-red-900/20"
                      : "text-foreground hover:bg-muted"
                  }`}
                  style={{ fontSize: "0.8125rem" }}
                >
                  {action.icon}
                  {action.label}
                </button>
              ),
            )}
          </motion.div>
        </>
      )}
    </div>
  );
}