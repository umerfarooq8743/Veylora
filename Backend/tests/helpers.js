const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const request = require('supertest');

const { createApp, bus } = require('../src/app');
const { User } = require('../src/models');
const { hashPassword } = require('../src/modules/auth/auth.service');

let app;

async function connect() {
  let uri;
  try {
    uri = globalThis.inject ? globalThis.inject('mongoUri') : undefined;
    if (!uri) throw new Error('no inject');
  } catch {
    uri = fs.readFileSync(path.join(__dirname, 'setup/.mongo-uri'), 'utf8');
  }
  const dbName = `veylora_test_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
  await mongoose.connect(uri, { dbName });
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  app = createApp({ rateLimit: false });
  // Return nothing: vitest treats a function returned from beforeAll as a teardown hook.
}

async function disconnect() {
  await bus.flush();
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}

async function reset() {
  await bus.flush();
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
}

const api = () => request(app);

let counter = 0;
async function registerUser(overrides = {}) {
  counter += 1;
  const body = { name: `User ${counter}`, email: `user${counter}-${Date.now()}@example.com`, password: 'Passw0rd!1', ...overrides };
  const res = await api().post('/api/auth/register').send(body);
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { ...res.body.data, password: body.password, token: res.body.data.accessToken, cookie: res.headers['set-cookie'] };
}

async function createSuperAdmin() {
  const user = await registerUser({ name: 'Platform Admin' });
  await User.updateOne({ _id: user.user._id }, { platformRole: 'super_admin' });
  return user;
}

const auth = (token) => ({ Authorization: `Bearer ${token}` });

async function createBusiness(owner, overrides = {}) {
  const res = await api()
    .post('/api/businesses')
    .set(auth(owner.token))
    .send({ name: `Kitchen ${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, type: 'home_chef', ...overrides });
  if (res.status !== 201) throw new Error(`create business failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
}

async function businessContext(owner, businessId) {
  const res = await api().get(`/api/businesses/${businessId}`).set(auth(owner.token));
  return res.body.data;
}

/** Invites `email` with `role` and accepts with a freshly registered user. */
async function addMember(owner, businessId, role, extra = {}) {
  const member = await registerUser();
  const invite = await api()
    .post(`/api/businesses/${businessId}/team/invitations`)
    .set(auth(owner.token))
    .send({ email: member.user.email, role, ...extra });
  if (invite.status !== 201) throw new Error(`invite failed: ${invite.status} ${JSON.stringify(invite.body)}`);
  const token = new URL(invite.body.data.inviteUrl).searchParams.get('token');
  const accept = await api().post('/api/invitations/accept').set(auth(member.token)).send({ token });
  if (accept.status !== 200) throw new Error(`accept failed: ${accept.status} ${JSON.stringify(accept.body)}`);
  return member;
}

async function createProduct(user, businessId, overrides = {}) {
  const res = await api()
    .post(`/api/businesses/${businessId}/products`)
    .set(auth(user.token))
    .send({ name: `Dish ${Math.random().toString(36).slice(2, 7)}`, price: 500, status: 'published', ...overrides });
  if (res.status !== 201) throw new Error(`create product failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data;
}

async function checkout(customer, businessId, items, extra = {}) {
  return api()
    .post('/api/me/checkout')
    .set(auth(customer.token))
    .send({
      businessId,
      items,
      paymentMethod: 'cod',
      fulfillment: { type: 'delivery', phone: '+923001234567', address: { line1: '1 Test Street', city: 'Lahore' } },
      ...extra
    });
}

module.exports = {
  connect,
  disconnect,
  reset,
  api,
  auth,
  registerUser,
  createSuperAdmin,
  createBusiness,
  businessContext,
  addMember,
  createProduct,
  checkout,
  hashPassword,
  flush: () => bus.flush()
};
