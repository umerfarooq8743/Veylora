const h = require('../helpers');
const { Business, Membership, AuditLog } = require('../../src/models');

beforeAll(h.connect);
afterAll(h.disconnect);
beforeEach(h.reset);

describe('business onboarding', () => {
  it('creates a business with owner membership, default branch and type categories', async () => {
    const owner = await h.registerUser();
    const business = await h.createBusiness(owner, { name: 'Ayesha Kitchen', type: 'home_chef' });
    expect(business.status).toBe('active');
    const context = await h.businessContext(owner, business._id);
    expect(context.role).toBe('owner');
    expect(context.branches).toHaveLength(1);
    expect(context.branches[0].isDefault).toBe(true);
    expect(context.typeConfig.labels.product).toBe('Dish');
    expect(context.permissions).toContain('roles.manage');
    const categories = await h.api().get(`/api/businesses/${business._id}/categories`).set(h.auth(owner.token));
    expect(categories.body.data.map((category) => category.name)).toEqual(['Meal', 'Snack', 'Dessert', 'Drink']);
    expect(await AuditLog.exists({ action: 'business.created', businessId: business._id })).toBeTruthy();
  });

  it('lists only the businesses the user belongs to', async () => {
    const a = await h.registerUser();
    const b = await h.registerUser();
    await h.createBusiness(a, { name: 'Alpha' });
    await h.createBusiness(b, { name: 'Beta' });
    const res = await h.api().get('/api/businesses').set(h.auth(a.token));
    expect(res.body.data.map((membership) => membership.business.name)).toEqual(['Alpha']);
  });
});

describe('tenant isolation', () => {
  let ownerA;
  let ownerB;
  let businessA;
  let businessB;
  let productA;

  beforeEach(async () => {
    ownerA = await h.registerUser();
    ownerB = await h.registerUser();
    businessA = await h.createBusiness(ownerA, { name: 'A Foods' });
    businessB = await h.createBusiness(ownerB, { name: 'B Foods' });
    productA = await h.createProduct(ownerA, businessA._id, { name: 'Secret Recipe' });
  });

  it('returns 404 for a business the user is not a member of (no enumeration)', async () => {
    const res = await h.api().get(`/api/businesses/${businessA._id}`).set(h.auth(ownerB.token));
    expect(res.status).toBe(404);
    const missing = await h.api().get('/api/businesses/64b000000000000000000001').set(h.auth(ownerB.token));
    expect(missing.status).toBe(404);
    expect(res.body.error.code).toBe(missing.body.error.code);
  });

  it('blocks every tenant-scoped resource across businesses', async () => {
    const paths = ['products', 'orders', 'inventory', 'customers', 'team/members', 'settings', 'audit-logs', 'branches', 'coupons', 'payments', 'reports/sales'];
    for (const path of paths) {
      const res = await h.api().get(`/api/businesses/${businessA._id}/${path}`).set(h.auth(ownerB.token));
      expect(res.status, path).toBe(404);
    }
  });

  it('prevents IDOR: a product id from business A cannot be read or edited through business B', async () => {
    const read = await h.api().get(`/api/businesses/${businessB._id}/products/${productA._id}`).set(h.auth(ownerB.token));
    expect(read.status).toBe(404);
    const edit = await h.api().patch(`/api/businesses/${businessB._id}/products/${productA._id}`).set(h.auth(ownerB.token)).send({ price: 1 });
    expect(edit.status).toBe(404);
    const del = await h.api().delete(`/api/businesses/${businessB._id}/products/${productA._id}`).set(h.auth(ownerB.token));
    expect(del.status).toBe(404);
    const bulk = await h.api().post(`/api/businesses/${businessB._id}/products/bulk`).set(h.auth(ownerB.token)).send({ ids: [productA._id], action: 'archive' });
    expect(bulk.body.data.updated).toBe(0);
    const ownerView = await h.api().get(`/api/businesses/${businessA._id}/products/${productA._id}`).set(h.auth(ownerA.token));
    expect(ownerView.body.data).toMatchObject({ price: 500, status: 'published' });
  });

  it('rejects references to another business when creating records', async () => {
    const otherCategory = (await h.api().get(`/api/businesses/${businessA._id}/categories`).set(h.auth(ownerA.token))).body.data[0];
    const res = await h.api().post(`/api/businesses/${businessB._id}/products`).set(h.auth(ownerB.token)).send({ name: 'X', price: 10, categoryId: otherCategory._id });
    expect(res.status).toBe(400);
    const coupon = await h.api().post(`/api/businesses/${businessB._id}/coupons`).set(h.auth(ownerB.token)).send({ code: 'STEAL', type: 'fixed', value: 10, productIds: [productA._id] });
    expect(coupon.status).toBe(400);
  });

  it('ignores a businessId injected into the body', async () => {
    const res = await h.api().post(`/api/businesses/${businessB._id}/products`).set(h.auth(ownerB.token)).send({ name: 'Mine', price: 10, businessId: businessA._id });
    expect(res.status).toBe(201);
    expect(res.body.data.businessId).toBe(String(businessB._id));
  });

  it('customers without membership cannot use business APIs', async () => {
    const customer = await h.registerUser();
    expect((await h.api().get(`/api/businesses/${businessA._id}/orders`).set(h.auth(customer.token))).status).toBe(404);
    expect((await h.api().get('/api/platform/businesses').set(h.auth(customer.token))).status).toBe(403);
  });

  it('platform admins can access any business; suspension blocks members', async () => {
    const admin = await h.createSuperAdmin();
    expect((await h.api().get(`/api/businesses/${businessA._id}/products`).set(h.auth(admin.token))).status).toBe(200);

    const suspend = await h.api().patch(`/api/platform/businesses/${businessA._id}/status`).set(h.auth(admin.token)).send({ status: 'suspended', reason: 'Policy review' });
    expect(suspend.status).toBe(200);
    const blocked = await h.api().get(`/api/businesses/${businessA._id}/products`).set(h.auth(ownerA.token));
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('BUSINESS_SUSPENDED');
    // Suspended businesses disappear from the storefront.
    const storefront = await h.api().get('/api/storefront/products');
    expect(storefront.body.data.find((product) => product._id === productA._id)).toBeUndefined();
    await h.api().patch(`/api/platform/businesses/${businessA._id}/status`).set(h.auth(admin.token)).send({ status: 'active' });
    expect((await h.api().get(`/api/businesses/${businessA._id}/products`).set(h.auth(ownerA.token))).status).toBe(200);
  });
});

