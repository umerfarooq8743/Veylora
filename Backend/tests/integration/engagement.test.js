const http = require('http');
const h = require('../helpers');
const { createApp } = require('../../src/app');
const realtime = require('../../src/modules/realtime/realtime');
const notifications = require('../../src/modules/notifications/notification.service');

beforeAll(h.connect);
afterAll(h.disconnect);
beforeEach(h.reset);

const B = (business) => `/api/businesses/${business._id}`;

describe('business hours', () => {
  it('shows open status on the storefront and blocks checkout only when enforcement is on', async () => {
    const owner = await h.registerUser();
    const customer = await h.registerUser();
    const business = await h.createBusiness(owner);
    const dish = await h.createProduct(owner, business._id);
    const closedAllWeek = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: '09:00', close: '22:00', closed: true }));
    const save = (enforceHours) => h.api().patch(`${B(business)}/settings/general`).set(h.auth(owner.token)).send({ businessHours: closedAllWeek, dateFormat: 'DD/MM/YYYY', acceptingOrders: true, enforceHours });

    expect((await save(false)).status).toBe(200);
    const profile = await h.api().get(`/api/storefront/businesses/${business.slug}`);
    expect(profile.body.data.openStatus).toEqual({ open: false });
    expect((await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }])).status).toBe(201);

    expect((await save(true)).status).toBe(200);
    const blocked = await h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }]);
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.details.issues.map((issue) => issue.code)).toContain('closed_now');
  });
});

describe('favorites', () => {
  it('saves, lists and removes published products only', async () => {
    const owner = await h.registerUser();
    const customer = await h.registerUser();
    const business = await h.createBusiness(owner);
    const dish = await h.createProduct(owner, business._id, { name: 'Saved biryani' });
    const draft = await h.createProduct(owner, business._id, { status: 'draft' });

    expect((await h.api().put(`/api/me/favorites/${dish._id}`).set(h.auth(customer.token))).status).toBe(204);
    expect((await h.api().put(`/api/me/favorites/${dish._id}`).set(h.auth(customer.token))).status).toBe(204);
    expect((await h.api().put(`/api/me/favorites/${draft._id}`).set(h.auth(customer.token))).status).toBe(404);

    const list = await h.api().get('/api/me/favorites').set(h.auth(customer.token));
    expect(list.body.data.ids).toEqual([dish._id]);
    expect(list.body.data.items[0]).toMatchObject({ name: 'Saved biryani', businessId: { name: business.name } });

    const other = await h.registerUser();
    expect((await h.api().get('/api/me/favorites').set(h.auth(other.token))).body.data.ids).toEqual([]);

    await h.api().patch(`${B(business)}/products/${dish._id}`).set(h.auth(owner.token)).send({ status: 'draft' });
    expect((await h.api().get('/api/me/favorites').set(h.auth(customer.token))).body.data.items).toHaveLength(0);

    expect((await h.api().delete(`/api/me/favorites/${dish._id}`).set(h.auth(customer.token))).status).toBe(204);
    expect((await h.api().get('/api/me/favorites').set(h.auth(customer.token))).body.data.ids).toEqual([]);
    expect((await h.api().get('/api/me/favorites')).status).toBe(401);
  });
});

describe('live updates (server-sent events)', () => {
  let server;
  let port;
  beforeAll(async () => {
    server = http.createServer(createApp({ rateLimit: false }));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  });
  afterAll(async () => {
    realtime.closeAll();
    await new Promise((resolve) => server.close(resolve));
  });

  /** Opens a stream and resolves with the first event whose name matches. */
  function openStream(token, wanted) {
    return new Promise((resolve, reject) => {
      const request = http.get({ host: '127.0.0.1', port, path: '/api/me/stream', headers: token ? { Authorization: `Bearer ${token}` } : {} }, (response) => {
        if (response.statusCode !== 200) {
          response.resume();
          resolve({ status: response.statusCode, request });
          return;
        }
        let buffer = '';
        const events = [];
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          buffer += chunk;
          let index;
          while ((index = buffer.indexOf('\n\n')) >= 0) {
            const block = buffer.slice(0, index);
            buffer = buffer.slice(index + 2);
            const event = /event: (.+)/.exec(block)?.[1];
            const data = /data: (.+)/.exec(block)?.[1];
            if (event) events.push({ event, data: data ? JSON.parse(data) : null });
            if (event === 'ready' && wanted.onReady) wanted.onReady();
            if (event === wanted.event) resolve({ status: 200, request, events, payload: data ? JSON.parse(data) : null });
          }
        });
      });
      request.on('error', reject);
    });
  }

  it('rejects anonymous connections', async () => {
    const result = await openStream(null, { event: 'ready' });
    expect(result.status).toBe(401);
  });

  it('pushes a new notification to the recipient in real time', async () => {
    const user = await h.registerUser();
    const received = openStream(user.token, {
      event: 'notification',
      onReady: () => notifications.notify([user.user._id], { type: 'system', title: 'Hello live', dedupeKey: `test:${Date.now()}` })
    });
    const result = await received;
    expect(result.payload).toMatchObject({ title: 'Hello live', type: 'system' });
    expect(String(result.payload.userId)).toBe(String(user.user._id));
    result.request.destroy();
  });

  it('notifies staff live when a customer places an order', async () => {
    const owner = await h.registerUser();
    const customer = await h.registerUser();
    const business = await h.createBusiness(owner);
    const dish = await h.createProduct(owner, business._id);
    const received = openStream(owner.token, {
      event: 'order.updated',
      onReady: () => h.checkout(customer, business._id, [{ productId: dish._id, quantity: 1 }])
    });
    const result = await received;
    expect(result.payload).toMatchObject({ change: 'placed', status: 'pending', businessId: business._id });
    result.request.destroy();
  });
});
