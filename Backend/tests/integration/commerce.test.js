const h = require('../helpers');
const { InventoryLevel, InventoryMovement, Order, Payment, Coupon, CustomerProfile, Notification, AuditLog, Product } = require('../../src/models');

beforeAll(h.connect);
afterAll(h.disconnect);
beforeEach(h.reset);

async function setup({ type = 'home_chef', settings = {} } = {}) {
  const owner = await h.registerUser();
  const business = await h.createBusiness(owner, { type });
  for (const [section, values] of Object.entries(settings)) {
    const current = (await h.api().get(`/api/businesses/${business._id}/settings`).set(h.auth(owner.token))).body.data[section];
    const res = await h.api().patch(`/api/businesses/${business._id}/settings/${section}`).set(h.auth(owner.token)).send({ ...current, ...values });
    if (res.status !== 200) throw new Error(JSON.stringify(res.body));
  }
  const context = await h.businessContext(owner, business._id);
  const customer = await h.registerUser();
  return { owner, business, customer, branch: context.branches[0] };
}

const B = (business) => `/api/businesses/${business._id}`;

describe('storefront', () => {
  it('lists only published products of active businesses with server-side search, filter and sort', async () => {
    const { owner, business } = await setup();
    await h.createProduct(owner, business._id, { name: 'Chicken Biryani', price: 650 });
    await h.createProduct(owner, business._id, { name: 'Beef Nihari', price: 850 });
    await h.createProduct(owner, business._id, { name: 'Draft Dish', price: 100, status: 'draft' });
    const all = await h.api().get('/api/storefront/products?sort=price');
    expect(all.body.data.map((product) => product.name)).toEqual(['Chicken Biryani', 'Beef Nihari']);
    const search = await h.api().get('/api/storefront/products?q=nihari');
    expect(search.body.data).toHaveLength(1);
    const range = await h.api().get('/api/storefront/products?maxPrice=700');
    expect(range.body.data.map((product) => product.name)).toEqual(['Chicken Biryani']);
    const paged = await h.api().get('/api/storefront/products?limit=1&page=2&sort=price');
    expect(paged.body.meta).toMatchObject({ total: 2, totalPages: 2, page: 2 });
    expect(paged.body.data[0].name).toBe('Beef Nihari');
    expect(JSON.stringify(all.body)).not.toMatch(/"email"/);
    const profile = await h.api().get(`/api/storefront/businesses/${business.slug}`);
    expect(profile.body.data.paymentMethods).toEqual(['cod']);
  });
});

