import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Building2, CheckCircle2, Lock, Mail, ShieldCheck, Store, UserRound, BarChart3 } from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast } from '../../app/providers/FeedbackProvider';
import { Button } from '../../components/ui/Button';
import { Field, Input, useForm } from '../../components/ui/Field';
import { Alert, Spinner } from '../../components/ui/Display';
import { BrandMark } from '../../components/navigation/Navigation';
import { LogoMark } from '../../components/navigation/Logo';

function AuthLayout({ title, lead, children, footer }) {
  return (
    <div className="auth">
      <aside className="auth__aside">
        <div className="brand" style={{ color: '#fff' }}>
          <span className="brand__mark" aria-hidden="true"><LogoMark size={36} /></span>Veylora
        </div>
        <div>
          <h2>One platform. Multiple businesses.</h2>
          <p>Storefronts, orders, inventory, teams and analytics — configured for each business you run.</p>
          <div className="auth__points">
            <div className="auth__point"><Store /><div><strong>Sell from one place</strong><span>Home kitchens, restaurants, grocery and retail.</span></div></div>
            <div className="auth__point"><ShieldCheck /><div><strong>Isolated and secure</strong><span>Each business's data is private, with role-based access.</span></div></div>
            <div className="auth__point"><BarChart3 /><div><strong>Real insights</strong><span>Dashboards built from your actual orders and stock.</span></div></div>
          </div>
          {/* Decorative, data-free preview of the workspace. */}
          <div className="auth__preview" aria-hidden="true">
            <div className="auth__preview-row">
              {[0, 1, 2].map((tile) => <div key={tile} className="auth__preview-tile"><i style={{ width: `${45 + tile * 12}%` }} /><i /></div>)}
            </div>
            <svg viewBox="0 0 400 90" preserveAspectRatio="none">
              <defs>
                <linearGradient id="authPreviewFill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="#fff" stopOpacity="0.35" />
                  <stop offset="100%" stopColor="#fff" stopOpacity="0" />
                </linearGradient>
              </defs>
              <path d="M0,70 C40,62 70,40 110,46 C150,52 170,24 210,28 C250,32 280,14 320,18 C350,21 375,8 400,6 L400,90 L0,90 Z" fill="url(#authPreviewFill)" />
              <path d="M0,70 C40,62 70,40 110,46 C150,52 170,24 210,28 C250,32 280,14 320,18 C350,21 375,8 400,6" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          </div>
        </div>
        <small style={{ color: 'rgb(255 255 255 / 0.6)' }}>© {new Date().getFullYear()} Veylora</small>
      </aside>
      <div className="auth__panel">
        <div className="auth__card page-enter">
          <div className="mobile-only" style={{ marginBottom: 'var(--space-8)' }}><BrandMark /></div>
          <h1>{title}</h1>
          {lead && <p className="lead">{lead}</p>}
          <div style={{ marginTop: 'var(--space-6)' }}>{children}</div>
          {footer && <p className="muted" style={{ marginTop: 'var(--space-6)', fontSize: 'var(--text-sm)', textAlign: 'center' }}>{footer}</p>}
        </div>
      </div>
    </div>
  );
}

const DEMO_ACCOUNTS = import.meta.env.DEV
  ? [
      { label: 'Business owner', email: 'ayesha.chef@homechef.local', password: 'Chef@12345' },
      { label: 'Owner of two businesses', email: 'sana.chef@homechef.local', password: 'Chef@12345' },
      { label: 'Customer', email: 'ali@homechef.local', password: 'Customer@12345' },
      { label: 'Delivery rider', email: 'rider@homechef.local', password: 'Rider@12345' },
      { label: 'Platform admin', email: 'admin@veylora.local', password: 'Admin@12345' }
    ]
  : [];

function safeNext(params) {
  const next = params.get('next');
  return next && next.startsWith('/') && !next.startsWith('//') ? next : null;
}