describe('roles, invitations and privilege escalation', () => {
  it('invites a member who accepts with the matching email only', async () => {
    const owner = await h.registerUser();
    const business = await h.createBusiness(owner);
    const invitee = await h.registerUser();
    const stranger = await h.registerUser();
    const invite = await h.api().post(`/api/businesses/${business._id}/team/invitations`).set(h.auth(owner.token)).send({ email: invitee.user.email, role: 'chef' });
    expect(invite.status).toBe(201);
    const token = new URL(invite.body.data.inviteUrl).searchParams.get('token');
    const preview = await h.api().get(`/api/invitations/preview?token=${token}`);
    expect(preview.body.data.business.name).toBe(business.name);
    expect((await h.api().post('/api/invitations/accept').set(h.auth(stranger.token)).send({ token })).status).toBe(403);
    expect((await h.api().post('/api/invitations/accept').set(h.auth(invitee.token)).send({ token })).status).toBe(200);
    expect((await h.api().post('/api/invitations/accept').set(h.auth(invitee.token)).send({ token })).status).toBe(404);
    const context = await h.businessContext(invitee, business._id);
    expect(context.role).toBe('chef');
    expect(context.permissions).not.toContain('team.manage');
  });

  it('admins cannot grant admin, ownership, or permissions they lack', async () => {
    const owner = await h.registerUser();
    const business = await h.createBusiness(owner);
    const admin = await h.addMember(owner, business._id, 'admin');
    const target = await h.registerUser();
    const asAdmin = (body) => h.api().post(`/api/businesses/${business._id}/team/invitations`).set(h.auth(admin.token)).send({ email: target.user.email, ...body });
    expect((await asAdmin({ role: 'admin' })).status).toBe(403);
    expect((await asAdmin({ role: 'owner' })).status).toBe(422);
    const role = await h.api().post(`/api/businesses/${business._id}/team/roles`).set(h.auth(owner.token)).send({ name: 'Role admin', permissions: ['roles.manage', 'team.read'] });
    expect(role.status).toBe(201);
    expect((await asAdmin({ role: 'custom', customRoleId: role.body.data._id })).status).toBe(403);
    expect((await asAdmin({ role: 'chef' })).status).toBe(201);
  });

  it('members cannot change their own role or the owner', async () => {
    const owner = await h.registerUser();
    const business = await h.createBusiness(owner);
    const admin = await h.addMember(owner, business._id, 'admin');
    const members = (await h.api().get(`/api/businesses/${business._id}/team/members`).set(h.auth(owner.token))).body.data;
    const ownerMembership = members.find((member) => member.role === 'owner');
    const adminMembership = members.find((member) => member.role === 'admin');
    expect((await h.api().patch(`/api/businesses/${business._id}/team/members/${ownerMembership._id}`).set(h.auth(admin.token)).send({ status: 'disabled' })).status).toBe(403);
    expect((await h.api().patch(`/api/businesses/${business._id}/team/members/${adminMembership._id}`).set(h.auth(admin.token)).send({ role: 'branch_manager' })).status).toBe(403);
  });

  it('custom roles grant exactly their permissions and deactivation is immediate', async () => {
    const owner = await h.registerUser();
    const business = await h.createBusiness(owner);
    const role = await h.api().post(`/api/businesses/${business._id}/team/roles`).set(h.auth(owner.token)).send({ name: 'Catalog viewer', permissions: ['products.read'] });
    const member = await h.addMember(owner, business._id, 'custom', { customRoleId: role.body.data._id });
    expect((await h.api().get(`/api/businesses/${business._id}/products`).set(h.auth(member.token))).status).toBe(200);
    expect((await h.api().post(`/api/businesses/${business._id}/products`).set(h.auth(member.token)).send({ name: 'X', price: 1 })).status).toBe(403);
    expect((await h.api().get(`/api/businesses/${business._id}/orders`).set(h.auth(member.token))).status).toBe(403);

    const membership = await Membership.findOne({ businessId: business._id, userId: member.user._id });
    await h.api().patch(`/api/businesses/${business._id}/team/members/${membership._id}`).set(h.auth(owner.token)).send({ status: 'disabled' });
    expect((await h.api().get(`/api/businesses/${business._id}/products`).set(h.auth(member.token))).status).toBe(404);
    expect((await h.api().delete(`/api/businesses/${business._id}/team/roles/${role.body.data._id}`).set(h.auth(owner.token))).status).toBe(409);
  });

  it('rejects unknown permissions in custom roles', async () => {
    const owner = await h.registerUser();
    const business = await h.createBusiness(owner);
    const res = await h.api().post(`/api/businesses/${business._id}/team/roles`).set(h.auth(owner.token)).send({ name: 'Bad', permissions: ['everything'] });
    expect(res.status).toBe(422);
  });
});

