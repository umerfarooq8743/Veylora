const h = require('../helpers');
const { Payment, Order } = require('../../src/models');

beforeAll(h.connect);
afterAll(h.disconnect);
beforeEach(h.reset);

const B = (business) => `/api/businesses/${business._id}`;

async function setup(type = 'home_chef') {
  const owner = await h.registerUser();
  const business = await h.createBusiness(owner, { type });
  const customer = await h.registerUser();
  return { owner, business, customer };
}

async function updateSettings(owner, business, section, values) {
  const current = (await h.api().get(`${B(business)}/settings`).set(h.auth(owner.token))).body.data[section];
  const res = await h.api().patch(`${B(business)}/settings/${section}`).set(h.auth(owner.token)).send({ ...current, ...values });
  expect(res.status).toBe(200);
}

const move = (owner, business, orderId, status) => h.api().post(`${B(business)}/orders/${orderId}/status`).set(h.auth(owner.token)).send({ status });

describe('partial updates keep the fields that were not sent', () => {
  it('address: changing one field leaves the rest untouched', async () => {
    const user = await h.registerUser();
    const full = { label: 'Office', line1: '5 Mall Road', line2: 'Floor 3', area: 'Gulberg', city: 'Lahore', postalCode: '54000', phone: '+923001234567' };
    const created = await h.api().post('/api/me/addresses').set(h.auth(user.token)).send(full);
    const id = created.body.data[0]._id;
    const res = await h.api().patch(`/api/me/addresses/${id}`).set(h.auth(user.token)).send({ city: 'Karachi' });
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ ...full, city: 'Karachi', isDefault: true });
  });

  it('branch: changing the phone keeps the address and delivery zones', async () => {
    const { owner, business } = await setup();
    const address = { line1: '12 Canal Road', city: 'Lahore', postalCode: '54000' };
    const created = await h.api().post(`${B(business)}/branches`).set(h.auth(owner.token)).send({ name: 'Canal', code: 'CNL', address, deliveryZones: [{ name: 'Near', fee: 100 }] });
    expect(created.status).toBe(201);
    const res = await h.api().patch(`${B(business)}/branches/${created.body.data._id}`).set(h.auth(owner.token)).send({ phone: '+923001234567' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: 'Canal', code: 'CNL', phone: '+923001234567', address });
    expect(res.body.data.deliveryZones.map((zone) => [zone.name, zone.fee])).toEqual([['Near', 100]]);
  });

  it('branch: can be created without an address', async () => {
    const { owner, business } = await setup();
    const res = await h.api().post(`${B(business)}/branches`).set(h.auth(owner.token)).send({ name: 'Pickup point', code: 'PICK' });
    expect(res.status).toBe(201);
    expect(res.body.data.address).toMatchObject({ line1: '', city: '', postalCode: '' });
  });

  it('role: changing the name keeps the description', async () => {
    const { owner, business } = await setup();
    const role = await h.api().post(`${B(business)}/team/roles`).set(h.auth(owner.token)).send({ name: 'Cashier', description: 'Front desk', permissions: ['orders.read'] });
    expect(role.status).toBe(201);
    const res = await h.api().patch(`${B(business)}/team/roles/${role.body.data._id}`).set(h.auth(owner.token)).send({ name: 'Senior cashier' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: 'Senior cashier', description: 'Front desk' });
  });
});