describe('checkout pricing integrity', () => {
  it('ignores client prices and totals; the server computes everything', async () => {
    const { owner, business, customer } = await setup();
    const dish = await h.createProduct(owner, business._id, { price: 500 });
    const res = await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 2, price: 1, unitPrice: 1 }], { totalPrice: 1, pricing: { total: 1 } });
    expect(res.status).toBe(201);
    expect(res.body.data.pricing).toMatchObject({ subtotal: 1000, total: 1000, currency: 'PKR' });
    expect(res.body.data.items[0]).toMatchObject({ unitPrice: 500, quantity: 2, lineTotal: 1000, name: dish.name });
    expect(res.body.data.orderNumber).toBe('ORD-00001');
  });

  it('applies tax, delivery zones and free-delivery thresholds from business configuration', async () => {
    const { owner, business, customer, branch } = await setup({ settings: { delivery: { defaultFee: 0, freeDeliveryThreshold: 5000, defaultEstimateMinutes: 30 } } });
    await h.api().patch(B(business)).set(h.auth(owner.token)).send({ tax: { enabled: true, label: 'GST', rate: 10, inclusive: false, registrationNumber: '' } });
    await h.api().patch(`${B(business)}/branches/${branch._id}`).set(h.auth(owner.token)).send({ deliveryZones: [{ name: 'Gulberg', fee: 150, minimumOrder: 0, estimatedMinutes: 40, active: true }] });
    const zone = (await h.businessContext(owner, business._id)).branches[0].deliveryZones[0];
    const dish = await h.createProduct(owner, business._id, { price: 1000 });
    const quote = await h.api().post('/api/me/cart/quote').set(h.auth(customer.token)).send({ businessId: business._id, items: [{ productId: dish._id, quantity: 1 }], fulfillment: { type: 'delivery', zoneId: zone._id } });
    expect(quote.body.data.pricing).toMatchObject({ subtotal: 1000, taxTotal: 100, deliveryFee: 150, total: 1250 });
    const free = await h.api().post('/api/me/cart/quote').set(h.auth(customer.token)).send({ businessId: business._id, items: [{ productId: dish._id, quantity: 5 }], fulfillment: { type: 'delivery', zoneId: zone._id } });
    expect(free.body.data.pricing).toMatchObject({ subtotal: 5000, deliveryFee: 0, total: 5500 });
    const missingZone = await h.api().post('/api/me/cart/quote').set(h.auth(customer.token)).send({ businessId: business._id, items: [{ productId: dish._id, quantity: 1 }], fulfillment: { type: 'delivery' } });
    expect(missingZone.body.data.canCheckout).toBe(false);
    expect(missingZone.body.data.issues[0].code).toBe('zone_required');
  });

  it('blocks unavailable, draft, foreign and invalid-variant items', async () => {
    const { owner, business, customer } = await setup();
    const other = await setup();
    const unavailable = await h.createProduct(owner, business._id, { available: false });
    const draft = await h.createProduct(owner, business._id, { status: 'draft' });
    const foreign = await h.createProduct(other.owner, other.business._id);
    const sized = await h.createProduct(owner, business._id, { variants: [{ name: 'Half', price: 300 }, { name: 'Full', price: 550 }] });
    const quote = await h.api().post('/api/me/cart/quote').set(h.auth(customer.token)).send({
      businessId: business._id,
      items: [
        { productId: unavailable._id, quantity: 1 },
        { productId: draft._id, quantity: 1 },
        { productId: foreign._id, quantity: 1 },
        { productId: sized._id, quantity: 1 }
      ],
      fulfillment: { type: 'pickup' }
    });
    expect(quote.body.data.unavailable.map((item) => item.reason)).toEqual(['unavailable', 'not_found', 'not_found', 'variant_required']);
    expect(quote.body.data.canCheckout).toBe(false);
    const order = await h.checkout(customer, business._id, [{ productId: draft._id, quantity: 1 }]);
    expect(order.status).toBe(409);
    expect(order.body.error.code).toBe('CHECKOUT_INVALID');
    const variant = sized.variants.find((item) => item.name === 'Full');
    const ok = await h.checkout(customer, business._id, [{ productId: sized._id, variantId: variant._id, quantity: 2 }]);
    expect(ok.body.data.pricing.total).toBe(1100);
    expect(ok.body.data.items[0].variantName).toBe('Full');
  });

  it('enforces minimum order amount and disabled fulfillment types from settings', async () => {
    const { owner, business, customer } = await setup({ settings: { orders: { minimumOrderAmount: 1000 }, checkout: { allowDelivery: false, allowPickup: true, allowOrderNotes: true } } });
    const dish = await h.createProduct(owner, business._id, { price: 500 });
    const res = await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }]);
    expect(res.status).toBe(409);
    expect(res.body.error.details.issues.map((issue) => issue.code).sort()).toEqual(['delivery_disabled', 'minimum_order']);
  });

  it('is idempotent for retried submissions', async () => {
    const { owner, business, customer } = await setup();
    const dish = await h.createProduct(owner, business._id);
    const first = await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }], { idempotencyKey: 'retry-key-123456' });
    const second = await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }], { idempotencyKey: 'retry-key-123456' });
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.body.meta.replayed).toBe(true);
    expect(second.body.data._id).toBe(first.body.data._id);
    expect(await Order.countDocuments({})).toBe(1);
  });

  it('rejects payment methods that are disabled or not configured', async () => {
    const { owner, business, customer } = await setup();
    const dish = await h.createProduct(owner, business._id);
    expect((await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }], { paymentMethod: 'card' })).status).toBe(400);
    expect((await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }], { paymentMethod: 'cash' })).status).toBe(400);
  });
});

