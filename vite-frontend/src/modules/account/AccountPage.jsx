import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { KeyRound, LogOut, MapPin, Monitor, Moon, Palette, Plus, Sun, Trash2, UserRound, Smartphone } from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../app/providers/AuthProvider';
import { useTheme } from '../../app/providers/ThemeProvider';
import { useToast, useConfirm } from '../../app/providers/FeedbackProvider';
import { useQuery } from '../../hooks';
import { Button } from '../../components/ui/Button';
import { Field, Input, Segmented, Switch, useForm } from '../../components/ui/Field';
import { Alert, Avatar, Badge, Card, EmptyState, PageHeader, Skeleton, Tabs } from '../../components/ui/Display';
import { Dialog } from '../../components/ui/Dialog';
import { formatDateTime, formatRelative } from '../../utils/format';
import { AUDIT_ACTION_LABELS } from '../../constants/status';

function ProfileTab() {
  const { user, updateUser } = useAuth();
  const toast = useToast();
  const form = useForm({ name: user.name, phone: user.phone || '' });
  const [pending, setPending] = useState(false);
  const save = async (event) => {
    event.preventDefault();
    setPending(true);
    try {
      updateUser(await api.patch('/me/profile', form.values));
      toast.success('Profile saved');
    } catch (error) {
      if (!form.applyServerErrors(error)) toast.fromError(error, 'Could not save profile');
    } finally {
      setPending(false);
    }
  };
  const upload = async (file) => {
    if (!file) return;
    try {
      const result = await api.upload('/me/avatar', file);
      updateUser({ avatarUrl: result.url });
      toast.success('Photo updated');
    } catch (error) {
      toast.fromError(error, 'Upload failed');
    }
  };
  return (
    <Card title="Profile" subtitle="How businesses see you on orders.">
      <form className="stack" onSubmit={save}>
        <div className="row">
          <Avatar name={user.name} src={user.avatarUrl} size="lg" />
          <label className="btn btn--secondary btn--sm">
            Change photo
            <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(event) => upload(event.target.files?.[0])} />
          </label>
        </div>
        <div className="form-grid">
          <Field label="Full name" error={form.errors.name} required><Input {...form.bind('name')} autoComplete="name" /></Field>
          <Field label="Phone" error={form.errors.phone}><Input type="tel" {...form.bind('phone')} autoComplete="tel" /></Field>
          <Field label="Email" hint={user.emailVerified ? 'Verified' : 'Not verified yet'} className="span-2"><Input value={user.email} disabled /></Field>
        </div>
        <div><Button type="submit" variant="primary" loading={pending}>Save changes</Button></div>
      </form>
    </Card>
  );
}

