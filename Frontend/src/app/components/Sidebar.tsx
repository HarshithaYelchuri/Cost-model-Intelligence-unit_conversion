import { useState, useEffect, useCallback, useRef } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import {
  LayoutDashboard, Building2, Package, Leaf, FileText, Calculator,
  ShieldCheck, Settings, ChevronLeft, ChevronRight,
  LogOut, User, ChevronsUpDown, Bot, Link2,
} from 'lucide-react';
import {
  fetchSidebarBadges,
  fetchCurrentUser,
  fetchUserAvatarObjectUrl,
  clearAuthToken,
  getAuthToken,
  type SidebarBadges,
  type UserProfile,
} from '../api/apiClient';

function roleDisplayLabel(role: string): string {
  const labels: Record<string, string> = {
    admin: 'Admin',
    analyst: 'Analyst',
    viewer: 'Viewer',
    manager: 'Manager',
    finance: 'Finance',
  };
  return labels[role] ?? role;
}

function avatarShortLabel(user: UserProfile): string {
  const a = user.avatar?.trim();
  if (a && a.length >= 1) return a.slice(0, 2).toUpperCase();
  const parts = user.name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  return (parts[0]?.slice(0, 2) || '?').toUpperCase();
}

const navItems = [
  { label: 'Dashboard', icon: LayoutDashboard, path: '/', badgeKey: null },
  { label: 'Cost Models', icon: Calculator, path: '/cost-models', badgeKey: 'costModels' as const },
  { label: 'Contracts', icon: FileText, path: '/contracts', badgeKey: 'contracts' as const },
  { label: 'Products', icon: Package, path: '/products', badgeKey: null },
  { label: 'Raw Materials', icon: Leaf, path: '/ingredients', badgeKey: 'ingredients' as const },
  { label: 'Vendors', icon: Building2, path: '/vendors', badgeKey: null },
  { label: 'Validation', icon: ShieldCheck, path: '/validation', badgeKey: 'validation' as const },
  { label: 'Agents', icon: Bot, path: '/agents', badgeKey: null },
  { label: 'Connectors', icon: Link2, path: '/connectors', badgeKey: null, dividerAfter: false, sectionLabel: null },
  { label: 'Settings', icon: Settings, path: '/settings', badgeKey: null },
];

const badgeColors: Record<string, { bg: string; text: string }> = {
  costModels: { bg: 'bg-warning', text: 'text-white' },
  validation: { bg: 'bg-danger', text: 'text-white' },
  contracts: { bg: 'bg-ai-purple', text: 'text-white' },
  ingredients: { bg: 'bg-warning', text: 'text-white' },
};

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
}