describe('resource ownership and branch scope', () => {
  it('chefs can only modify products they created', async () => {
    const owner = await h.registerUser();
    const business = await h.createBusiness(owner);
    const chefA = await h.addMember(owner, business._id, 'chef');
    const chefB = await h.addMember(owner, business._id, 'chef');
    const dishA = await h.createProduct(chefA, business._id, { name: 'Chef A special' });
    expect((await h.api().patch(`/api/businesses/${business._id}/products/${dishA._id}`).set(h.auth(chefB.token)).send({ price: 1 })).status).toBe(403);
    expect((await h.api().delete(`/api/businesses/${business._id}/products/${dishA._id}`).set(h.auth(chefB.token))).status).toBe(403);
    const bulk = await h.api().post(`/api/businesses/${business._id}/products/bulk`).set(h.auth(chefB.token)).send({ ids: [dishA._id], action: 'unpublish' });
    expect(bulk.body.data.updated).toBe(0);
    expect((await h.api().patch(`/api/businesses/${business._id}/products/${dishA._id}`).set(h.auth(chefA.token)).send({ price: 750 })).body.data.price).toBe(750);
    expect((await h.api().patch(`/api/businesses/${business._id}/products/${dishA._id}`).set(h.auth(owner.token)).send({ price: 800 })).status).toBe(200);
    expect(await AuditLog.exists({ action: 'product.price_changed', resourceId: String(dishA._id) })).toBeTruthy();
  });

  it('branch managers only see their branches', async () => {
    const owner = await h.registerUser();
    const business = await h.createBusiness(owner);
    const second = await h.api().post(`/api/businesses/${business._id}/branches`).set(h.auth(owner.token)).send({ name: 'North', code: 'NORTH' });
    expect(second.status).toBe(201);
    const manager = await h.addMember(owner, business._id, 'branch_manager', { branchIds: [second.body.data._id] });
    const branches = await h.api().get(`/api/businesses/${business._id}/branches`).set(h.auth(manager.token));
    expect(branches.body.data.map((branch) => branch.code)).toEqual(['NORTH']);
    const context = await h.businessContext(manager, business._id);
    expect(context.branches).toHaveLength(1);
  });
});