describe('coupons', () => {
  it('validates server-side and prevents reuse and over-redemption', async () => {
    const { owner, business, customer } = await setup();
    const dish = await h.createProduct(owner, business._id, { price: 1000 });
    const create = await h.api().post(`${B(business)}/coupons`).set(h.auth(owner.token)).send({ code: 'save10', type: 'percentage', value: 10, maxDiscount: 50, usageLimit: 2, perCustomerLimit: 1 });
    expect(create.status).toBe(201);
    expect(create.body.data.code).toBe('SAVE10');
    expect((await h.api().post(`${B(business)}/coupons`).set(h.auth(owner.token)).send({ code: 'BAD', type: 'percentage', value: 150 })).status).toBe(422);

    const first = await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }], { couponCode: 'save10' });
    expect(first.status).toBe(201);
    expect(first.body.data.pricing).toMatchObject({ discountTotal: 50, total: 950 });

    const again = await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }], { couponCode: 'SAVE10' });
    expect(again.status).toBe(409);
    expect(again.body.error.details.coupon.valid).toBe(false);

    const second = await h.registerUser();
    expect((await h.checkout(second, business._id, [{ productId: dish._id, quantity: 1 }], { couponCode: 'SAVE10' })).status).toBe(201);
    const third = await h.registerUser();
    const exhausted = await h.checkout(third, business._id, [{ productId: dish._id, quantity: 1 }], { couponCode: 'SAVE10' });
    expect(exhausted.status).toBe(409);
    expect((await Coupon.findOne({ code: 'SAVE10' }).lean()).usedCount).toBe(2);
  });

  it('survives concurrent redemption attempts without exceeding the limit', async () => {
    const { owner, business } = await setup();
    const dish = await h.createProduct(owner, business._id, { price: 1000 });
    await h.api().post(`${B(business)}/coupons`).set(h.auth(owner.token)).send({ code: 'ONCE', type: 'fixed', value: 100, usageLimit: 1 });
    const customers = await Promise.all([h.registerUser(), h.registerUser(), h.registerUser()]);
    const results = await Promise.all(customers.map((customer) => h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }], { couponCode: 'ONCE' })));
    expect(results.filter((res) => res.status === 201)).toHaveLength(1);
    expect((await Coupon.findOne({ code: 'ONCE' }).lean()).usedCount).toBe(1);
  });

  it('releases the redemption when the order is cancelled', async () => {
    const { owner, business, customer } = await setup();
    const dish = await h.createProduct(owner, business._id, { price: 1000 });
    await h.api().post(`${B(business)}/coupons`).set(h.auth(owner.token)).send({ code: 'BACK', type: 'fixed', value: 100, usageLimit: 1 });
    const order = await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }], { couponCode: 'BACK' });
    await h.api().post(`/api/me/orders/${order.body.data._id}/cancel`).set(h.auth(customer.token)).send({});
    expect((await Coupon.findOne({ code: 'BACK' }).lean()).usedCount).toBe(0);
    expect((await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }], { couponCode: 'BACK' })).status).toBe(201);
  });
});

describe('inventory', () => {
  it('reserves on order, commits on confirmation, and restores on cancellation', async () => {
    const { owner, business, customer, branch } = await setup({ type: 'grocery' });
    const product = await h.createProduct(owner, business._id, { name: 'Milk', price: 200, trackInventory: true, initialStock: 5, lowStockThreshold: 2 });
    const level = () => InventoryLevel.findOne({ productId: product._id, branchId: branch._id }).lean();
    expect(await level()).toMatchObject({ onHand: 5, reserved: 0 });

    const order = await h.checkout(customer, business._id, [{ productId: product._id, quantity: 3 }]);
    expect(order.status).toBe(201);
    expect(await level()).toMatchObject({ onHand: 5, reserved: 3 });

    const tooMany = await h.checkout(customer, business._id, [{ productId: product._id, quantity: 3 }]);
    expect(tooMany.status).toBe(409);
    expect(tooMany.body.error.details.unavailable[0]).toMatchObject({ reason: 'out_of_stock', available: 2 });

    await h.api().post(`${B(business)}/orders/${order.body.data._id}/status`).set(h.auth(owner.token)).send({ status: 'confirmed' });
    expect(await level()).toMatchObject({ onHand: 2, reserved: 0 });

    await h.api().post(`${B(business)}/orders/${order.body.data._id}/status`).set(h.auth(owner.token)).send({ status: 'cancelled', reason: 'Customer request' });
    expect(await level()).toMatchObject({ onHand: 5, reserved: 0 });
    const types = (await InventoryMovement.find({ productId: product._id }).sort({ createdAt: 1 }).lean()).map((movement) => movement.type);
    expect(types).toEqual(['initial', 'reservation', 'sale', 'return']);
  });

  it('never oversells under concurrent checkouts', async () => {
    const { owner, business, branch } = await setup({ type: 'grocery' });
    const product = await h.createProduct(owner, business._id, { price: 100, trackInventory: true, initialStock: 2 });
    const customers = await Promise.all(Array.from({ length: 5 }, () => h.registerUser()));
    const results = await Promise.all(customers.map((customer) => h.checkout(customer, business._id, [{ productId: product._id, quantity: 1 }])));
    expect(results.filter((res) => res.status === 201)).toHaveLength(2);
    expect(await InventoryLevel.findOne({ productId: product._id, branchId: branch._id }).lean()).toMatchObject({ onHand: 2, reserved: 2 });
  });

  it('prevents negative stock unless allowed and raises one low-stock alert', async () => {
    const { owner, business, branch } = await setup({ type: 'grocery' });
    const product = await h.createProduct(owner, business._id, { price: 100, trackInventory: true, initialStock: 3, lowStockThreshold: 1 });
    const adjust = (body) => h.api().post(`${B(business)}/inventory/adjust`).set(h.auth(owner.token)).send({ productId: product._id, branchId: branch._id, ...body });
    expect((await adjust({ mode: 'delta', quantity: -5 })).status).toBe(409);
    expect((await adjust({ mode: 'delta', quantity: -2, reason: 'Damaged' })).status).toBe(200);
    expect((await adjust({ mode: 'delta', quantity: 0 })).status).toBe(200);
    await h.flush();
    expect(await Notification.countDocuments({ type: 'inventory' })).toBe(1);
    const lowList = await h.api().get(`${B(business)}/inventory?lowStock=true`).set(h.auth(owner.token));
    expect(lowList.body.data).toHaveLength(1);
    expect(lowList.body.data[0]).toMatchObject({ available: 1, isLow: true });
    expect(await AuditLog.exists({ action: 'inventory.adjusted' })).toBeTruthy();
  });
});