function AddressesTab() {
  const { user, updateUser } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(null);
  const form = useForm({ label: 'Home', line1: '', area: '', city: '', phone: '', isDefault: false });
  const open = (address) => {
    form.setValues(address ? { label: address.label, line1: address.line1, area: address.area, city: address.city, phone: address.phone, isDefault: address.isDefault } : { label: 'Home', line1: '', area: '', city: '', phone: '', isDefault: !user.addresses?.length });
    form.setErrors({});
    setEditing(address || 'new');
  };
  const save = async () => {
    try {
      const addresses = editing === 'new' ? await api.post('/me/addresses', form.values) : await api.patch(`/me/addresses/${editing._id}`, form.values);
      updateUser({ addresses });
      setEditing(null);
      toast.success('Address saved');
    } catch (error) {
      if (!form.applyServerErrors(error)) toast.fromError(error, 'Could not save address');
    }
  };
  const remove = async (address) => {
    if (!(await confirm({ title: 'Delete this address?', confirmLabel: 'Delete', tone: 'danger' }))) return;
    try {
      updateUser({ addresses: await api.delete(`/me/addresses/${address._id}`) });
    } catch (error) {
      toast.fromError(error, 'Could not delete address');
    }
  };
  return (
    <Card title="Saved addresses" actions={<Button size="sm" icon={Plus} onClick={() => open(null)}>Add address</Button>} padded={!user.addresses?.length}>
      {!user.addresses?.length ? (
        <EmptyState icon={MapPin} title="No saved addresses" description="Save an address to check out faster." />
      ) : (
        <ul className="list-plain">
          {user.addresses.map((address) => (
            <li key={address._id} className="data-card" style={{ display: 'flex' }}>
              <div className="data-card__body">
                <div className="data-card__title"><span>{address.label} {address.isDefault && <Badge tone="accent">Default</Badge>}</span></div>
                <span className="muted" style={{ fontSize: 'var(--text-sm)' }}>{[address.line1, address.area, address.city].filter(Boolean).join(', ')}</span>
              </div>
              <Button size="sm" onClick={() => open(address)}>Edit</Button>
              <Button size="sm" variant="ghost" iconOnly icon={Trash2} onClick={() => remove(address)} aria-label="Delete address" />
            </li>
          ))}
        </ul>
      )}
      <Dialog open={Boolean(editing)} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add address' : 'Edit address'} footer={<><Button onClick={() => setEditing(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
        <div className="form-grid">
          <Field label="Label" error={form.errors.label}><Input {...form.bind('label')} /></Field>
          <Field label="Phone" error={form.errors.phone}><Input type="tel" {...form.bind('phone')} /></Field>
          <Field label="Street address" className="span-2" error={form.errors.line1} required><Input {...form.bind('line1')} /></Field>
          <Field label="Area" error={form.errors.area}><Input {...form.bind('area')} /></Field>
          <Field label="City" error={form.errors.city}><Input {...form.bind('city')} /></Field>
          <div className="span-2"><Switch checked={form.values.isDefault} onChange={(value) => form.set('isDefault', value)} label="Use as default address" /></div>
        </div>
      </Dialog>
    </Card>
  );
}

