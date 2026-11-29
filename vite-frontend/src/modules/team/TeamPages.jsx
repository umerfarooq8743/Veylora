import { useState } from 'react';
import { Copy, MapPin, Plus, ShieldCheck, Trash2, UserPlus, UserRoundCog, Lock } from 'lucide-react';
import { api } from '../../api/client';
import { useWorkspace } from '../../app/providers/WorkspaceProvider';
import { useAuth } from '../../app/providers/AuthProvider';
import { useToast, useConfirm } from '../../app/providers/FeedbackProvider';
import { useQuery } from '../../hooks';
import { Button } from '../../components/ui/Button';
import { Checkbox, Field, Input, Select, Switch, useForm } from '../../components/ui/Field';
import { Alert, Avatar, Badge, Card, EmptyState, PageHeader, Skeleton } from '../../components/ui/Display';
import { Dialog } from '../../components/ui/Dialog';
import { DataTable } from '../../components/tables/DataTable';
import { MEMBER_STATUS } from '../../constants/status';
import { formatRelative } from '../../utils/format';

function BranchPicker({ value, onChange }) {
  const ws = useWorkspace();
  if (ws.branches.length <= 1) return null;
  return (
    <Field label="Branch access" hint="Leave all unchecked for access to every branch.">
      <div className="stack stack--sm">
        {ws.branches.map((branch) => (
          <Checkbox key={branch._id} checked={value.includes(branch._id)} onChange={(checked) => onChange(checked ? [...value, branch._id] : value.filter((id) => id !== branch._id))} label={branch.name} />
        ))}
      </div>
    </Field>
  );
}

