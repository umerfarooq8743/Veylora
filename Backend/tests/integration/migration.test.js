const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const h = require('../helpers');
const { migrate } = require('../../scripts/migrate-homechef');
const { Business, Product, Order, Review, Membership, User, Payment, CustomerProfile } = require('../../src/models');

beforeAll(h.connect);
afterAll(h.disconnect);
beforeEach(h.reset);

const oid = () => new mongoose.Types.ObjectId();

async function seedLegacy() {
  const db = mongoose.connection.db;
  const ids = { admin: oid(), chefA: oid(), chefB: oid(), customer: oid(), dishA: oid(), dishB: oid(), order: oid(), feedback: oid() };
  const password = await bcrypt.hash('Legacy123', 10);
  await db.collection('users').insertMany([
    { _id: ids.admin, name: 'Admin', email: 'admin@homechef.local', password, role: 'admin', address: '', phone: '' },
    { _id: ids.chefA, name: 'Ayesha', email: 'ayesha@homechef.local', password, role: 'chef', address: 'Gulberg', phone: '+923001234501' },
    { _id: ids.chefB, name: 'Bilal', email: 'bilal@homechef.local', password, role: 'chef', address: '', phone: '' },
    { _id: ids.customer, name: 'Ali', email: 'ali@homechef.local', password, role: 'customer', address: 'House 14, Karachi', phone: '+923451112201' }
  ]);
  await db.collection('dishes').insertMany([
    { _id: ids.dishA, name: 'Biryani', description: 'Rice', price: 650, imageUrl: 'https://img.example/b.jpg', category: 'meal', chefId: ids.chefA, rating: 4.8 },
    { _id: ids.dishB, name: 'Kheer', price: 300, category: 'dessert', chefId: ids.chefB, rating: 0 }
  ]);
  await db.collection('orders').insertOne({
    _id: ids.order,
    customerId: ids.customer,
    items: [{ name: 'Biryani', price: 650, chefId: ids.chefA }, { name: 'Biryani', price: 650, chefId: ids.chefA }, { name: 'Kheer', price: 300, chefId: ids.chefB }],
    totalPrice: 1,
    address: 'House 14, Karachi',
    phone: '+923451112201',
    status: 'completed',
    createdAt: new Date('2026-01-10')
  });
  await db.collection('feedbacks').insertOne({ _id: ids.feedback, customerId: ids.customer, chefId: ids.chefB, message: 'Too sweet' });
  return ids;
}

describe('HomeChef migration', () => {
  it('dry run reports changes without writing', async () => {
    await seedLegacy();
    const stats = await migrate({ apply: false, log: () => {} });
    expect(stats).toMatchObject({ superAdmins: 1, businesses: 2, products: 2, legacyOrders: 1, orders: 2, feedback: 1 });
    expect(await Business.countDocuments()).toBe(0);
    expect(await mongoose.connection.db.collection('users').findOne({ email: 'admin@homechef.local' })).toMatchObject({ role: 'admin' });
  });

  it('migrates legacy data, preserves logins and is idempotent', async () => {
    const ids = await seedLegacy();
    await migrate({ apply: true, log: () => {} });

    const collections = (await mongoose.connection.db.listCollections().toArray()).map((c) => c.name);
    expect(collections.filter((name) => name.startsWith('legacy_backup_')).length).toBe(4);

    expect((await User.findById(ids.admin).lean()).platformRole).toBe('super_admin');
    const customer = await User.findById(ids.customer).lean();
    expect(customer.addresses[0]).toMatchObject({ line1: 'House 14, Karachi', isDefault: true });
    expect(customer.legacyRole).toBe('customer');

    const businessA = await Business.findOne({ legacyChefId: ids.chefA }).lean();
    expect(businessA).toMatchObject({ type: 'home_chef', status: 'active' });
    expect(await Membership.exists({ businessId: businessA._id, userId: ids.chefA, role: 'owner' })).toBeTruthy();

    const biryani = await Product.findOne({ legacyDishId: ids.dishA }).lean();
    expect(biryani).toMatchObject({ businessId: businessA._id, price: 650, status: 'published', rating: { average: 4.8, count: 1 } });

    const orders = await Order.find({ legacyOrderId: ids.order }).lean();
    expect(orders).toHaveLength(2);
    const orderA = orders.find((order) => String(order.businessId) === String(businessA._id));
    // Totals are recomputed from item snapshots, not the client-supplied legacy totalPrice.
    expect(orderA.pricing.total).toBe(1300);
    expect(orderA).toMatchObject({ status: 'completed', payment: { status: 'paid' } });
    expect(await Payment.countDocuments()).toBe(2);
    expect(await CustomerProfile.findOne({ businessId: businessA._id }).lean()).toMatchObject({ orderCount: 1, totalSpent: 1300 });
    expect(await mongoose.connection.db.collection('orders').countDocuments({ businessId: { $exists: false } })).toBe(0);
    expect(await Review.findOne({ legacyFeedbackId: ids.feedback }).lean()).toMatchObject({ type: 'report', comment: 'Too sweet' });

    // Migrated users can still sign in, and chefs land in their business.
    const login = await h.api().post('/api/auth/login').send({ email: 'ayesha@homechef.local', password: 'Legacy123' });
    expect(login.status).toBe(200);
    const mine = await h.api().get('/api/businesses').set(h.auth(login.body.data.accessToken));
    expect(mine.body.data[0].business.name).toBe("Ayesha's Kitchen");

    const second = await migrate({ apply: true, log: () => {} });
    expect(second).toMatchObject({ businesses: 0, products: 0, orders: 0, feedback: 0 });
    expect(await Order.countDocuments()).toBe(2);
  });
});