function SecurityTab() {
  const toast = useToast();
  const { logout } = useAuth();
  const form = useForm({ currentPassword: '', newPassword: '' });
  const [pending, setPending] = useState(false);
  const sessions = useQuery((signal) => api.get('/auth/sessions', null, { signal }), []);
  const history = useQuery((signal) => api.get('/auth/login-history', null, { signal }), []);

  const change = async (event) => {
    event.preventDefault();
    setPending(true);
    try {
      await api.post('/auth/change-password', form.values);
      form.setValues({ currentPassword: '', newPassword: '' });
      toast.success('Password changed', 'Other devices were signed out.');
      sessions.reload();
    } catch (error) {
      if (!form.applyServerErrors(error)) toast.fromError(error, 'Could not change password');
    } finally {
      setPending(false);
    }
  };
  const revoke = async (session) => {
    try {
      await api.delete(`/auth/sessions/${session._id}`);
      if (session.current) await logout();
      else sessions.reload();
    } catch (error) {
      toast.fromError(error, 'Could not sign out session');
    }
  };
  return (
    <div className="stack">
      <Card title="Change password">
        <form className="stack" onSubmit={change}>
          <div className="form-grid">
            <Field label="Current password" error={form.errors.currentPassword} required><Input type="password" autoComplete="current-password" {...form.bind('currentPassword')} /></Field>
            <Field label="New password" hint="At least 8 characters with letters and numbers." error={form.errors.newPassword} required><Input type="password" autoComplete="new-password" {...form.bind('newPassword')} /></Field>
          </div>
          <div><Button type="submit" variant="primary" icon={KeyRound} loading={pending}>Update password</Button></div>
        </form>
      </Card>
      <Card title="Active sessions" subtitle="Devices currently signed in to your account." padded={false}
        actions={<Button size="sm" icon={LogOut} onClick={async () => { await api.post('/auth/sessions/revoke-others'); sessions.reload(); toast.success('Signed out other sessions'); }}>Sign out others</Button>}>
        {sessions.loading && !sessions.data ? <div className="card__body"><Skeleton height={60} /></div> : (
          <ul className="list-plain">
            {(sessions.data || []).map((session) => (
              <li key={session._id} className="data-card" style={{ display: 'flex', alignItems: 'center' }}>
                <Smartphone size={18} className="subtle" />
                <div className="data-card__body">
                  <div className="data-card__title"><span className="truncate">{session.userAgent || 'Unknown device'}</span>{session.current && <Badge tone="success">This device</Badge>}</div>
                  <span className="subtle" style={{ fontSize: 'var(--text-sm)' }}>{session.ip} · last active {formatRelative(session.lastUsedAt)}</span>
                </div>
                <Button size="sm" onClick={() => revoke(session)}>Sign out</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Login history" padded={false}>
        {history.loading && !history.data ? <div className="card__body"><Skeleton height={80} /></div> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Event</th><th>When</th><th>IP address</th></tr></thead>
              <tbody>
                {(history.data || []).map((entry) => (
                  <tr key={entry._id}>
                    <td><Badge tone={entry.action.includes('failed') || entry.action.includes('blocked') || entry.action.includes('reuse') ? 'danger' : undefined}>{AUDIT_ACTION_LABELS[entry.action] || entry.action}</Badge></td>
                    <td className="nowrap">{formatDateTime(entry.createdAt)}</td>
                    <td className="mono">{entry.ip || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function PreferencesTab() {
  const { user, updateUser } = useAuth();
  const { mode, setMode } = useTheme();
  const toast = useToast();
  const prefs = user.preferences?.notifications || {};
  const save = async (patch) => {
    try {
      updateUser(await api.patch('/me/profile', { preferences: patch }));
    } catch (error) {
      toast.fromError(error, 'Could not save preferences');
    }
  };
  return (
    <div className="stack">
      <Card title="Appearance">
        <Segmented label="Theme" value={mode} onChange={(value) => { setMode(value); save({ theme: value }); }} options={[{ value: 'light', label: 'Light', icon: Sun }, { value: 'dark', label: 'Dark', icon: Moon }, { value: 'system', label: 'System', icon: Monitor }]} />
      </Card>
      <Card title="Notifications">
        <div className="stack">
          <Switch checked={prefs.inApp !== false} onChange={(value) => save({ notifications: { inApp: value } })} label="In-app notifications" description="Show alerts in the notification center." />
          <Switch checked={prefs.orderUpdates !== false} onChange={(value) => save({ notifications: { orderUpdates: value } })} label="Order updates" description="Notify me when a business updates my order." />
          <Switch checked={Boolean(prefs.email)} onChange={(value) => save({ notifications: { email: value } })} label="Email notifications" description="Requires an email provider to be configured on this platform." />
          <Switch checked={Boolean(prefs.marketing)} onChange={(value) => save({ notifications: { marketing: value } })} label="Offers and promotions" />
        </div>
      </Card>
    </div>
  );
}

export function AccountPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'profile';
  const { user } = useAuth();
  return (
    <div className="stack">
      <PageHeader title="Account" description={user.email} />
      {!user.emailVerified && (
        <Alert tone="info" title="Verify your email">
          We sent a verification link when you signed up. <button type="button" className="btn btn--ghost btn--sm" onClick={() => api.post('/auth/resend-verification').catch(() => {})}>Resend link</button>
        </Alert>
      )}
      <Tabs label="Account sections" value={tab} onChange={(value) => setParams({ tab: value })} tabs={[
        { value: 'profile', label: 'Profile', icon: UserRound },
        { value: 'addresses', label: 'Addresses', icon: MapPin },
        { value: 'security', label: 'Security', icon: KeyRound },
        { value: 'preferences', label: 'Preferences', icon: Palette }
      ]} />
      {tab === 'profile' && <ProfileTab />}
      {tab === 'addresses' && <AddressesTab />}
      {tab === 'security' && <SecurityTab />}
      {tab === 'preferences' && <PreferencesTab />}
    </div>
  );
}