describe('payments', () => {
  async function paidOrder() {
    const context = await setup();
    const product = await h.createProduct(context.owner, context.business._id, { price: 1000 });
    const order = (await h.checkout(context.customer, context.business._id, [{ productId: product._id, quantity: 1 }])).body.data;
    for (const status of ['confirmed', 'preparing', 'ready', 'out_for_delivery', 'completed']) expect((await move(context.owner, context.business, order._id, status)).status).toBe(200);
    const payment = await Payment.findOne({ orderId: order._id }).lean();
    const record = (body) => h.api().post(`${B(context.business)}/payments/${payment._id}/events`).set(h.auth(context.owner.token)).send(body);
    return { ...context, order, payment, record };
  }

  it('never refunds more than was paid when refunds arrive together', async () => {
    const { payment, record, order } = await paidOrder();
    expect(payment.status).toBe('paid');
    const results = await Promise.all(Array.from({ length: 5 }, () => record({ type: 'refund', amount: 600 })));
    expect(results.filter((res) => res.status === 200)).toHaveLength(1);
    results.filter((res) => res.status !== 200).forEach((res) => expect([400, 409]).toContain(res.status));
    const after = await Payment.findById(payment._id).lean();
    expect(after.refundedAmount).toBe(600);
    expect(after.events.filter((event) => event.type === 'refund')).toHaveLength(1);
    expect((await Order.findById(order._id).lean()).payment.status).toBe('partially_refunded');
  });

  it('records the real amount of a full refund', async () => {
    const { payment, record } = await paidOrder();
    expect((await record({ type: 'refund', amount: 250 })).status).toBe(200);
    const res = await record({ type: 'refund', reference: 'R-77' });
    expect(res.body.data).toMatchObject({ status: 'refunded', refundedAmount: 1000, providerReference: 'R-77' });
    expect((await Payment.findById(payment._id).lean()).events.filter((event) => event.type === 'refund').map((event) => event.amount)).toEqual([250, 750]);
  });

  it('refunds older records that have no refundedAmount', async () => {
    const { payment, record } = await paidOrder();
    await Payment.collection.updateOne({ _id: payment._id }, { $unset: { refundedAmount: '' } });
    expect((await record({ type: 'refund', amount: 100 })).body.data).toMatchObject({ refundedAmount: 100, status: 'partially_refunded' });
  });

  it('closes the payment when an unpaid order is cancelled', async () => {
    const { owner, business, customer } = await setup();
    const product = await h.createProduct(owner, business._id);
    const order = (await h.checkout(customer, business._id, [{ productId: product._id, quantity: 1 }])).body.data;
    expect((await move(owner, business, order._id, 'cancelled')).body.data.payment.status).toBe('failed');
    expect((await Payment.findOne({ orderId: order._id }).lean()).events.at(-1)).toMatchObject({ type: 'failed', note: 'Order cancelled before payment' });
  });
});

describe('customer cancellation follows the business setting', () => {
  it('reports canCancel for exactly the statuses the business allows', async () => {
    const { owner, business, customer } = await setup();
    await updateSettings(owner, business, 'orders', { customerCancellableStatuses: ['pending', 'confirmed'] });
    const product = await h.createProduct(owner, business._id);
    const order = (await h.checkout(customer, business._id, [{ productId: product._id, quantity: 1 }])).body.data;
    const view = async () => (await h.api().get(`/api/me/orders/${order._id}`).set(h.auth(customer.token))).body.data;
    expect((await view()).canCancel).toBe(true);
    await move(owner, business, order._id, 'confirmed');
    const confirmed = await view();
    expect(confirmed.canCancel).toBe(true);
    expect(confirmed.businessId.settings).toBeUndefined();
    await move(owner, business, order._id, 'preparing');
    expect((await view()).canCancel).toBe(false);
    expect((await h.api().post(`/api/me/orders/${order._id}/cancel`).set(h.auth(customer.token)).send({})).status).toBe(409);
  });
});

describe('stock flags agree everywhere', () => {
  it('marks a sold-out product in the list, details and saved items', async () => {
    const { owner, business, customer } = await setup('retail');
    const product = await h.createProduct(owner, business._id, { trackInventory: true });
    await h.api().put(`/api/me/favorites/${product._id}`).set(h.auth(customer.token));
    const list = await h.api().get(`/api/storefront/products?businessId=${business._id}`);
    const detail = await h.api().get(`/api/storefront/products/${product._id}`);
    const saved = await h.api().get('/api/me/favorites').set(h.auth(customer.token));
    expect([list.body.data[0].inStock, detail.body.data.inStock, saved.body.data.items[0].inStock]).toEqual([false, false, false]);
  });

  it('keeps untracked products in stock', async () => {
    const { owner, business } = await setup();
    const product = await h.createProduct(owner, business._id);
    expect((await h.api().get(`/api/storefront/products/${product._id}`)).body.data.inStock).toBe(true);
  });
});

describe('cart quote', () => {
  it('returns the position of each line so options can be priced separately', async () => {
    const { owner, business, customer } = await setup();
    const product = await h.createProduct(owner, business._id, { price: 500, optionGroups: [{ name: 'Extras', required: false, maxSelect: 1, options: [{ name: 'Raita', priceDelta: 80 }] }] });
    const option = product.optionGroups[0].options[0]._id;
    const items = [{ productId: product._id, quantity: 1 }, { productId: product._id, quantity: 1, options: [option] }];
    const quote = await h.api().post('/api/me/cart/quote').set(h.auth(customer.token)).send({ businessId: business._id, items, fulfillment: { type: 'pickup' } });
    expect(quote.body.data.lines.map((line) => [line.index, line.unitPrice])).toEqual([[0, 500], [1, 580]]);
    const order = await h.checkout(customer, business._id, items);
    expect(order.status).toBe(201);
    expect(order.body.data.items.every((item) => item.index === undefined)).toBe(true);
  });
});
