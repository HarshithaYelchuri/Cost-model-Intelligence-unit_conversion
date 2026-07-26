import { useCallback, useEffect, useRef, useState } from 'react';
import { Save, Mail, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader, Card, Breadcrumbs, Button } from '../components/ui-shared';
import {
  fetchCurrentUser,
  updateUserProfile,
  fetchUserAvatarObjectUrl,
  uploadUserAvatar,
  removeUserAvatar,
  type UserProfile,
} from '../api/apiClient';

const ROLE_OPTIONS = [
  { value: 'admin', label: 'Admin' },
  { value: 'analyst', label: 'Analyst' },
  { value: 'viewer', label: 'Viewer' },
  { value: 'manager', label: 'Manager' },
  { value: 'finance', label: 'Finance' },
] as const;

const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
const AVATAR_INPUT_ID = 'settings-profile-avatar-input';

function splitFullName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: '', lastName: '' };
  if (parts.length === 1) return { firstName: parts[0], lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

export function SettingsPage() {
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [canEditRole, setCanEditRole] = useState(false);
  const [photoVersion, setPhotoVersion] = useState(0);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const avatarBlobRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [profile, setProfile] = useState({
    firstName: '',
    lastName: '',
    email: '',
    roleSlug: 'analyst',
    department: '',
    phone: '',
  });
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const applyUser = useCallback((u: UserProfile) => {
    setUserId(u.id);
    setCanEditRole(u.role === 'admin');
    const { firstName, lastName } = splitFullName(u.name);
    setProfile({
      firstName,
      lastName,
      email: u.email,
      roleSlug: u.role,
      department: u.department ?? '',
      phone: u.phone ?? '',
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const u = await fetchCurrentUser();
        if (!cancelled) applyUser(u);
      } catch {
        if (!cancelled) toast.error('Could not load profile. Sign in again.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyUser]);

  useEffect(() => {
    if (!userId) {
      setAvatarUrl(null);
      return;
    }
    let dead = false;
    fetchUserAvatarObjectUrl(userId).then((url) => {
      if (dead) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      if (avatarBlobRef.current) URL.revokeObjectURL(avatarBlobRef.current);
      avatarBlobRef.current = url;
      setAvatarUrl(url);
    });
    return () => {
      dead = true;
    };
  }, [userId, photoVersion]);

  useEffect(
    () => () => {
      if (avatarBlobRef.current) {
        URL.revokeObjectURL(avatarBlobRef.current);
        avatarBlobRef.current = null;
      }
    },
    [],
  );

  const handleSave = async () => {
    if (!userId) {
      toast.error('Not signed in.');
      return;
    }
    const name = [profile.firstName.trim(), profile.lastName.trim()].filter(Boolean).join(' ');
    if (!name) {
      toast.error('Please enter your name.');
      return;
    }
    if (newPassword || confirmPassword) {
      if (newPassword.length < 8) {
        toast.error('New password must be at least 8 characters.');
        return;
      }
      if (newPassword !== confirmPassword) {
        toast.error('New password and confirmation do not match.');
        return;
      }
    }

    setSaving(true);
    try {
      const body: Parameters<typeof updateUserProfile>[1] = {
        name,
        email: profile.email.trim(),
        phone: profile.phone.trim() || null,
        department: profile.department.trim() || null,
      };
      if (canEditRole) body.role = profile.roleSlug;
      if (newPassword) body.password = newPassword;

      const updated = await updateUserProfile(userId, body);
      applyUser(updated);
      setCanEditRole(updated.role === 'admin');
      setNewPassword('');
      setConfirmPassword('');
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
      toast.success('Profile saved.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const onAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !userId) return;
    if (!AVATAR_TYPES.includes(file.type as (typeof AVATAR_TYPES)[number])) {
      toast.error('Please use JPG, PNG, or WebP.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Photo must be 2 MB or smaller.');
      return;
    }
    try {
      await uploadUserAvatar(userId, file);
      setPhotoVersion((v) => v + 1);
      toast.success('Photo saved.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const onRemoveAvatar = async () => {
    if (!userId) return;
    try {
      await removeUserAvatar(userId);
      setPhotoVersion((v) => v + 1);
      toast.success('Photo removed.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not remove photo.');
    }
  };

  const inputClass =
    'w-full px-3 py-2 bg-card border border-border rounded-lg text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary';

  const avatarInitials =
    profile.firstName || profile.lastName
      ? profile.lastName
        ? `${profile.firstName[0] ?? ''}${profile.lastName[0] ?? ''}`.toUpperCase()
        : (profile.firstName.slice(0, 2) || '—').toUpperCase()
      : '—';

  if (loading) {
    return (
      <div>
        <div className="mb-3">
          <Breadcrumbs items={[{ label: 'Settings' }, { label: 'Profile' }]} />
        </div>
        <PageHeader title="Profile" subtitle="Loading…" />
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3">
        <Breadcrumbs items={[{ label: 'Settings' }, { label: 'Profile' }]} />
      </div>
      <PageHeader title="Profile" subtitle="Your account information and preferences" />

      {saved && (
        <div
          className="mb-4 px-4 py-3 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 rounded-lg flex items-center gap-2 text-emerald-700 dark:text-emerald-400"
          style={{ fontSize: '0.8125rem' }}
        >
          <Save className="w-4 h-4" /> Profile saved successfully
        </div>
      )}

      <div className="space-y-6">
        <Card className="p-6">
          <h3 className="text-foreground mb-5" style={{ fontSize: '0.9375rem', fontWeight: 600 }}>
            Personal Information
          </h3>

          <div className="flex flex-col sm:flex-row sm:items-start gap-4 mb-6">
            <div
              className="relative group size-24 shrink-0 rounded-full overflow-hidden border border-border bg-muted shadow-sm ring-offset-2 ring-offset-background focus-within:ring-2 focus-within:ring-primary/35 outline-none cursor-pointer"
              title="Profile photo"
            >
              <input
                ref={fileInputRef}
                id={AVATAR_INPUT_ID}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={onAvatarSelected}
              />
              {avatarUrl ? (
                <img src={avatarUrl} alt="" className="size-full object-cover" />
              ) : (
                <div className="size-full flex items-center justify-center bg-primary">
                  <span className="text-primary-foreground font-semibold text-xl tracking-tight">
                    {avatarInitials}
                  </span>
                </div>
              )}
              <div
                className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 px-2
                  text-white transition-opacity duration-200 ease-out
                  bg-black/40 opacity-100 pointer-events-auto
                  sm:bg-black/55 sm:opacity-0 sm:pointer-events-none
                  sm:group-hover:opacity-100 sm:group-focus-within:opacity-100
                  sm:group-hover:pointer-events-auto sm:group-focus-within:pointer-events-auto"
              >
                <label
                  htmlFor={AVATAR_INPUT_ID}
                  className="flex-1 flex items-center justify-center w-full cursor-pointer min-h-0 text-[0.8125rem] font-semibold tracking-wide select-none rounded-sm hover:bg-white/10 transition-colors duration-150"
                >
                  Change
                </label>
                {avatarUrl ? (
                  <button
                    type="button"
                    className="shrink-0 pb-1.5 text-[0.6875rem] font-medium text-white/95 hover:text-white underline-offset-2 hover:underline transition-colors"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      void onRemoveAvatar();
                    }}
                  >
                    Remove
                  </button>
                ) : null}
              </div>
            </div>
            <p className="text-muted-foreground sm:pt-6" style={{ fontSize: '0.6875rem' }}>
              Click your photo to upload. JPG, PNG, or WebP up to 2 MB.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                First Name
              </label>
              <input
                type="text"
                value={profile.firstName}
                onChange={(e) => setProfile({ ...profile, firstName: e.target.value })}
                className={inputClass}
                style={{ fontSize: '0.875rem' }}
              />
            </div>
            <div>
              <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                Last Name
              </label>
              <input
                type="text"
                value={profile.lastName}
                onChange={(e) => setProfile({ ...profile, lastName: e.target.value })}
                className={inputClass}
                style={{ fontSize: '0.875rem' }}
              />
            </div>
            <div>
              <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                Email
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input
                  type="email"
                  value={profile.email}
                  onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                  className={`${inputClass} pl-10`}
                  style={{ fontSize: '0.875rem' }}
                  autoComplete="email"
                />
              </div>
            </div>
            <div>
              <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                Phone
              </label>
              <input
                type="tel"
                value={profile.phone}
                onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                className={inputClass}
                style={{ fontSize: '0.875rem' }}
              />
            </div>
            <div>
              <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                Role
              </label>
              <select
                value={profile.roleSlug}
                disabled={!canEditRole}
                onChange={(e) => setProfile({ ...profile, roleSlug: e.target.value })}
                className={`${inputClass} disabled:bg-background disabled:text-muted-foreground disabled:cursor-not-allowed`}
                style={{ fontSize: '0.875rem' }}
                title={canEditRole ? undefined : 'Only administrators can change roles.'}
              >
                {ROLE_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
              {!canEditRole && (
                <p className="text-muted-foreground mt-1" style={{ fontSize: '0.6875rem' }}>
                  Ask an admin to change your role.
                </p>
              )}
            </div>
            <div>
              <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                Department
              </label>
              <input
                type="text"
                value={profile.department}
                onChange={(e) => setProfile({ ...profile, department: e.target.value })}
                className={inputClass}
                style={{ fontSize: '0.875rem' }}
                placeholder="e.g. Procurement"
              />
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-border">
            <h3 className="text-foreground mb-4 flex items-center gap-2" style={{ fontSize: '0.9375rem', fontWeight: 600 }}>
              <Lock className="w-4 h-4" /> Change password
            </h3>
            <p className="text-muted-foreground mb-4" style={{ fontSize: '0.8125rem' }}>
              Leave blank to keep your current password. Minimum 8 characters when setting a new one.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                  New password
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className={inputClass}
                  style={{ fontSize: '0.875rem' }}
                  autoComplete="new-password"
                />
              </div>
              <div>
                <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
                  Confirm new password
                </label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className={inputClass}
                  style={{ fontSize: '0.875rem' }}
                  autoComplete="new-password"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end mt-6">
            <Button onClick={handleSave} disabled={saving}>
              <Save className="w-4 h-4" /> {saving ? 'Saving…' : 'Save Changes'}
            </Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
