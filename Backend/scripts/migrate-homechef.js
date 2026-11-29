/*
 * HomeChef → Veylora data migration.
 *
 *   node scripts/migrate-homechef.js            dry run: reports what would change, writes nothing
 *   node scripts/migrate-homechef.js --apply    backs up legacy collections, then migrates
 *
 * What it does (idempotent; safe to re-run):
 *   1. Backup: copies users, dishes, orders, feedbacks to legacy_backup_<timestamp>_<name>.
 *   2. Users: admin → platformRole super_admin; legacy role kept in `legacyRole`;
 *      the free-text address becomes the default saved address.
 *   3. Chefs: each chef gets their own home_chef business (owner membership, default branch,
 *      default categories), preserving the "chefs manage only their own dishes" rule.
 *   4. Dishes → products in the chef's business (published, rating preserved).
 *   5. Orders (legacy documents without businessId) → one order per chef business with
 *      item/price snapshots, a payment record and customer CRM stats. Legacy orders whose
 *      items span several chefs are split; each new order keeps `legacyOrderId`.
 *   6. Feedback → private "report" reviews on the chef's business.
 * Nothing is deleted except legacy order documents, which are replaced by migrated ones
 * only after the backup succeeded and the replacement orders were written.
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const mongoose = require('mongoose');

const { Business, Branch, Membership, Category, Product, Order, Payment, Review, CustomerProfile } = require('../src/models');
const { nextSequence } = require('../src/models/Counter');
const { uniqueSlug, slugify } = require('../src/core/utils/slug');
const { toMinor, fromMinor } = require('../src/core/utils/money');
const { getBusinessType } = require('../src/core/config/businessTypes');

const LEGACY_STATUS = { pending: 'pending', preparing: 'preparing', completed: 'completed', cancelled: 'cancelled' };
const LEGACY_CATEGORY = { meal: 'Meal', snack: 'Snack', dessert: 'Dessert', drink: 'Drink' };

async function backup(db, stamp, log) {
  const existing = new Set((await db.listCollections().toArray()).map((c) => c.name));
  for (const name of ['users', 'dishes', 'orders', 'feedbacks']) {
    if (!existing.has(name)) continue;
    const target = `legacy_backup_${stamp}_${name}`;
    await db.collection(name).aggregate([{ $match: {} }, { $out: target }]).toArray();
    log(`  backup: ${name} → ${target} (${await db.collection(target).countDocuments()} docs)`);
  }
}

async function ensureChefBusiness(chef, apply, stats) {
  const existing = await Business.findOne({ legacyChefId: chef._id });
  if (existing) return existing;
  stats.businesses += 1;
  if (!apply) return { _id: new mongoose.Types.ObjectId(), dryRun: true };

  const typeConfig = getBusinessType('home_chef');
  const business = await Business.create({
    name: `${chef.name}'s Kitchen`.slice(0, 120),
    slug: await uniqueSlug(Business, `${chef.name} kitchen`),
    type: 'home_chef',
    ownerId: chef._id,
    legacyChefId: chef._id,
    status: 'active',
    modules: typeConfig.modules,
    contact: { email: chef.email || '', phone: chef.phone || '' },
    address: { line1: typeof chef.address === 'string' ? chef.address : '' },
    settings: {}
  });
  await Branch.create({ businessId: business._id, name: 'Main branch', code: 'MAIN', isDefault: true, phone: chef.phone || '' });
  await Membership.updateOne(
    { businessId: business._id, userId: chef._id },
    { $setOnInsert: { role: 'owner', status: 'active', joinedAt: new Date() } },
    { upsert: true }
  );
  await Category.insertMany(typeConfig.defaultCategories.map((name, index) => ({ businessId: business._id, name, slug: slugify(name), sortOrder: index })));
  return business;
}

async function migrate({ apply = false, log = console.log } = {}) {
  const db = mongoose.connection.db;
  const stats = { usersUpdated: 0, superAdmins: 0, businesses: 0, products: 0, orders: 0, legacyOrders: 0, feedback: 0, skipped: [] };
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);

  if (apply) {
    log('Backing up legacy collections…');
    await backup(db, stamp, log);
  }

  // --- Users ---------------------------------------------------------------
  const users = await db.collection('users').find({}).toArray();
  const chefs = [];
  for (const user of users) {
    const legacyRole = user.legacyRole || user.role || null;
    if (legacyRole === 'chef') chefs.push(user);
    const update = { $set: {}, $unset: {} };
    if (user.role && !user.legacyRole) update.$set.legacyRole = user.role;
    if (user.role === 'admin' && user.platformRole !== 'super_admin') {
      update.$set.platformRole = 'super_admin';
      stats.superAdmins += 1;
    } else if (!user.platformRole) {
      update.$set.platformRole = 'user';
    }
    if (!user.status) update.$set.status = 'active';
    if (typeof user.address === 'string') {
      if (user.address.trim() && !(user.addresses || []).length) {
        update.$set.addresses = [{ _id: new mongoose.Types.ObjectId(), label: 'Home', line1: user.address.trim().slice(0, 200), line2: '', area: '', city: '', postalCode: '', phone: user.phone || '', isDefault: true }];
      }
      update.$unset.address = '';
    }
    if (user.role) update.$unset.role = '';
    if (Object.keys(update.$set).length || Object.keys(update.$unset).length) {
      stats.usersUpdated += 1;
      if (apply) {
        if (!Object.keys(update.$set).length) delete update.$set;
        if (!Object.keys(update.$unset).length) delete update.$unset;
        await db.collection('users').updateOne({ _id: user._id }, update);
      }
    }
  }

  // --- Chef businesses -----------------------------------------------------
  const businessByChef = new Map();
  for (const chef of chefs) businessByChef.set(String(chef._id), await ensureChefBusiness(chef, apply, stats));

  async function businessForChef(chefId) {
    const key = String(chefId);
    if (businessByChef.has(key)) return businessByChef.get(key);
    const chef = await db.collection('users').findOne({ _id: new mongoose.Types.ObjectId(key) });
    if (!chef) return null;
    const business = await ensureChefBusiness(chef, apply, stats);
    businessByChef.set(key, business);
    return business;
  }

  // --- Dishes → products ---------------------------------------------------
  const dishes = await db.collection('dishes').find({}).toArray();
  for (const dish of dishes) {
    if (await Product.exists({ legacyDishId: dish._id })) continue;
    const business = await businessForChef(dish.chefId);
    if (!business) {
      stats.skipped.push(`dish ${dish._id}: chef ${dish.chefId} not found`);
      continue;
    }
    stats.products += 1;
    if (!apply) continue;
    const category = await Category.findOne({ businessId: business._id, name: LEGACY_CATEGORY[dish.category] || 'Meal' }).lean();
    await Product.create({
      businessId: business._id,
      name: String(dish.name || 'Untitled dish').slice(0, 160),
      slug: await uniqueSlug(Product, dish.name || 'dish', { businessId: business._id }),
      description: String(dish.description || '').slice(0, 4000),
      categoryId: category?._id || null,
      images: dish.imageUrl ? [{ url: String(dish.imageUrl).slice(0, 500), alt: String(dish.name || '').slice(0, 160) }] : [],
      price: Math.max(0, Number(dish.price) || 0),
      status: 'published',
      available: true,
      createdBy: dish.chefId,
      rating: { average: Math.min(5, Math.max(0, Number(dish.rating) || 0)), count: Number(dish.rating) > 0 ? 1 : 0 },
      legacyDishId: dish._id,
      createdAt: dish.createdAt || new Date()
    });
  }

  // --- Orders ----------------------------------------------------------------
  const legacyOrders = await db.collection('orders').find({ businessId: { $exists: false } }).toArray();
  for (const legacy of legacyOrders) {
    stats.legacyOrders += 1;
    const groups = new Map();
    for (const item of legacy.items || []) {
      const key = String(item.chefId);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    const customer = await db.collection('users').findOne({ _id: legacy.customerId });
    const created = [];
    let failed = false;
    for (const [chefId, items] of groups) {
      const business = await businessForChef(chefId);
      if (!business) {
        stats.skipped.push(`order ${legacy._id}: chef ${chefId} not found`);
        failed = true;
        continue;
      }
      stats.orders += 1;
      if (!apply) continue;
      const lines = items.map((item) => ({ name: String(item.name || 'Item').slice(0, 200), unitPrice: Math.max(0, Number(item.price) || 0), quantity: 1, lineTotal: Math.max(0, Number(item.price) || 0) }));
      const total = fromMinor(lines.reduce((sum, line) => sum + toMinor(line.lineTotal), 0));
      const status = LEGACY_STATUS[legacy.status] || 'pending';
      const sequence = await nextSequence(`order:${business._id}`);
      const createdAt = legacy.createdAt || new Date();
      const order = await Order.create({
        businessId: business._id,
        branchId: (await Branch.findOne({ businessId: business._id, isDefault: true }).lean())?._id || null,
        sequence,
        orderNumber: `ORD-${String(sequence).padStart(5, '0')}`,
        customerId: legacy.customerId,
        customer: { name: customer?.name || '', email: customer?.email || '', phone: legacy.phone || '' },
        items: lines,
        pricing: { currency: 'PKR', subtotal: total, total },
        fulfillment: { type: 'delivery', address: { line1: String(legacy.address || '').slice(0, 300) } },
        payment: { method: 'cod', status: status === 'completed' ? 'paid' : status === 'cancelled' ? 'failed' : 'pending' },
        status,
        statusHistory: [{ status, at: createdAt, note: 'Migrated from HomeChef' }],
        completedAt: status === 'completed' ? createdAt : null,
        cancelledAt: status === 'cancelled' ? createdAt : null,
        legacyOrderId: legacy._id,
        createdAt
      });
      created.push(order);
      await Payment.create({
        businessId: business._id,
        orderId: order._id,
        customerId: legacy.customerId,
        method: 'cod',
        amount: total,
        currency: 'PKR',
        status: order.payment.status,
        reference: order.orderNumber,
        paidAt: status === 'completed' ? createdAt : null,
        events: [{ type: 'note', note: `Migrated from HomeChef order ${legacy._id} (legacy total ${legacy.totalPrice})` }]
      });
      if (status !== 'cancelled') {
        await CustomerProfile.updateOne(
          { businessId: business._id, customerId: legacy.customerId },
          {
            $set: { name: customer?.name || '', email: customer?.email || '' },
            $inc: { orderCount: 1, totalSpent: total },
            $min: { firstOrderAt: createdAt },
            $max: { lastOrderAt: createdAt }
          },
          { upsert: true }
        );
      }
    }
    // Replace the legacy document only when every part migrated (the backup keeps the original).
    if (apply && !failed && created.length === groups.size && groups.size > 0) {
      await db.collection('orders').deleteOne({ _id: legacy._id, businessId: { $exists: false } });
    }
  }

  // --- Feedback → reports ----------------------------------------------------
  const feedback = await db.collection('feedbacks').find({}).toArray();
  for (const entry of feedback) {
    if (await Review.exists({ legacyFeedbackId: entry._id })) continue;
    const business = await businessForChef(entry.chefId);
    if (!business) {
      stats.skipped.push(`feedback ${entry._id}: chef ${entry.chefId} not found`);
      continue;
    }
    stats.feedback += 1;
    if (!apply) continue;
    await Review.create({
      businessId: business._id,
      customerId: entry.customerId,
      type: 'report',
      comment: String(entry.message || '').slice(0, 2000),
      legacyFeedbackId: entry._id,
      createdAt: entry.createdAt || new Date()
    });
  }

  return stats;
}

async function main() {
  const apply = process.argv.includes('--apply');
  const uri = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/homechef';
  await mongoose.connect(uri);
  console.log(`${apply ? 'APPLYING' : 'DRY RUN (no changes)'} migration on ${uri.replace(/\/\/[^@]+@/, '//***@')}`);
  const stats = await migrate({ apply });
  // Build indexes after legacy documents have been converted.
  if (apply) await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
  console.log('\nSummary');
  console.table({
    'users updated': stats.usersUpdated,
    'platform admins': stats.superAdmins,
    'chef businesses created': stats.businesses,
    'dishes → products': stats.products,
    'legacy orders found': stats.legacyOrders,
    'orders created': stats.orders,
    'feedback → reports': stats.feedback
  });
  if (stats.skipped.length) console.log('Skipped:\n  ' + stats.skipped.join('\n  '));
  if (!apply) console.log('\nRe-run with --apply to perform the migration (a backup is taken first).');
  await mongoose.disconnect();
}

if (require.main === module) {
  main().catch(async (error) => {
    console.error('Migration failed:', error);
    await mongoose.disconnect();
    process.exit(1);
  });
}

module.exports = { migrate };
