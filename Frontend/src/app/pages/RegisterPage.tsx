import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Hexagon, Mail, Lock, User } from 'lucide-react';
import { toast } from 'sonner';
import { registerUser, login } from '../api/apiClient';

export function RegisterPage() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [department, setDepartment] = useState('');
  const [phone, setPhone] = useState('');
  const [loading, setLoading] = useState(false);

  const handleRegister = async () => {
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (!trimmedName || !trimmedEmail || !password) {
      toast.error('Please fill in name, email, and password.');
      return;
    }
    if (password.length < 8) {
      toast.error('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      toast.error('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      await registerUser({
        email: trimmedEmail,
        name: trimmedName,
        password,
        role: 'analyst',
        department: department.trim() || null,
        phone: phone.trim() || null,
      });
      await login(trimmedEmail, password);
      toast.success('Account created. You are signed in.');
      navigate('/');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Registration failed.';
      toast.error(msg.includes('already') ? 'That email is already registered.' : msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex">
      <div className="hidden lg:flex lg:w-1/2 bg-slate-900 p-12 flex-col justify-between relative overflow-hidden">
        <div className="absolute inset-0 opacity-10">
          <div className="absolute top-20 left-20 w-64 h-64 border border-white/30 rounded-full" />
          <div className="absolute bottom-32 right-20 w-96 h-96 border border-white/20 rounded-full" />
        </div>
        <div className="relative z-10 flex items-center gap-3 mb-2">
          <div className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center">
            <Hexagon className="w-5 h-5 text-white" />
          </div>
          <span className="text-white" style={{ fontSize: '1.25rem', fontWeight: 600 }}>
            Cost Model Platform
          </span>
        </div>
        <div className="relative z-10">
          <h2 className="text-white mb-4" style={{ fontSize: '2rem', fontWeight: 600, lineHeight: 1.3 }}>
            Create your account
          </h2>
          <p className="text-white/70 max-w-md" style={{ fontSize: '0.9375rem', lineHeight: 1.6 }}>
            Join your team on the contract validation and cost modeling workspace.
          </p>
        </div>
        <div className="relative z-10 text-white/40" style={{ fontSize: '0.75rem' }}>
          Enterprise SaaS Platform
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center p-8">
        <div className="w-full max-w-sm">
          <div className="lg:hidden flex items-center gap-3 mb-8">
            <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center">
              <Hexagon className="w-5 h-5 text-white" />
            </div>
            <span className="text-foreground" style={{ fontSize: '1.25rem', fontWeight: 600 }}>
              Cost Model Platform
            </span>
          </div>

          <h1 className="text-foreground mb-1" style={{ fontSize: '1.5rem' }}>
            Sign up
          </h1>
          <p className="text-muted-foreground mb-6" style={{ fontSize: '0.875rem' }}>
            New accounts are created with the <strong className="font-medium text-foreground">Analyst</strong> role.
          </p>

          <div>
            <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
              Full name
            </label>
            <div className="relative">
              <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Jane Doe"
                autoComplete="name"
                className="w-full pl-10 pr-3 py-2.5 bg-card border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                style={{ fontSize: '0.875rem' }}
              />
            </div>
          </div>

          <div className="mt-3">
            <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
              Email address
            </label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                autoComplete="email"
                className="w-full pl-10 pr-3 py-2.5 bg-card border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                style={{ fontSize: '0.875rem' }}
              />
            </div>
          </div>

          <div className="mt-3">
            <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
              Department <span className="text-muted-foreground font-normal">(optional)</span>
            </label>
            <input
              type="text"
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="Procurement"
              className="w-full px-3 py-2.5 bg-card border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              style={{ fontSize: '0.875rem' }}
            />
          </div>

          <div className="mt-3">
            <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
              Phone <span className="text-muted-foreground font-normal">(optional)</span>
            </label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+1 …"
              autoComplete="tel"
              className="w-full px-3 py-2.5 bg-card border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
              style={{ fontSize: '0.875rem' }}
            />
          </div>

          <div className="mt-3">
            <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
              Password
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                autoComplete="new-password"
                className="w-full pl-10 pr-3 py-2.5 bg-card border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                style={{ fontSize: '0.875rem' }}
              />
            </div>
          </div>

          <div className="mt-3">
            <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>
              Confirm password
            </label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="new-password"
                className="w-full pl-10 pr-3 py-2.5 bg-card border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                style={{ fontSize: '0.875rem' }}
              />
            </div>
          </div>

          <button
            type="button"
            onClick={handleRegister}
            disabled={loading || !name.trim() || !email.trim() || !password}
            className="w-full mt-5 px-4 py-2.5 bg-primary text-primary-foreground rounded-lg hover:bg-primary-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ fontSize: '0.875rem', fontWeight: 500 }}
          >
            {loading ? 'Creating account…' : 'Create account'}
          </button>

          <p className="text-center text-muted-foreground mt-6" style={{ fontSize: '0.8125rem' }}>
            Already have an account?{' '}
            <Link to="/login" className="text-primary font-medium hover:underline">
              Sign in
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