describe('order lifecycle', () => {
  it('enforces the workflow, records history, settles COD, awards loyalty and notifies', async () => {
    const { owner, business, customer } = await setup({ settings: { customers: { loyaltyEnabled: true, pointsPerCurrencyUnit: 0.1, repeatCustomerThreshold: 2 } } });
    const dish = await h.createProduct(owner, business._id, { price: 1000 });
    const order = (await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }])).body.data;
    await h.flush();
    expect(await Notification.countDocuments({ userId: owner.user._id, type: 'order' })).toBe(1);

    const move = (status, token = owner.token) => h.api().post(`${B(business)}/orders/${order._id}/status`).set(h.auth(token)).send({ status });
    expect((await move('completed')).status).toBe(409);
    for (const status of ['confirmed', 'preparing', 'ready', 'out_for_delivery', 'completed']) {
      const res = await move(status);
      expect(res.status, status).toBe(200);
    }
    expect((await move('cancelled')).status).toBe(409);

    const detail = await h.api().get(`${B(business)}/orders/${order._id}`).set(h.auth(owner.token));
    expect(detail.body.data.statusHistory.map((event) => event.status)).toEqual(['pending', 'confirmed', 'preparing', 'ready', 'out_for_delivery', 'completed']);
    expect(detail.body.data.payment.status).toBe('paid');
    expect((await Product.findById(dish._id).lean()).soldCount).toBe(1);
    expect((await CustomerProfile.findOne({ customerId: customer.user._id }).lean())).toMatchObject({ orderCount: 1, totalSpent: 1000, loyaltyPoints: 100 });
    await h.flush();
    expect(await Notification.countDocuments({ userId: customer.user._id })).toBe(5);

    const invoice = await h.api().get(`${B(business)}/orders/${order._id}/invoice`).set(h.auth(owner.token));
    expect(invoice.body.data.invoiceNumber).toBe('INV-00001');
  });

  it('rejects out-for-delivery for pickup orders and lets customers cancel only while pending', async () => {
    const { owner, business, customer } = await setup();
    const dish = await h.createProduct(owner, business._id);
    const pickup = (await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }], { fulfillment: { type: 'pickup', phone: '+923001234567' } })).body.data;
    for (const status of ['confirmed', 'preparing', 'ready']) await h.api().post(`${B(business)}/orders/${pickup._id}/status`).set(h.auth(owner.token)).send({ status });
    expect((await h.api().post(`${B(business)}/orders/${pickup._id}/status`).set(h.auth(owner.token)).send({ status: 'out_for_delivery' })).status).toBe(409);
    expect((await h.api().post(`/api/me/orders/${pickup._id}/cancel`).set(h.auth(customer.token)).send({})).status).toBe(409);

    const pending = (await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }])).body.data;
    const stranger = await h.registerUser();
    expect((await h.api().post(`/api/me/orders/${pending._id}/cancel`).set(h.auth(stranger.token)).send({})).status).toBe(404);
    expect((await h.api().get(`/api/me/orders/${pending._id}`).set(h.auth(stranger.token))).status).toBe(404);
    const cancelled = await h.api().post(`/api/me/orders/${pending._id}/cancel`).set(h.auth(customer.token)).send({ reason: 'Changed my mind' });
    expect(cancelled.body.data.status).toBe('cancelled');
    expect((await Payment.findOne({ orderId: pending._id }).lean()).status).toBe('failed');
    expect((await CustomerProfile.findOne({ customerId: customer.user._id }).lean()).orderCount).toBe(1);
  });

  it('delivery staff only see and update their assigned deliveries', async () => {
    const { owner, business, customer } = await setup();
    const rider = await h.addMember(owner, business._id, 'delivery');
    const chef = await h.addMember(owner, business._id, 'chef');
    const dish = await h.createProduct(owner, business._id);
    const order = (await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }])).body.data;
    expect((await h.api().get(`${B(business)}/orders/${order._id}`).set(h.auth(rider.token))).status).toBe(404);
    expect((await h.api().patch(`${B(business)}/orders/${order._id}`).set(h.auth(owner.token)).send({ assignedTo: chef.user._id })).status).toBe(400);
    expect((await h.api().patch(`${B(business)}/orders/${order._id}`).set(h.auth(owner.token)).send({ assignedTo: rider.user._id })).status).toBe(200);
    const list = await h.api().get(`${B(business)}/orders`).set(h.auth(rider.token));
    expect(list.body.data.map((item) => item._id)).toEqual([order._id]);
    expect((await h.api().post(`${B(business)}/orders/${order._id}/status`).set(h.auth(rider.token)).send({ status: 'confirmed' })).status).toBe(403);
    for (const status of ['confirmed', 'preparing', 'ready']) await h.api().post(`${B(business)}/orders/${order._id}/status`).set(h.auth(owner.token)).send({ status });
    expect((await h.api().post(`${B(business)}/orders/${order._id}/status`).set(h.auth(rider.token)).send({ status: 'out_for_delivery' })).status).toBe(200);
    expect((await h.api().post(`${B(business)}/orders/${order._id}/status`).set(h.auth(rider.token)).send({ status: 'completed' })).status).toBe(200);
  });

  it('records refunds without exceeding the paid amount', async () => {
    const { owner, business, customer } = await setup();
    const dish = await h.createProduct(owner, business._id, { price: 1000 });
    const order = (await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }])).body.data;
    const payment = await Payment.findOne({ orderId: order._id }).lean();
    const event = (body) => h.api().post(`${B(business)}/payments/${payment._id}/events`).set(h.auth(owner.token)).send(body);
    expect((await event({ type: 'refund', amount: 100 })).status).toBe(409);
    expect((await event({ type: 'paid', reference: 'CASH-1' })).body.data.status).toBe('paid');
    expect((await event({ type: 'refund', amount: 400 })).body.data.status).toBe('partially_refunded');
    expect((await event({ type: 'refund', amount: 700 })).status).toBe(400);
    expect((await event({ type: 'refund', amount: 600 })).body.data.status).toBe('refunded');
    const summary = await h.api().get(`${B(business)}/payments/summary`).set(h.auth(owner.token));
    expect(summary.body.data).toMatchObject({ collected: 1000, refunded: 1000, net: 0 });
  });
});