describe('settings', () => {
  it('validates and persists settings, and they change behaviour', async () => {
    const owner = await h.registerUser();
    const business = await h.createBusiness(owner);
    const invalid = await h.api().patch(`/api/businesses/${business._id}/settings/checkout`).set(h.auth(owner.token)).send({ allowDelivery: false, allowPickup: false, allowOrderNotes: true });
    expect(invalid.status).toBe(422);
    const res = await h.api().patch(`/api/businesses/${business._id}/settings/advanced`).set(h.auth(owner.token)).send({
      labels: { product: 'Plate', products: 'Plates', category: 'Course' },
      customFields: [{ key: 'spice_level', label: 'Spice level', type: 'select', required: true, options: ['Mild', 'Hot'] }],
      featureFlags: {}
    });
    expect(res.status).toBe(200);
    expect((await h.businessContext(owner, business._id)).typeConfig.labels.product).toBe('Plate');
    const missing = await h.api().post(`/api/businesses/${business._id}/products`).set(h.auth(owner.token)).send({ name: 'X', price: 1 });
    expect(missing.status).toBe(422);
    const wrong = await h.api().post(`/api/businesses/${business._id}/products`).set(h.auth(owner.token)).send({ name: 'X', price: 1, customFields: { spice_level: 'Volcanic' } });
    expect(wrong.status).toBe(422);
    const ok = await h.api().post(`/api/businesses/${business._id}/products`).set(h.auth(owner.token)).send({ name: 'X', price: 1, customFields: { spice_level: 'Hot' } });
    expect(ok.status).toBe(201);
    expect(await AuditLog.exists({ action: 'settings.updated', resourceId: 'advanced' })).toBeTruthy();
  });

  it('chefs cannot change settings or business profile', async () => {
    const owner = await h.registerUser();
    const business = await h.createBusiness(owner);
    const chef = await h.addMember(owner, business._id, 'chef');
    expect((await h.api().patch(`/api/businesses/${business._id}/settings/orders`).set(h.auth(chef.token)).send({ autoConfirm: true })).status).toBe(403);
    expect((await h.api().patch(`/api/businesses/${business._id}`).set(h.auth(chef.token)).send({ name: 'Hijacked' })).status).toBe(403);
    expect((await Business.findById(business._id).lean()).name).toBe(business.name);
  });
});

describe('audit log', () => {
  it('is immutable through the model layer', async () => {
    const owner = await h.registerUser();
    await h.createBusiness(owner);
    const entry = await AuditLog.findOne({});
    await expect(AuditLog.updateOne({ _id: entry._id }, { action: 'tampered' })).rejects.toThrow(/immutable/);
    await expect(AuditLog.deleteMany({})).rejects.toThrow(/immutable/);
    entry.action = 'tampered';
    await expect(entry.save()).rejects.toThrow(/immutable/);
  });

  it('never stores passwords or tokens', async () => {
    await h.registerUser({ email: 'audit@example.com' });
    const entries = await AuditLog.find({}).lean();
    expect(JSON.stringify(entries)).not.toMatch(/Passw0rd|refreshToken|password"/);
  });
});