export function TeamPage() {
  const ws = useWorkspace();
  const { user } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const members = useQuery((signal) => api.list(`/businesses/${ws.businessId}/team/members`, { limit: 100 }, { signal }), [ws.businessId]);
  const roles = useQuery((signal) => api.get(`/businesses/${ws.businessId}/team/roles`, null, { signal }), [ws.businessId]);
  const [inviting, setInviting] = useState(false);
  const [inviteResult, setInviteResult] = useState(null);
  const [editing, setEditing] = useState(null);
  const form = useForm({ email: '', role: 'chef', customRoleId: '', branchIds: [] });
  const canManage = ws.can('team.manage');

  const roleOptions = [
    ...(roles.data?.system || []).filter((role) => role.key !== 'owner' && (role.key !== 'admin' || ws.role === 'owner' || ws.role === 'platform_admin')).map((role) => ({ value: role.key, label: role.name })),
    ...(roles.data?.custom || []).map((role) => ({ value: `custom:${role._id}`, label: `${role.name} (custom)` }))
  ];
  const splitRole = (value) => (value.startsWith('custom:') ? { role: 'custom', customRoleId: value.slice(7) } : { role: value });

  const invite = async () => {
    try {
      const result = await api.post(`/businesses/${ws.businessId}/team/invitations`, { email: form.values.email, branchIds: form.values.branchIds, ...splitRole(form.values.role) });
      setInviteResult(result);
      members.reload();
    } catch (err) {
      if (!form.applyServerErrors(err)) toast.fromError(err, 'Could not send invitation');
    }
  };
  const saveMember = async () => {
    try {
      await api.patch(`/businesses/${ws.businessId}/team/members/${editing._id}`, { ...splitRole(editing.roleValue), branchIds: editing.branchIds, status: editing.status === 'invited' ? undefined : editing.status });
      setEditing(null);
      members.reload();
      toast.success('Member updated');
    } catch (err) {
      toast.fromError(err, 'Could not update member');
    }
  };
  const remove = async (member) => {
    if (!(await confirm({ title: member.status === 'invited' ? 'Revoke invitation?' : `Remove ${member.user?.name || member.email}?`, description: 'They immediately lose access to this business.', confirmLabel: 'Remove', tone: 'danger' }))) return;
    try {
      await api.delete(`/businesses/${ws.businessId}/team/members/${member._id}`);
      members.reload();
    } catch (err) {
      toast.fromError(err, 'Could not remove member');
    }
  };

  return (
    <div>
      <PageHeader title="Team" description="People who can work in this business and what they can do." actions={canManage && <Button variant="primary" icon={UserPlus} onClick={() => { form.setValues({ email: '', role: 'chef', customRoleId: '', branchIds: [] }); form.setErrors({}); setInviteResult(null); setInviting(true); }}>Invite member</Button>} />
      <DataTable
        id="team"
        columns={[
          { key: 'name', header: 'Member', mobile: 'title', render: (member) => <span className="row row--nowrap" style={{ gap: 10 }}><Avatar name={member.user?.name || member.email} src={member.user?.avatarUrl} size="sm" /><span><strong>{member.user?.name || 'Pending invitation'}</strong><span className="subtle" style={{ display: 'block', fontSize: 'var(--text-xs)' }}>{member.email}</span></span></span> },
          { key: 'role', header: 'Role', render: (member) => <Badge tone={member.role === 'owner' ? 'accent' : undefined}>{member.roleName}</Badge> },
          { key: 'branches', header: 'Branches', defaultHidden: ws.branches.length <= 1, render: (member) => (member.branchIds.length ? member.branchIds.map((id) => ws.branches.find((branch) => branch._id === id)?.name).filter(Boolean).join(', ') : 'All') },
          { key: 'status', header: 'Status', render: (member) => <Badge tone={MEMBER_STATUS[member.status]?.tone}>{MEMBER_STATUS[member.status]?.label}</Badge> },
          { key: 'lastLogin', header: 'Last active', render: (member) => (member.user?.lastLoginAt ? formatRelative(member.user.lastLoginAt) : '—') },
          {
            key: 'actions', header: '',
            render: (member) => canManage && member.role !== 'owner' && member.user?._id !== user._id && (
              <span className="row row--nowrap">
                {member.status !== 'invited' && <Button size="sm" onClick={() => setEditing({ ...member, roleValue: member.role === 'custom' ? `custom:${member.customRoleId}` : member.role })}>Edit</Button>}
                <Button size="sm" variant="ghost" iconOnly icon={Trash2} aria-label="Remove member" onClick={() => remove(member)} />
              </span>
            )
          }
        ]}
        rows={members.data?.items || []}
        loading={members.loading}
        error={members.error}
        onRetry={members.reload}
        empty={<EmptyState icon={UserRoundCog} title="Just you so far" description="Invite chefs, managers and delivery staff." />}
      />

      <Dialog open={inviting} onClose={() => setInviting(false)} title="Invite a team member" description="They'll join with the role you choose. You can change it later."
        footer={inviteResult ? <Button variant="primary" onClick={() => setInviting(false)}>Done</Button> : <><Button onClick={() => setInviting(false)}>Cancel</Button><Button variant="primary" onClick={invite}>Send invitation</Button></>}>
        {inviteResult ? (
          <div className="stack">
            {inviteResult.emailDelivered ? <Alert tone="success">Invitation email sent to {form.values.email}.</Alert> : (
              <>
                <Alert tone="info" title="Share this invitation link">No email provider is configured on this platform, so the invitation was not emailed. Send this link to {form.values.email}. It expires in 7 days and only works for that email address.</Alert>
                {inviteResult.inviteUrl && <div className="row row--nowrap"><Input readOnly value={inviteResult.inviteUrl} onFocus={(event) => event.target.select()} aria-label="Invitation link" /><Button icon={Copy} onClick={() => navigator.clipboard?.writeText(inviteResult.inviteUrl).then(() => toast.success('Link copied'))}>Copy</Button></div>}
              </>
            )}
          </div>
        ) : (
          <div className="stack">
            <Field label="Email" error={form.errors.email} required><Input type="email" {...form.bind('email')} autoFocus /></Field>
            <Field label="Role" error={form.errors.role || form.errors.customRoleId}><Select {...form.bind('role')} options={roleOptions} /></Field>
            <p className="subtle" style={{ fontSize: 'var(--text-sm)' }}>{roles.data?.system?.find((role) => role.key === form.values.role)?.description}</p>
            <BranchPicker value={form.values.branchIds} onChange={(branchIds) => form.set('branchIds', branchIds)} />
          </div>
        )}
      </Dialog>

      <Dialog open={Boolean(editing)} onClose={() => setEditing(null)} title={`Edit ${editing?.user?.name || ''}`} footer={<><Button onClick={() => setEditing(null)}>Cancel</Button><Button variant="primary" onClick={saveMember}>Save</Button></>}>
        {editing && (
          <div className="stack">
            <Field label="Role"><Select value={editing.roleValue} onChange={(event) => setEditing({ ...editing, roleValue: event.target.value })} options={roleOptions} /></Field>
            <BranchPicker value={editing.branchIds} onChange={(branchIds) => setEditing({ ...editing, branchIds })} />
            <Switch checked={editing.status === 'active'} onChange={(value) => setEditing({ ...editing, status: value ? 'active' : 'disabled' })} label="Active" description="Disabled members cannot access this business." />
          </div>
        )}
      </Dialog>
    </div>
  );
}