describe('analytics, reports and reviews', () => {
  it('computes the dashboard from real orders and exports reports', async () => {
    const { owner, business, customer } = await setup();
    const empty = await h.api().get(`${B(business)}/analytics/dashboard`).set(h.auth(owner.token));
    expect(empty.body.data.kpis).toMatchObject({ orders: 0, revenue: 0, averageOrderValue: 0 });

    const dish = await h.createProduct(owner, business._id, { name: 'Karahi', price: 1200 });
    const other = await h.createProduct(owner, business._id, { name: 'Raita', price: 100 });
    await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 2 }]);
    const cancelled = (await h.checkout(customer, business._id, [{ productId: other._id, quantity: 1 }])).body.data;
    await h.api().post(`${B(business)}/orders/${cancelled._id}/status`).set(h.auth(owner.token)).send({ status: 'cancelled' });

    const res = await h.api().get(`${B(business)}/analytics/dashboard`).set(h.auth(owner.token));
    expect(res.body.data.kpis).toMatchObject({ orders: 2, revenue: 2400, cancelled: 1, pending: 1, customers: 1, averageOrderValue: 2400 });
    expect(res.body.data.topProducts[0]).toMatchObject({ name: 'Karahi', quantity: 2, revenue: 2400 });
    expect(res.body.data.trend.reduce((sum, day) => sum + day.orders, 0)).toBe(2);
    expect(res.body.data.tasks.pendingOrders).toBe(1);

    const csv = await h.api().get(`${B(business)}/reports/sales?format=csv`).set(h.auth(owner.token));
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain('Revenue');
    const chef = await h.addMember(owner, business._id, 'chef');
    expect((await h.api().get(`${B(business)}/reports/sales`).set(h.auth(chef.token))).status).toBe(403);
  });

  it('allows one review per purchased product and keeps an accurate average', async () => {
    const { owner, business, customer } = await setup();
    const dish = await h.createProduct(owner, business._id);
    expect((await h.api().post('/api/me/reviews').set(h.auth(customer.token)).send({ productId: dish._id, rating: 5 })).status).toBe(403);
    const order = (await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }])).body.data;
    for (const status of ['confirmed', 'preparing', 'ready', 'out_for_delivery', 'completed']) await h.api().post(`${B(business)}/orders/${order._id}/status`).set(h.auth(owner.token)).send({ status });
    await h.api().post('/api/me/reviews').set(h.auth(customer.token)).send({ productId: dish._id, rating: 5 });
    await h.api().post('/api/me/reviews').set(h.auth(customer.token)).send({ productId: dish._id, rating: 3, comment: 'Changed my mind' });
    expect((await Product.findById(dish._id).lean()).rating).toEqual({ average: 3, count: 1 });
    const report = await h.api().post('/api/me/reports').set(h.auth(customer.token)).send({ businessId: business._id, message: 'Late delivery' });
    expect(report.status).toBe(201);
    const list = await h.api().get(`${B(business)}/reviews?type=report`).set(h.auth(owner.token));
    expect(list.body.data[0].comment).toBe('Late delivery');
  });
});