export function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [profileOpen, setProfileOpen] = useState(false);
  const [badges, setBadges] = useState<SidebarBadges | null>(null);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [userLoading, setUserLoading] = useState(true);
  const [sidebarAvatarUrl, setSidebarAvatarUrl] = useState<string | null>(null);
  const sidebarAvatarRef = useRef<string | null>(null);

  const loadCurrentUser = useCallback(() => {
    if (!getAuthToken()) {
      setCurrentUser(null);
      setUserLoading(false);
      return;
    }
    setUserLoading(true);
    fetchCurrentUser()
      .then(setCurrentUser)
      .catch(() => setCurrentUser(null))
      .finally(() => setUserLoading(false));
  }, []);

  useEffect(() => {
    fetchSidebarBadges().then(setBadges);
  }, []);

  useEffect(() => {
    loadCurrentUser();
  }, [location.pathname, loadCurrentUser]);

  useEffect(() => {
    const uid = currentUser?.id;
    if (!uid) {
      setSidebarAvatarUrl(null);
      return;
    }
    let dead = false;
    fetchUserAvatarObjectUrl(uid).then((url) => {
      if (dead) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      if (sidebarAvatarRef.current) URL.revokeObjectURL(sidebarAvatarRef.current);
      sidebarAvatarRef.current = url;
      setSidebarAvatarUrl(url);
    });
    return () => {
      dead = true;
    };
  }, [currentUser?.id, location.pathname]);

  useEffect(
    () => () => {
      if (sidebarAvatarRef.current) {
        URL.revokeObjectURL(sidebarAvatarRef.current);
        sidebarAvatarRef.current = null;
      }
    },
    [],
  );

  const isActive = (path: string) => {
    if (path === '/') return location.pathname === '/';
    return location.pathname.startsWith(path);
  };

  const getBadgeCount = (badgeKey: string | null): number => {
    if (!badgeKey || !badges) return 0;
    return badges[badgeKey as keyof SidebarBadges] || 0;
  };

  return (
    <aside
      className={`fixed left-0 top-0 z-40 h-screen bg-card border-r border-border flex flex-col transition-all duration-300 ${
        collapsed ? 'w-[72px]' : 'w-[220px]'
      }`}
    >
      {/* Logo */}
      <div className="flex items-center h-16 px-4 border-b border-border shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-md bg-primary flex items-center justify-center shrink-0 shadow-sm border border-primary-dark/10">
            <span className="text-white" style={{ fontSize: '0.875rem', fontWeight: 700, letterSpacing: '-0.02em' }}>CMI</span>
          </div>
          {!collapsed && (
            <div className="truncate">
              <div className="text-foreground" style={{ fontSize: '0.9375rem', fontWeight: 600, lineHeight: 1.2 }}>
                Cost Model Intelligence
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto py-3 scrollbar-none" style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}>
      <div className="flex flex-col pr-3 pl-3 gap-2">
      <div className="space-y-1">
      {navItems.map((item) => {
            const badgeCount = getBadgeCount(item.badgeKey);
            const badgeStyle = item.badgeKey ? badgeColors[item.badgeKey] : null;
            const active = isActive(item.path);
            return (
              <div key={item.path} className="relative">
                <NavLink
                  to={item.path}
                  className={`flex items-center gap-3 px-4 py-3.5 transition-all duration-300 group relative z-10 ${
                    active
                      ? 'bg-sidebar-accent text-sidebar-accent-foreground rounded-l-xl mr-0'
                      : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground rounded-lg'
                  }`}
                >
                  {active && (
                    <div className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 bg-primary rounded-r" />
                  )}
                  <div className="relative shrink-0 z-10">
                    <item.icon className={`w-7 h-7 transition-all duration-300 ${active ? 'text-primary dark:text-sidebar-accent-foreground scale-110' : 'group-hover:scale-105'}`} />
                  </div>
                  {!collapsed && (
                    <>
                      <span className="flex-1 truncate z-10 text-base font-medium">
                        {item.label}
                      </span>
                      {badgeCount > 0 && badgeStyle && (
                        null
                      )}
                    </>
                  )}
                  {collapsed && (
                    <div className="absolute left-full ml-2 px-2 py-1 bg-foreground text-primary-foreground rounded text-xs whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity z-50">
                      {item.label}
                    </div>
                  )}
                </NavLink>
                {/* Curved cutouts */}
                {active && (
                  <>
                    {/* Top-right curved cutout */}
                    <div 
                      className="absolute -top-1 right-0 w-4 h-4 pointer-events-none"
                      style={{
                        background: 'radial-gradient(circle at bottom left, transparent 16px, var(--color-card) 16px)'
                      }}
                    />
                    {/* Bottom-right curved cutout */}
                    <div 
                      className="absolute -bottom-1 right-0 w-4 h-4 pointer-events-none"
                      style={{
                        background: 'radial-gradient(circle at top left, transparent 16px, var(--color-card) 16px)'
                      }}
                    />
                  </>
                )}
              </div>
            );
          })}
        </div></div>
      </nav>

      {/* User Profile */}
      <div className="border-t border-border p-2 shrink-0 relative">
        <button
          onClick={() => setProfileOpen(!profileOpen)}
          className={`flex items-center gap-3 w-full px-3 py-2.5 rounded-lg hover:bg-muted transition-colors ${collapsed ? 'justify-center' : ''}`}
        >
          <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 bg-primary/15 border border-border overflow-hidden">
            {sidebarAvatarUrl ? (
              <img src={sidebarAvatarUrl} alt="" className="w-full h-full object-cover" />
            ) : (
              <span className="text-primary" style={{ fontSize: '0.75rem', fontWeight: 600 }}>
                {userLoading ? '…' : currentUser ? avatarShortLabel(currentUser) : '?'}
              </span>
            )}
          </div>
          {!collapsed && (
            <>
              <div className="flex-1 text-left min-w-0">
                <div className="text-foreground truncate" style={{ fontSize: '0.8125rem', fontWeight: 500 }}>
                  {userLoading ? 'Loading…' : currentUser?.name ?? 'Signed out'}
                </div>
                <div className="text-muted-foreground truncate" style={{ fontSize: '0.6875rem' }}>
                  {userLoading ? ' ' : currentUser ? roleDisplayLabel(currentUser.role) : ' '}
                </div>
              </div>
              <ChevronsUpDown className="w-4 h-4 text-muted-foreground shrink-0" />
            </>
          )}
        </button>

        {profileOpen && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setProfileOpen(false)} />
            <div className={`absolute ${collapsed ? 'left-full ml-2 bottom-0' : 'left-2 right-2 bottom-full mb-1'} bg-popover border border-border rounded-lg shadow-lg z-50 py-1`}>
              <NavLink to="/settings" onClick={() => setProfileOpen(false)} className="flex items-center gap-2 px-3 py-2 text-muted-foreground hover:bg-muted hover:text-foreground" style={{ fontSize: '0.8125rem' }}>
                <User className="w-4 h-4" /> Profile
              </NavLink>
              <div className="border-t border-border my-1" />
              <button
                type="button"
                onClick={() => {
                  clearAuthToken();
                  setCurrentUser(null);
                  setProfileOpen(false);
                  navigate('/login');
                }}
                className="flex items-center gap-2 px-3 py-2 w-full text-destructive hover:bg-destructive/10"
                style={{ fontSize: '0.8125rem' }}
              >
                <LogOut className="w-4 h-4" /> Logout
              </button>
            </div>
          </>
        )}
      </div>

      {/* Collapse toggle */}
      <button
        onClick={onToggle}
        className="absolute top-20 -right-3 w-6 h-6 bg-card border border-border rounded-full flex items-center justify-center shadow-sm hover:bg-muted transition-colors z-50"
      >
        {collapsed ? <ChevronRight className="w-3 h-3 text-muted-foreground" /> : <ChevronLeft className="w-3 h-3 text-muted-foreground" />}
      </button>
    </aside>
  );
}