function PermissionGrid({ groups, can, selected, onToggle, readOnly }) {
  return (
    <div className="stack">
      {groups.map((group) => (
        <fieldset key={group.key} style={{ border: 0, margin: 0, padding: 0 }}>
          <legend className="section-title" style={{ fontSize: 'var(--text-sm)', marginBottom: 8 }}>{group.label}</legend>
          <div className="grid grid--2" style={{ gap: 8 }}>
            {Object.entries(group.permissions).map(([key, label]) => (
              <Checkbox key={key} checked={selected.includes(key)} disabled={readOnly || !can(key)} onChange={() => onToggle?.(key)} label={<span>{label} <span className="subtle mono" style={{ fontSize: 11 }}>{key}</span></span>} />
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

export function RolesPage() {
  const ws = useWorkspace();
  const toast = useToast();
  const confirm = useConfirm();
  const roles = useQuery((signal) => api.get(`/businesses/${ws.businessId}/team/roles`, null, { signal }), [ws.businessId]);
  const metadata = useQuery((signal) => api.get('/businesses/metadata', null, { signal }), []);
  const [editing, setEditing] = useState(null);
  const [viewing, setViewing] = useState(null);

  const save = async () => {
    const body = { name: editing.name, description: editing.description, permissions: editing.permissions };
    try {
      if (editing._id) await api.patch(`/businesses/${ws.businessId}/team/roles/${editing._id}`, body);
      else await api.post(`/businesses/${ws.businessId}/team/roles`, body);
      setEditing(null);
      roles.reload();
      toast.success('Role saved');
    } catch (err) {
      toast.fromError(err, 'Could not save role');
    }
  };
  const remove = async (role) => {
    if (!(await confirm({ title: `Delete ${role.name}?`, confirmLabel: 'Delete', tone: 'danger' }))) return;
    try {
      await api.delete(`/businesses/${ws.businessId}/team/roles/${role._id}`);
      roles.reload();
    } catch (err) {
      toast.fromError(err, 'Could not delete role');
    }
  };

  if (roles.loading && !roles.data) return <Skeleton height={400} />;
  return (
    <div className="stack">
      <PageHeader title="Roles & permissions" description="System roles cover common jobs. Create custom roles for anything else. You can only grant permissions you hold." actions={<Button variant="primary" icon={Plus} onClick={() => setEditing({ name: '', description: '', permissions: [] })}>New custom role</Button>} />
      <Card title="System roles" padded={false}>
        <ul className="list-plain">
          {(roles.data?.system || []).map((role) => (
            <li key={role.key} className="data-card" style={{ display: 'flex', alignItems: 'center' }}>
              <ShieldCheck size={18} className="subtle" />
              <div className="data-card__body"><div className="data-card__title"><span>{role.name}</span><Badge>{role.memberCount} member{role.memberCount === 1 ? '' : 's'}</Badge></div><span className="subtle" style={{ fontSize: 'var(--text-sm)' }}>{role.description}</span></div>
              <Button size="sm" icon={Lock} onClick={() => setViewing(role)}>View</Button>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Custom roles" padded={!roles.data?.custom?.length}>
        {!roles.data?.custom?.length ? <EmptyState icon={ShieldCheck} title="No custom roles" description="Combine exactly the permissions a job needs." /> : (
          <ul className="list-plain">
            {roles.data.custom.map((role) => (
              <li key={role._id} className="data-card" style={{ display: 'flex', alignItems: 'center' }}>
                <div className="data-card__body"><div className="data-card__title"><span>{role.name}</span><Badge>{role.permissions.length} permissions · {role.memberCount} members</Badge></div>{role.description && <span className="subtle" style={{ fontSize: 'var(--text-sm)' }}>{role.description}</span>}</div>
                <Button size="sm" onClick={() => setEditing({ ...role })}>Edit</Button>
                <Button size="sm" variant="ghost" iconOnly icon={Trash2} aria-label={`Delete ${role.name}`} onClick={() => remove(role)} />
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Dialog open={Boolean(viewing)} onClose={() => setViewing(null)} size="lg" title={viewing?.name} description={viewing?.description}>
        {viewing && <PermissionGrid groups={metadata.data?.permissions || []} can={ws.can} selected={viewing.permissions} readOnly />}
      </Dialog>
      <Dialog open={Boolean(editing)} onClose={() => setEditing(null)} size="lg" title={editing?._id ? `Edit ${editing.name}` : 'New custom role'} footer={<><Button onClick={() => setEditing(null)}>Cancel</Button><Button variant="primary" disabled={!editing?.name?.trim() || !editing?.permissions?.length} onClick={save}>Save role</Button></>}>
        {editing && (
          <div className="stack">
            <div className="form-grid">
              <Field label="Name" required><Input value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} /></Field>
              <Field label="Description"><Input value={editing.description} onChange={(event) => setEditing({ ...editing, description: event.target.value })} /></Field>
            </div>
            <PermissionGrid groups={metadata.data?.permissions || []} can={ws.can} selected={editing.permissions} onToggle={(key) => setEditing({ ...editing, permissions: editing.permissions.includes(key) ? editing.permissions.filter((item) => item !== key) : [...editing.permissions, key] })} />
          </div>
        )}
      </Dialog>
    </div>
  );
}

const EMPTY_BRANCH = { name: '', code: '', phone: '', address: { line1: '', city: '', postalCode: '' }, isDefault: false, status: 'active', deliveryZones: [] };

export function BranchesPage() {
  const ws = useWorkspace();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, loading, error, reload } = useQuery((signal) => api.list(`/businesses/${ws.businessId}/branches`, { limit: 100 }, { signal }), [ws.businessId]);
  const [editing, setEditing] = useState(null);
  const [errors, setErrors] = useState({});
  const canManage = ws.can('branches.manage');

  const save = async () => {
    const { _id, businessId, createdAt, updatedAt, __v, ...body } = editing;
    body.deliveryZones = body.deliveryZones.map((zone) => ({ ...zone, fee: Number(zone.fee) || 0, minimumOrder: Number(zone.minimumOrder) || 0, estimatedMinutes: Number(zone.estimatedMinutes) || 45, areas: typeof zone.areas === 'string' ? zone.areas.split(',').map((area) => area.trim()).filter(Boolean) : zone.areas }));
    try {
      if (_id) await api.patch(`/businesses/${ws.businessId}/branches/${_id}`, body);
      else await api.post(`/businesses/${ws.businessId}/branches`, body);
      setEditing(null);
      reload();
      ws.reload();
      toast.success('Branch saved');
    } catch (err) {
      setErrors(err.fieldErrors || {});
      toast.fromError(err, 'Could not save branch');
    }
  };
  const remove = async (branch) => {
    if (!(await confirm({ title: `Delete ${branch.name}?`, description: 'Branches with orders cannot be deleted — deactivate them instead.', confirmLabel: 'Delete', tone: 'danger' }))) return;
    try {
      await api.delete(`/businesses/${ws.businessId}/branches/${branch._id}`);
      reload();
      ws.reload();
    } catch (err) {
      toast.fromError(err, 'Could not delete branch');
    }
  };
  const setZone = (index, patch) => setEditing({ ...editing, deliveryZones: editing.deliveryZones.map((zone, i) => (i === index ? { ...zone, ...patch } : zone)) });

  return (
    <div>
      <PageHeader title="Branches" description="Locations that fulfil orders, each with its own stock and delivery zones." actions={canManage && <Button variant="primary" icon={Plus} onClick={() => { setErrors({}); setEditing({ ...EMPTY_BRANCH }); }}>New branch</Button>} />
      <DataTable
        id="branches"
        columns={[
          { key: 'name', header: 'Branch', mobile: 'title', render: (branch) => <span><strong>{branch.name}</strong> <span className="subtle mono">{branch.code}</span> {branch.isDefault && <Badge tone="accent">Default</Badge>}</span> },
          { key: 'address', header: 'Address', render: (branch) => [branch.address?.line1, branch.address?.city].filter(Boolean).join(', ') || '—' },
          { key: 'zones', header: 'Delivery zones', render: (branch) => branch.deliveryZones.filter((zone) => zone.active).length || 'Default fee' },
          { key: 'status', header: 'Status', render: (branch) => <Badge tone={branch.status === 'active' ? 'success' : undefined}>{branch.status === 'active' ? 'Active' : 'Inactive'}</Badge> },
          { key: 'actions', header: '', render: (branch) => canManage && <span className="row row--nowrap"><Button size="sm" onClick={() => { setErrors({}); setEditing({ ...branch, deliveryZones: branch.deliveryZones.map((zone) => ({ ...zone, areas: zone.areas.join(', ') })) }); }}>Edit</Button>{!branch.isDefault && <Button size="sm" variant="ghost" iconOnly icon={Trash2} aria-label={`Delete ${branch.name}`} onClick={() => remove(branch)} />}</span> }
        ]}
        rows={data?.items || []}
        loading={loading}
        error={error}
        onRetry={reload}
        empty={<EmptyState icon={MapPin} title="No branches" />}
      />
      <Dialog open={Boolean(editing)} onClose={() => setEditing(null)} size="lg" title={editing?._id ? `Edit ${editing.name}` : 'New branch'} footer={<><Button onClick={() => setEditing(null)}>Cancel</Button><Button variant="primary" onClick={save}>Save branch</Button></>}>
        {editing && (
          <div className="stack">
            <div className="form-grid">
              <Field label="Name" error={errors.name} required><Input value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} /></Field>
              <Field label="Code" hint="Short unique code, e.g. NORTH" error={errors.code} required><Input value={editing.code} onChange={(event) => setEditing({ ...editing, code: event.target.value.toUpperCase() })} /></Field>
              <Field label="Phone"><Input type="tel" value={editing.phone} onChange={(event) => setEditing({ ...editing, phone: event.target.value })} /></Field>
              <Field label="City"><Input value={editing.address?.city || ''} onChange={(event) => setEditing({ ...editing, address: { ...editing.address, city: event.target.value } })} /></Field>
              <Field label="Address" className="span-2"><Input value={editing.address?.line1 || ''} onChange={(event) => setEditing({ ...editing, address: { ...editing.address, line1: event.target.value } })} /></Field>
              <Switch checked={editing.isDefault} disabled={editing._id && editing.isDefault} onChange={(value) => setEditing({ ...editing, isDefault: value })} label="Default branch" description="Used for storefront orders and stock." />
              <Switch checked={editing.status === 'active'} disabled={editing.isDefault} onChange={(value) => setEditing({ ...editing, status: value ? 'active' : 'inactive' })} label="Active" />
            </div>
            <div className="row row--between"><h3 className="section-title">Delivery zones</h3><Button size="sm" icon={Plus} onClick={() => setEditing({ ...editing, deliveryZones: [...editing.deliveryZones, { name: '', areas: '', fee: 0, minimumOrder: 0, estimatedMinutes: 45, active: true }] })}>Add zone</Button></div>
            {editing.deliveryZones.length === 0 && <p className="subtle" style={{ fontSize: 'var(--text-sm)' }}>Without zones, the default delivery fee from Settings → Delivery applies.</p>}
            {editing.deliveryZones.map((zone, index) => (
              <div key={zone._id || index} className="card card--pad" style={{ background: 'var(--surface-2)' }}>
                <div className="form-grid">
                  <Field label="Zone name"><Input value={zone.name} onChange={(event) => setZone(index, { name: event.target.value })} /></Field>
                  <Field label="Areas (comma separated)"><Input value={zone.areas} onChange={(event) => setZone(index, { areas: event.target.value })} /></Field>
                  <Field label="Fee"><Input type="number" min="0" value={zone.fee} onChange={(event) => setZone(index, { fee: event.target.value })} /></Field>
                  <Field label="Minimum order"><Input type="number" min="0" value={zone.minimumOrder} onChange={(event) => setZone(index, { minimumOrder: event.target.value })} /></Field>
                  <Field label="Estimate (minutes)"><Input type="number" min="0" value={zone.estimatedMinutes} onChange={(event) => setZone(index, { estimatedMinutes: event.target.value })} /></Field>
                  <div className="row" style={{ alignItems: 'flex-end' }}>
                    <Switch checked={zone.active} onChange={(value) => setZone(index, { active: value })} label="Active" />
                    <Button variant="ghost" icon={Trash2} onClick={() => setEditing({ ...editing, deliveryZones: editing.deliveryZones.filter((_, i) => i !== index) })}>Remove</Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </Dialog>
    </div>
  );
}