describe('product import and export', () => {
  it('previews row errors and imports valid rows', async () => {
    const { owner, business } = await setup();
    const csv = 'name,price,category,sku,status,tags\nSamosa,80,Snack,SAM-1,published,fried;veg\n,50,Snack,,draft,\nChai,abc,Drink,,,\nSamosa 2,90,Street food,SAM-1,draft,';
    const preview = await h.api().post(`${B(business)}/products/import/preview`).set(h.auth(owner.token)).attach('file', Buffer.from(csv), 'products.csv');
    expect(preview.status).toBe(200);
    expect(preview.body.data.summary).toMatchObject({ total: 4, valid: 1, invalid: 3 });
    const commit = await h.api().post(`${B(business)}/products/import/commit`).set(h.auth(owner.token)).send({ rows: preview.body.data.rows.map((row) => row.data) });
    expect(commit.body.data).toMatchObject({ created: 1, failed: 3 });
    const exported = await h.api().get(`${B(business)}/products/export`).set(h.auth(owner.token));
    expect(exported.text).toContain('Samosa');
    const notCsv = await h.api().post(`${B(business)}/products/import/preview`).set(h.auth(owner.token)).attach('file', Buffer.from([0, 1, 2]), 'evil.csv');
    expect(notCsv.status).toBe(400);
  });

  it('accepts real images only for uploads', async () => {
    const { owner, business } = await setup();
    const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
    const ok = await h.api().post(`${B(business)}/uploads?purpose=product`).set(h.auth(owner.token)).attach('file', png, 'dish.png');
    expect(ok.status).toBe(201);
    expect(ok.body.data.url).toMatch(/^\/uploads\/.+\.png$/);
    const disguised = await h.api().post(`${B(business)}/uploads`).set(h.auth(owner.token)).attach('file', Buffer.from('<script>alert(1)</script>'), 'image.png');
    expect(disguised.status).toBe(400);
  });
});
