import { useState, useEffect, useRef, useCallback, type KeyboardEvent, type MouseEvent } from 'react';
import { useNavigate, useLocation } from 'react-router';
import { motion, AnimatePresence } from 'motion/react';
import {
  Search, Bell, X, Sun, Moon, Building2, Package, Leaf, FileText,
  Calculator, ShieldCheck, CheckCircle2, AlertTriangle, XCircle, Info, Trash2
} from 'lucide-react';
import { useTheme } from './ThemeContext';
import {
  federatedSearch,
  fetchNotifications,
  markAllNotificationsReadApi,
  markNotificationReadApi,
  type Notification,
  type SearchResult,
} from '../api/apiClient';

interface TopNavProps {
  sidebarCollapsed: boolean;
}

const typeIcons: Record<string, any> = {
  'Vendor': Building2,
  'Product': Package,
  'Ingredient': Leaf,
  'Contract': FileText,
  'Cost Model': Calculator,
  'Validation': ShieldCheck,
};

const typeColors: Record<string, string> = {
  'Vendor': 'bg-teal-50 text-teal-700 dark:bg-teal-900/30 dark:text-teal-400',
  'Product': 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  'Ingredient': 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400',
  'Contract': 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
  'Cost Model': 'bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-400',
  'Validation': 'bg-purple-50 text-purple-700 dark:bg-purple-900/30 dark:text-purple-400',
};

const notifTypeConfig: Record<string, { icon: any; color: string; dot: string }> = {
  success: { icon: CheckCircle2, color: 'text-success dark:text-success', dot: 'bg-success' },
  warning: { icon: AlertTriangle, color: 'text-warning dark:text-warning', dot: 'bg-warning' },
  error: { icon: XCircle, color: 'text-danger dark:text-danger', dot: 'bg-danger' },
  info: { icon: Info, color: 'text-info dark:text-info', dot: 'bg-info' },
};

function getRelativeTime(timestamp: string): string {
  const now = new Date();
  const then = new Date(timestamp);
  const diffMs = now.getTime() - then.getTime();
  if (Number.isNaN(diffMs)) return '—';
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Yesterday';
  return `${diffDays}d ago`;
}

// Map routes to page titles
const routeTitles: Record<string, string> = {
  '/': 'Dashboard',
  '/vendors': 'Vendors',
  '/vendors/new': 'New Vendor',
  '/products': 'Products',
  '/products/new': 'New Product',
  '/ingredients': 'Raw Materials',
  '/ingredients/new': 'New Raw Material',
  '/contracts': 'Contracts',
  '/contracts/upload': 'Upload Contract',
  '/cost-models': 'Cost Models',
  '/cost-models/upload': 'Upload Cost Model',
  '/validations': 'Validations',
  '/analytics': 'Analytics Dashboard',
  '/system': 'System Monitor',
  '/settings': 'Profile',
};

function getPageTitle(pathname: string): string {
  // Exact match
  if (routeTitles[pathname]) return routeTitles[pathname];
  
  // Pattern matching for detail pages
  if (pathname.startsWith('/vendors/') && pathname.includes('/edit')) return 'Edit Vendor';
  if (pathname.startsWith('/vendors/')) return 'Vendor Profile';
  if (pathname.startsWith('/products/') && pathname.includes('/edit')) return 'Edit Product';
  if (pathname.startsWith('/products/')) return 'Product Details';
  if (pathname.startsWith('/ingredients/') && pathname.includes('/edit')) return 'Edit Raw Material';
  if (pathname.startsWith('/ingredients/')) return 'Raw Material Details';
  if (pathname.startsWith('/contracts/') && pathname.includes('/pdf')) return 'Contract PDF';
  if (pathname.startsWith('/contracts/') && pathname.includes('/clause')) return 'Clause Viewer';
  if (pathname.startsWith('/contracts/') && pathname.includes('/edit')) return 'Edit Contract';
  if (pathname.startsWith('/contracts/')) return 'Contract Details';
  if (pathname.startsWith('/cost-models/')) return 'Cost Model Details';
  if (pathname.startsWith('/validations/')) return 'Validation Details';
  if (pathname.startsWith('/hitl/')) return 'HITL Review';
  
  return 'Cost Model Platform';
}

