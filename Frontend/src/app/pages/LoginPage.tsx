import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Hexagon, Mail, Shield, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { login } from '../api/apiClient';

export function LoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSSO = (provider: string) => {
    setLoading(true);
    setTimeout(() => {
      navigate('/');
    }, 800);
  };

  const handleEmailSignIn = async () => {
    if (!email.trim() || !password) {
      toast.error('Please enter email and password.');
      return;
    }
    setLoading(true);
    try {
      await login(email.trim(), password);
      toast.success('Signed in successfully.');
      navigate('/');
    } catch {
      toast.error('Invalid email or password. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex">
      {/* Left - branding panel */}
      <div className="hidden lg:flex lg:w-1/2 bg-slate-900 p-12 flex-col justify-between relative overflow-hidden">
        <div className="absolute inset-0 opacity-10">
          <div className="absolute top-20 left-20 w-64 h-64 border border-white/30 rounded-full" />
          <div className="absolute bottom-32 right-20 w-96 h-96 border border-white/20 rounded-full" />
          <div className="absolute top-1/2 left-1/3 w-48 h-48 border border-white/20 rounded-full" />
        </div>
        <div className="relative z-10">
          <div className="flex items-center gap-3 mb-2">
            <div className="w-10 h-10 bg-white/20 rounded-xl flex items-center justify-center">
              <Hexagon className="w-5 h-5 text-white" />
            </div>
            <span className="text-white" style={{ fontSize: '1.25rem', fontWeight: 600 }}>Cost Model Platform</span>
          </div>
        </div>
        <div className="relative z-10">
          <h2 className="text-white mb-4" style={{ fontSize: '2rem', fontWeight: 600, lineHeight: 1.3 }}>
            Contract Validation &<br />Cost Model Automation
          </h2>
          <p className="text-white/70 max-w-md" style={{ fontSize: '0.9375rem', lineHeight: 1.6 }}>
            AI-powered platform for automated vendor contract management, cost model validation, and compliance monitoring.
          </p>
          <div className="flex items-center gap-6 mt-8">
            <div>
              <div className="text-white" style={{ fontSize: '1.5rem', fontWeight: 600 }}>99.2%</div>
              <div className="text-white/60" style={{ fontSize: '0.75rem' }}>Extraction Accuracy</div>
            </div>
            <div className="w-px h-10 bg-white/20" />
            <div>
              <div className="text-white" style={{ fontSize: '1.5rem', fontWeight: 600 }}>2.4 days</div>
              <div className="text-white/60" style={{ fontSize: '0.75rem' }}>Avg Validation Time</div>
            </div>
            <div className="w-px h-10 bg-white/20" />
            <div>
              <div className="text-white" style={{ fontSize: '1.5rem', fontWeight: 600 }}>$12M+</div>
              <div className="text-white/60" style={{ fontSize: '0.75rem' }}>Managed Spend</div>
            </div>
          </div>
        </div>
        <div className="relative z-10 text-white/40" style={{ fontSize: '0.75rem' }}>
          Enterprise SaaS Platform | v2.0 | March 2026
        </div>
      </div>

      {/* Right - login form */}
      <div className="flex-1 flex items-center justify-center p-8">
        <div className="w-full max-w-sm">
          <div className="lg:hidden flex items-center gap-3 mb-8">
            <div className="w-10 h-10 bg-primary rounded-xl flex items-center justify-center">
              <Hexagon className="w-5 h-5 text-white" />
            </div>
            <span className="text-foreground" style={{ fontSize: '1.25rem', fontWeight: 600 }}>Cost Model Platform</span>
          </div>

          <h1 className="text-foreground mb-1" style={{ fontSize: '1.5rem' }}>Welcome back</h1>
          <p className="text-muted-foreground mb-8" style={{ fontSize: '0.875rem' }}>Sign in to your enterprise account</p>

          <button
            onClick={() => handleSSO('sso')}
            disabled={loading}
            className="flex items-center justify-center gap-3 w-full px-4 py-3 bg-primary text-primary-foreground rounded-lg hover:bg-primary-hover transition-colors disabled:opacity-60"
            style={{ fontSize: '0.875rem', fontWeight: 500 }}
          >
            <Shield className="w-4 h-4" />
            {loading ? 'Signing in...' : 'Sign in with SSO'}
          </button>

          <button
            onClick={() => handleSSO('azure')}
            disabled={loading}
            className="flex items-center justify-center gap-3 w-full px-4 py-3 mt-3 bg-card text-foreground border border-border rounded-lg hover:bg-muted transition-colors disabled:opacity-60"
            style={{ fontSize: '0.875rem', fontWeight: 500 }}
          >
            <svg className="w-4 h-4" viewBox="0 0 21 21"><rect x="1" y="1" width="9" height="9" fill="#F25022"/><rect x="11" y="1" width="9" height="9" fill="#7FBA00"/><rect x="1" y="11" width="9" height="9" fill="#00A4EF"/><rect x="11" y="11" width="9" height="9" fill="#FFB900"/></svg>
            Sign in with Azure AD
          </button>

          <div className="flex items-center gap-3 my-6">
            <div className="flex-1 h-px bg-border" />
            <span className="text-muted-foreground" style={{ fontSize: '0.75rem' }}>or</span>
            <div className="flex-1 h-px bg-border" />
          </div>

          <div>
            <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>Email address</label>
            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="w-full pl-10 pr-3 py-2.5 bg-card border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                style={{ fontSize: '0.875rem' }}
              />
            </div>
          </div>

          <div className="mt-3">
            <label className="block text-foreground mb-1.5" style={{ fontSize: '0.8125rem' }}>Password</label>
            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-10 pr-3 py-2.5 bg-card border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                style={{ fontSize: '0.875rem' }}
              />
            </div>
          </div>

          <button
            onClick={handleEmailSignIn}
            disabled={loading || !email.trim() || !password}
            className="w-full mt-4 px-4 py-2.5 bg-primary text-primary-foreground rounded-lg hover:bg-primary-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ fontSize: '0.875rem', fontWeight: 500 }}
          >
            {loading ? 'Signing in...' : 'Sign in with email'}
          </button>

          <p className="text-center text-muted-foreground mt-6" style={{ fontSize: '0.8125rem' }}>
            Don&apos;t have an account?{' '}
            <Link to="/register" className="text-primary font-medium hover:underline">
              Create one
            </Link>
          </p>

          <p className="text-center text-muted-foreground mt-4" style={{ fontSize: '0.75rem' }}>
            By signing in, you agree to the Terms of Service and Privacy Policy.
          </p>
        </div>
      </div>
    </div>
  );
}