export function LoginPage() {
  const { login } = useAuth();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const form = useForm({ email: '', password: '' });
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const me = await login(form.values);
      const next = safeNext(params);
      if (next) navigate(next, { replace: true });
      else if (me.user.platformRole === 'super_admin') navigate('/platform', { replace: true });
      else if (me.memberships.length) navigate('/app', { replace: true });
      else navigate('/', { replace: true });
    } catch (err) {
      if (!form.applyServerErrors(err)) setError(err);
    } finally {
      setPending(false);
    }
  };

  return (
    <AuthLayout title="Welcome back" lead="Sign in to your Veylora account." footer={<>New to Veylora? <Link to="/register" className="link">Create an account</Link></>}>
      <form className="stack" onSubmit={submit} noValidate>
        {error && <Alert tone="danger">{error.message}</Alert>}
        <Field label="Email" error={form.errors.email} required>
          <Input type="email" autoComplete="email" icon={Mail} placeholder="you@example.com" {...form.bind('email')} autoFocus />
        </Field>
        <Field label="Password" error={form.errors.password} required>
          <Input type="password" autoComplete="current-password" icon={Lock} {...form.bind('password')} />
        </Field>
        <div className="row row--between">
          <span />
          <Link to="/forgot-password" className="muted" style={{ fontSize: 'var(--text-sm)' }}>Forgot password?</Link>
        </div>
        <Button type="submit" variant="primary" size="lg" block loading={pending}>Sign in</Button>
      </form>
      {import.meta.env.DEV && (
        // Development builds only: one-click demo logins created by `npm run seed:demo`.
        <details className="demo-accounts">
          <summary>Demo accounts (development only)</summary>
          <ul>
            {DEMO_ACCOUNTS.map((account) => (
              <li key={account.email}>
                <button type="button" onClick={() => form.setValues({ email: account.email, password: account.password })}>
                  <span><strong>{account.label}</strong><br /><small>{account.email}</small></span>
                  <small>Use</small>
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </AuthLayout>
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const form = useForm({ name: '', email: '', password: '', intent: params.get('intent') || 'shop' });
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      const { name, email, password } = form.values;
      await register({ name, email, password });
      const next = safeNext(params);
      navigate(next || (form.values.intent === 'sell' ? '/start' : '/'), { replace: true });
    } catch (err) {
      if (!form.applyServerErrors(err)) setError(err);
    } finally {
      setPending(false);
    }
  };

  return (
    <AuthLayout title="Create your account" lead="Order from local businesses, or set up your own." footer={<>Already have an account? <Link to="/login">Sign in</Link></>}>
      <form className="stack" onSubmit={submit} noValidate>
        {error && <Alert tone="danger">{error.message}</Alert>}
        <div className="grid grid--2" role="radiogroup" aria-label="What brings you here?">
          {[
            { value: 'shop', label: 'I want to order', icon: UserRound },
            { value: 'sell', label: 'I want to sell', icon: Building2 }
          ].map((option) => (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={form.values.intent === option.value}
              className="card card--interactive"
              style={{ padding: 'var(--space-4)', textAlign: 'left', borderColor: form.values.intent === option.value ? 'var(--brand)' : undefined, boxShadow: form.values.intent === option.value ? 'var(--ring)' : undefined }}
              onClick={() => form.set('intent', option.value)}
            >
              <option.icon size={18} style={{ color: 'var(--brand)' }} />
              <strong style={{ display: 'block', marginTop: 8, fontSize: 'var(--text-sm)' }}>{option.label}</strong>
            </button>
          ))}
        </div>
        <Field label="Full name" error={form.errors.name} required>
          <Input autoComplete="name" icon={UserRound} {...form.bind('name')} />
        </Field>
        <Field label="Email" error={form.errors.email} required>
          <Input type="email" autoComplete="email" icon={Mail} {...form.bind('email')} />
        </Field>
        <Field label="Password" hint="At least 8 characters with letters and numbers." error={form.errors.password} required>
          <Input type="password" autoComplete="new-password" icon={Lock} {...form.bind('password')} />
        </Field>
        <Button type="submit" variant="primary" size="lg" block loading={pending}>Create account</Button>
      </form>
    </AuthLayout>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);
  const toast = useToast();

  const submit = async (event) => {
    event.preventDefault();
    setPending(true);
    try {
      await api.post('/auth/forgot-password', { email });
      setDone(true);
    } catch (error) {
      toast.fromError(error, 'Could not send reset link');
    } finally {
      setPending(false);
    }
  };

  return (
    <AuthLayout title="Reset your password" lead="We'll send a reset link to your email address." footer={<Link to="/login" className="row" style={{ justifyContent: 'center', gap: 6 }}><ArrowLeft size={14} /> Back to sign in</Link>}>
      {done ? (
        <Alert tone="success" icon={CheckCircle2} title="Check your email">
          If an account exists for {email}, a reset link is on its way. The link expires in 30 minutes.
        </Alert>
      ) : (
        <form className="stack" onSubmit={submit}>
          <Field label="Email" required>
            <Input type="email" autoComplete="email" icon={Mail} value={email} onChange={(event) => setEmail(event.target.value)} autoFocus />
          </Field>
          <Button type="submit" variant="primary" size="lg" block loading={pending}>Send reset link</Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const form = useForm({ password: '', confirm: '' });
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);
  const token = params.get('token') || '';
  const email = params.get('email') || '';

  const submit = async (event) => {
    event.preventDefault();
    if (form.values.password !== form.values.confirm) {
      form.setErrors({ confirm: 'Passwords do not match' });
      return;
    }
    setPending(true);
    setError(null);
    try {
      await api.post('/auth/reset-password', { email, token, newPassword: form.values.password });
      toast.success('Password updated', 'Sign in with your new password.');
      navigate('/login', { replace: true });
    } catch (err) {
      if (err.fieldErrors?.newPassword) form.setErrors({ password: err.fieldErrors.newPassword });
      else setError(err);
    } finally {
      setPending(false);
    }
  };

  if (!token || !email) {
    return (
      <AuthLayout title="Invalid reset link" footer={<Link to="/forgot-password">Request a new link</Link>}>
        <Alert tone="danger">This link is incomplete. Open the link from your email, or request a new one.</Alert>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Choose a new password" lead={`For ${email}`}>
      <form className="stack" onSubmit={submit} noValidate>
        {error && <Alert tone="danger">{error.message} <Link to="/forgot-password">Request a new link</Link>.</Alert>}
        <Field label="New password" hint="At least 8 characters with letters and numbers." error={form.errors.password} required>
          <Input type="password" autoComplete="new-password" icon={Lock} {...form.bind('password')} autoFocus />
        </Field>
        <Field label="Confirm password" error={form.errors.confirm} required>
          <Input type="password" autoComplete="new-password" icon={Lock} {...form.bind('confirm')} />
        </Field>
        <Button type="submit" variant="primary" size="lg" block loading={pending}>Update password</Button>
      </form>
    </AuthLayout>
  );
}

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const [state, setState] = useState({ status: 'loading' });
  useEffect(() => {
    const token = params.get('token');
    if (!token) {
      setState({ status: 'error', message: 'This verification link is incomplete.' });
      return;
    }
    api.post('/auth/verify-email', { token }).then(() => setState({ status: 'done' })).catch((error) => setState({ status: 'error', message: error.message }));
  }, [params]);
  return (
    <AuthLayout title="Email verification" footer={<Link to="/">Continue to Veylora</Link>}>
      {state.status === 'loading' && <Spinner label="Verifying" />}
      {state.status === 'done' && <Alert tone="success" icon={CheckCircle2}>Your email address is verified.</Alert>}
      {state.status === 'error' && <Alert tone="danger">{state.message}</Alert>}
    </AuthLayout>
  );
}

export function AcceptInvitePage() {
  const [params] = useSearchParams();
  const { isAuthenticated, user, refresh, status } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const token = params.get('token') || '';
  const [invite, setInvite] = useState({ loading: true });
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!token) return setInvite({ loading: false, error: { message: 'This invitation link is incomplete.' } });
    api.get('/invitations/preview', { token }).then((data) => setInvite({ loading: false, data })).catch((error) => setInvite({ loading: false, error }));
    return undefined;
  }, [token]);

  const accept = async () => {
    setPending(true);
    try {
      const business = await api.post('/invitations/accept', { token });
      await refresh();
      toast.success(`Welcome to ${business.name}`);
      navigate(`/app/${business._id}`, { replace: true });
    } catch (error) {
      toast.fromError(error, 'Could not accept the invitation');
    } finally {
      setPending(false);
    }
  };

  const next = encodeURIComponent(`/invitations/accept?token=${token}`);
  return (
    <AuthLayout title="Team invitation">
      {invite.loading || status === 'loading' ? (
        <Spinner />
      ) : invite.error ? (
        <Alert tone="danger">{invite.error.status === 404 ? 'This invitation is invalid or has expired. Ask for a new one.' : invite.error.message}</Alert>
      ) : (
        <div className="stack">
          <div className="card card--pad">
            <p className="muted">You've been invited to join</p>
            <h2 style={{ fontSize: 'var(--text-xl)', marginTop: 4 }}>{invite.data.business?.name}</h2>
            <p className="muted" style={{ marginTop: 8 }}>as <strong>{invite.data.roleName}</strong> · sent to {invite.data.email}</p>
          </div>
          {!isAuthenticated ? (
            <div className="stack stack--sm">
              <Button variant="primary" size="lg" block to={`/register?next=${next}`}>Create an account to accept</Button>
              <Button size="lg" block to={`/login?next=${next}`}>I already have an account</Button>
            </div>
          ) : user.email !== invite.data.email ? (
            <Alert tone="warning">You're signed in as {user.email}. Sign in with {invite.data.email} to accept this invitation.</Alert>
          ) : (
            <Button variant="primary" size="lg" block loading={pending} onClick={accept}>Accept invitation</Button>
          )}
        </div>
      )}
    </AuthLayout>
  );
}