export function TopNav({ sidebarCollapsed }: TopNavProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const isDashboardPage = location.pathname === '/';
  const { darkMode, toggleDarkMode } = useTheme();
  /** Dashboard: inline expand (same pattern as FilterBar on list pages), not a full-screen modal */
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [recentSearches, setRecentSearches] = useState<string[]>(['Cargill', 'Kerry', 'Vanilla']);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const resultRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const loadNotifications = useCallback(async () => {
    try {
      const list = await fetchNotifications();
      setNotifications(list);
    } catch {
      setNotifications([]);
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  useEffect(() => {
    const id = window.setInterval(() => void loadNotifications(), 45_000);
    return () => window.clearInterval(id);
  }, [loadNotifications]);

  useEffect(() => {
    if (notifOpen) void loadNotifications();
  }, [notifOpen, loadNotifications]);

  // Keep expanded while there is a query (matches FilterBar)
  useEffect(() => {
    if (searchQuery) setSearchExpanded(true);
  }, [searchQuery]);

  useEffect(() => {
    if (searchExpanded && searchInputRef.current && isDashboardPage) {
      searchInputRef.current.focus();
    }
  }, [searchExpanded, isDashboardPage]);

  // Click outside closes expanded search (dashboard only)
  useEffect(() => {
    if (!searchExpanded || !isDashboardPage) return;
    const onDown = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setSearchExpanded(false);
        if (!searchQuery) {
          setSearchResults([]);
          setSelectedIndex(-1);
        }
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [searchExpanded, searchQuery, isDashboardPage]);

  // Keyboard shortcut Cmd+K — expand inline search + focus
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        if (isDashboardPage) {
          setSearchExpanded(true);
          queueMicrotask(() => searchInputRef.current?.focus());
        }
      }
      if (e.key === 'Escape' && searchExpanded && isDashboardPage) {
        setSearchExpanded(false);
        setSearchQuery('');
        setSearchResults([]);
        setSelectedIndex(-1);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [searchExpanded, isDashboardPage]);

  useEffect(() => {
    if (!isDashboardPage) {
      setSearchExpanded(false);
      setSearchQuery('');
      setSearchResults([]);
      setSelectedIndex(-1);
    }
  }, [isDashboardPage]);

  // Debounced search
  useEffect(() => {
    if (searchQuery.length < 2) {
      setSearchResults([]);
      setSelectedIndex(-1);
      return;
    }
    setSearchLoading(true);
    const timer = setTimeout(async () => {
      const results = await federatedSearch(searchQuery);
      setSearchResults(results);
      setSelectedIndex(-1);
      setSearchLoading(false);
    }, 150);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Group search results by type
  const groupedResults = searchResults.reduce<Record<string, SearchResult[]>>((acc, r) => {
    if (!acc[r.type]) acc[r.type] = [];
    acc[r.type].push(r);
    return acc;
  }, {});

  // Flat list for keyboard nav
  const flatResults = Object.values(groupedResults).flat();

  const navigateToResult = useCallback((result: SearchResult) => {
    setRecentSearches(prev => {
      const updated = [searchQuery, ...prev.filter(s => s !== searchQuery)].slice(0, 5);
      return updated;
    });
    navigate(result.path);
    setSearchExpanded(false);
    setSearchQuery('');
    setSearchResults([]);
    setSelectedIndex(-1);
  }, [searchQuery, navigate]);

  // Keyboard navigation in search
  const handleSearchKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => Math.min(prev + 1, flatResults.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => Math.max(prev - 1, -1));
    } else if (e.key === 'Enter' && selectedIndex >= 0 && flatResults[selectedIndex]) {
      e.preventDefault();
      navigateToResult(flatResults[selectedIndex]);
    }
  }, [flatResults, selectedIndex, navigateToResult]);

  // Scroll selected result into view
  useEffect(() => {
    if (selectedIndex >= 0 && resultRefs.current[selectedIndex]) {
      resultRefs.current[selectedIndex]?.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex]);

  // Notification helpers
  const unreadCount = notifications.filter(n => !n.read).length;

  const markAllRead = async () => {
    try {
      await markAllNotificationsReadApi();
    } catch {
      /* offline or unauthenticated */
    }
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const dismissNotification = async (id: string, e: MouseEvent) => {
    e.stopPropagation();
    try {
      await markNotificationReadApi(id);
    } catch {
      /* ignore */
    }
    setNotifications((prev) => prev.filter((n) => n.id !== id));
  };

  const handleNotifClick = async (notif: Notification) => {
    try {
      await markNotificationReadApi(notif.id);
    } catch {
      /* ignore */
    }
    setNotifications((prev) => prev.map((n) => (n.id === notif.id ? { ...n, read: true } : n)));
    if (notif.path) {
      navigate(notif.path.startsWith('/') ? notif.path : `/${notif.path}`);
      setNotifOpen(false);
    }
  };

  // Get current page title
  const pageTitle = getPageTitle(location.pathname);

  return (
    <>
      <header
        className={`fixed top-0 right-0 z-30 h-16 bg-card border-b border-border flex items-center justify-between px-6 transition-all duration-300 ${
          sidebarCollapsed ? 'left-[72px]' : 'left-[220px]'
        }`}
      >
        {/* Page Title (left side) */}
        <div>
          <h1 className="text-foreground font-semibold tracking-tight text-slate-800 dark:text-slate-100" style={{ fontSize: '1.125rem' }}>{pageTitle}</h1>
        </div>

        {/* Right actions */}
        <div className="flex items-center gap-2 ml-auto">
          {/* Dashboard search: expands in header (same pattern as list page FilterBar) */}
          {isDashboardPage && (
            <div ref={searchContainerRef} className="relative z-50">
              <AnimatePresence mode="wait">
                {!searchExpanded ? (
                  <motion.button
                    key="search-collapsed"
                    type="button"
                    initial={{ opacity: 0.92 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0.92 }}
                    transition={{ duration: 0.15 }}
                    onClick={() => setSearchExpanded(true)}
                    className="flex items-center gap-2 px-3 py-2 bg-card rounded-lg text-muted-foreground hover:bg-muted/30 transition-colors border border-border max-w-full"
                  >
                    <Search className="w-4 h-4 text-[#94A3B8] shrink-0" />
                    <span className="text-[#94A3B8] hidden sm:inline truncate" style={{ fontSize: '0.8125rem' }}>
                      Search vendors, contracts, models...
                    </span>
                    <div className="ml-auto flex items-center gap-1 bg-background px-1.5 py-0.5 rounded border border-border shrink-0">
                      <span className="text-muted-foreground" style={{ fontSize: '0.6875rem' }}>
                        ⌘K
                      </span>
                    </div>
                  </motion.button>
                ) : (
                  <motion.div
                    key="search-expanded"
                    initial={{ width: 0, opacity: 0 }}
                    animate={{ width: 320, opacity: 1 }}
                    exit={{ width: 0, opacity: 0 }}
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className="overflow-hidden"
                  >
                    <div className="relative w-[min(20rem,calc(100vw-10rem))]">
                      <Search
                        className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none ${
                          searchLoading ? 'text-primary animate-pulse' : 'text-muted-foreground'
                        }`}
                      />
                      <input
                        ref={searchInputRef}
                        type="text"
                        placeholder="Search vendors, contracts, models..."
                        value={searchQuery}
                        onChange={e => setSearchQuery(e.target.value)}
                        onKeyDown={handleSearchKeyDown}
                        className="w-full pl-9 pr-16 h-9 bg-card border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all"
                        style={{ fontSize: '0.8125rem' }}
                      />
                      <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                        {searchQuery ? (
                          <button
                            type="button"
                            onClick={() => {
                              setSearchQuery('');
                              setSearchResults([]);
                              setSelectedIndex(-1);
                            }}
                            className="p-1 hover:bg-muted rounded"
                            aria-label="Clear search"
                          >
                            <X className="w-3.5 h-3.5 text-muted-foreground" />
                          </button>
                        ) : null}
                        <span className="text-muted-foreground px-1 py-0.5 bg-muted rounded" style={{ fontSize: '0.5625rem' }}>
                          Esc
                        </span>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {searchExpanded && (
                <div
                  className="absolute right-0 top-full mt-1 w-[min(20rem,calc(100vw-10rem))] bg-popover rounded-xl shadow-xl border border-border overflow-hidden z-50"
                  role="listbox"
                  aria-label="Search results"
                >
                  <div className="max-h-[min(24rem,calc(100vh-8rem))] overflow-y-auto">
                    {searchQuery.length >= 2 && flatResults.length > 0 && (
                      <div className="py-2">
                        {Object.entries(groupedResults).map(([type, items]) => {
                          const TypeIcon = typeIcons[type] || Search;
                          return (
                            <div key={type}>
                              <div className="px-4 py-1.5">
                                <span className="text-muted-foreground uppercase tracking-wider" style={{ fontSize: '0.625rem', fontWeight: 600 }}>
                                  {type}s
                                </span>
                              </div>
                              {items.map((result) => {
                                const globalIdx = flatResults.indexOf(result);
                                const isSelected = globalIdx === selectedIndex;
                                return (
                                  <button
                                    key={result.id}
                                    type="button"
                                    ref={el => {
                                      resultRefs.current[globalIdx] = el;
                                    }}
                                    className={`flex items-center gap-3 w-full px-4 py-2.5 text-left transition-colors ${
                                      isSelected ? 'bg-primary-light' : 'hover:bg-background'
                                    }`}
                                    onClick={() => navigateToResult(result)}
                                    onMouseEnter={() => setSelectedIndex(globalIdx)}
                                  >
                                    <div className={`p-1.5 rounded-lg ${typeColors[type] || 'bg-muted text-muted-foreground'}`}>
                                      <TypeIcon className="w-3.5 h-3.5" />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <p className="text-foreground truncate" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>
                                        {result.name}
                                      </p>
                                      <p className="text-muted-foreground truncate" style={{ fontSize: '0.6875rem' }}>
                                        {result.subtitle}
                                      </p>
                                    </div>
                                    {isSelected && (
                                      <span className="text-muted-foreground px-1.5 py-0.5 bg-muted rounded shrink-0" style={{ fontSize: '0.5625rem' }}>
                                        Enter
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {searchLoading && searchQuery.length >= 2 && (
                      <div className="py-8 text-center">
                        <div className="inline-flex items-center gap-2 text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                          <div className="w-4 h-4 border-2 border-border border-t-primary rounded-full animate-spin" />
                          Searching...
                        </div>
                      </div>
                    )}

                    {searchQuery.length >= 2 && !searchLoading && flatResults.length === 0 && (
                      <div className="py-10 text-center px-3">
                        <Search className="w-8 h-8 text-muted-light mx-auto mb-2" />
                        <p className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                          No results found for &quot;{searchQuery}&quot;
                        </p>
                        <p className="text-muted-foreground/70 mt-1" style={{ fontSize: '0.75rem' }}>
                          Try searching for vendor names, ingredient codes, or contract titles
                        </p>
                      </div>
                    )}

                    {searchQuery.length < 2 && (
                      <div className="py-3">
                        <div className="px-4 py-1.5">
                          <span className="text-muted-foreground uppercase tracking-wider" style={{ fontSize: '0.625rem', fontWeight: 600 }}>
                            Recent searches
                          </span>
                        </div>
                        {recentSearches.map((term, i) => (
                          <button
                            key={i}
                            type="button"
                            className="flex items-center gap-3 w-full px-4 py-2 hover:bg-background text-left transition-colors"
                            onClick={() => setSearchQuery(term)}
                          >
                            <Search className="w-3.5 h-3.5 text-muted-light shrink-0" />
                            <span className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>
                              {term}
                            </span>
                          </button>
                        ))}
                        <div className="px-4 pt-3 pb-1 border-t border-muted mt-2">
                          <div className="flex flex-wrap items-center gap-3 text-muted-foreground" style={{ fontSize: '0.6875rem' }}>
                            <span className="flex items-center gap-1">
                              <kbd className="px-1.5 py-0.5 bg-muted rounded">&uarr;&darr;</kbd> Navigate
                            </span>
                            <span className="flex items-center gap-1">
                              <kbd className="px-1.5 py-0.5 bg-muted rounded">&crarr;</kbd> Select
                            </span>
                            <span className="flex items-center gap-1">
                              <kbd className="px-1.5 py-0.5 bg-muted rounded">Esc</kbd> Close
                            </span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Dark Mode Toggle */}
          <button
            onClick={toggleDarkMode}
            className="relative p-2 rounded-lg hover:bg-muted transition-colors"
            title={darkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          >
            {darkMode ? (
              <Sun className="w-5 h-5 text-warning" />
            ) : (
              <Moon className="w-5 h-5 text-muted-foreground" />
            )}
          </button>

          {/* Notifications */}
          <div className="relative">
            <button
              onClick={() => setNotifOpen(!notifOpen)}
              className="relative p-2 rounded-lg hover:bg-muted transition-colors"
            >
              <Bell className="w-5 h-5 text-muted-foreground" />
              {unreadCount > 0 && (
                <span className="absolute top-0.5 right-0.5 min-w-[18px] h-[18px] px-1 flex items-center justify-center bg-destructive text-white rounded-full" style={{ fontSize: '0.625rem', fontWeight: 600 }}>
                  {unreadCount}
                </span>
              )}
            </button>

            {notifOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setNotifOpen(false)} />
                <div className="absolute right-0 top-full mt-2 w-96 bg-popover border border-border rounded-xl shadow-2xl z-50 overflow-hidden">
                  {/* Header */}
                  <div className="px-4 py-3 border-b border-border flex items-center justify-between bg-background">
                    <div className="flex items-center gap-2">
                      <span style={{ fontSize: '0.875rem', fontWeight: 600 }} className="text-foreground">Notifications</span>
                      {unreadCount > 0 && (
                        <span className="px-1.5 py-0.5 bg-destructive text-white rounded-full" style={{ fontSize: '0.625rem', fontWeight: 600 }}>
                          {unreadCount} new
                        </span>
                      )}
                    </div>
                    {unreadCount > 0 && (
                      <button
                        onClick={() => void markAllRead()}
                        className="text-primary hover:text-primary-dark transition-colors"
                        style={{ fontSize: '0.75rem', fontWeight: 500 }}
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  {/* Notification List */}
                  <div className="max-h-[420px] overflow-y-auto">
                    {notifications.length === 0 ? (
                      <div className="py-12 text-center">
                        <Bell className="w-8 h-8 text-muted-light mx-auto mb-2" />
                        <p className="text-muted-foreground" style={{ fontSize: '0.8125rem' }}>No notifications</p>
                      </div>
                    ) : (
                      notifications.map(n => {
                        const config = notifTypeConfig[n.type] ?? notifTypeConfig.info;
                        const Icon = config.icon;
                        return (
                          <div
                            key={n.id}
                            className={`group px-4 py-3 border-b border-muted last:border-0 cursor-pointer transition-colors ${
                              n.read
                                ? 'hover:bg-background'
                                : 'bg-primary-light/40 hover:bg-primary-light/70'
                            }`}
                            onClick={() => void handleNotifClick(n)}
                          >
                            <div className="flex items-start gap-3">
                              {/* Type Icon */}
                              <div className={`p-1.5 rounded-lg shrink-0 mt-0.5 ${
                                n.type === 'success' ? 'bg-emerald-50 dark:bg-emerald-900/20' :
                                n.type === 'warning' ? 'bg-amber-50 dark:bg-amber-900/20' :
                                n.type === 'error' ? 'bg-red-50 dark:bg-red-900/20' :
                                'bg-blue-50 dark:bg-blue-900/20'
                              }`}>
                                <Icon className={`w-3.5 h-3.5 ${config.color}`} />
                              </div>

                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-2">
                                  <span className="text-foreground truncate" style={{ fontSize: '0.8125rem', fontWeight: n.read ? 400 : 600 }}>
                                    {n.title}
                                  </span>
                                  {!n.read && (
                                    <div className={`w-2 h-2 rounded-full ${config.dot} shrink-0`} />
                                  )}
                                </div>
                                <p className="text-muted-foreground mt-0.5 line-clamp-2" style={{ fontSize: '0.75rem' }}>
                                  {n.message}
                                </p>
                                <p className="text-muted-foreground/70 mt-1" style={{ fontSize: '0.6875rem' }}>
                                  {getRelativeTime(n.timestamp)}
                                </p>
                              </div>

                              {/* Dismiss */}
                              <button
                                onClick={(e) => void dismissNotification(n.id, e)}
                                className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-all shrink-0"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Footer */}
                  {notifications.length > 0 && (
                    <div className="px-4 py-2.5 border-t border-border bg-background">
                      <button
                        onClick={() => { navigate('/system'); setNotifOpen(false); }}
                        className="w-full text-center text-primary hover:text-primary-dark transition-colors"
                        style={{ fontSize: '0.75rem', fontWeight: 500 }}
                      >
                        View all activity
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </header>
    </>
  );
}