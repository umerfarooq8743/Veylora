/*
 * Demo data seeder for LOCAL DEVELOPMENT ONLY (ported to the Veylora multi-business model).
 *
 *   npm run seed:demo             -> adds demo data (skips records that already exist)
 *   npm run seed:demo -- --reset  -> removes the demo businesses' catalog/orders and re-creates them
 *
 * Each demo chef gets their own home-chef business; dishes become published products;
 * orders are placed through the real checkout service (server-side pricing, stock,
 * payments, CRM stats) and then moved through the real order workflow.
 * Existing users are never modified. Refuses to run with NODE_ENV=production.
 */
require('../src/config/loadEnv').loadEnv();

const mongoose = require('mongoose');
const { User, Business, Branch, Membership, Category, Product, Order, Payment, CustomerProfile, Review, InventoryLevel, InventoryMovement, Coupon, CouponRedemption, Promotion } = require('../src/models');
const { hashPassword } = require('../src/modules/auth/auth.service');
const { slugify } = require('../src/core/utils/slug');
const businessService = require('../src/modules/businesses/business.service');
const checkout = require('../src/modules/orders/checkout.service');
const orders = require('../src/modules/orders/order.service');
const bus = require('../src/core/events/bus');

if (process.env.NODE_ENV === 'production') {
  console.error('Refusing to seed demo data in production.');
  process.exit(1);
}

const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/veylora';
const RESET = process.argv.includes('--reset');

const CHEF_PASSWORD = 'Chef@12345';
const CUSTOMER_PASSWORD = 'Customer@12345';

const img = (id) => `https://images.unsplash.com/photo-${id}?w=800&h=600&fit=crop&q=75&auto=format`;
const daysAgo = (days, hour = 13) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, Math.floor(Math.random() * 60), 0, 0);
  // Never in the future (e.g. "today at 13:00" when seeding at 02:00).
  return d > new Date() ? new Date(Date.now() - (60 + Math.floor(Math.random() * 90)) * 60 * 1000) : d;
};

// key -> account. Accounts that already exist are reused untouched.
const CHEFS = {
  test: { name: 'Test Chef', email: 'chef@test.local' },
  ayesha: { name: 'Ayesha Khan', email: 'ayesha.chef@homechef.local', phone: '+923001234501', address: 'Gulberg III, Lahore' },
  bilal: { name: 'Bilal Ahmed', email: 'bilal.chef@homechef.local', phone: '+923211234502', address: 'Bahadurabad, Karachi' },
  sana: { name: 'Sana Malik', email: 'sana.chef@homechef.local', phone: '+923331234503', address: 'G-11 Markaz, Islamabad' },
};

const CUSTOMERS = {
  test: { name: 'Test Customer', email: 'customer@test.local' },
  ali: { name: 'Ali Raza', email: 'ali@homechef.local', phone: '+923451112201', address: 'House 14, Block 13-D, Gulshan-e-Iqbal, Karachi' },
  fatima: { name: 'Fatima Noor', email: 'fatima@homechef.local', phone: '+923022223302', address: '52-C, Phase 5, DHA, Lahore' },
  usman: { name: 'Usman Tariq', email: 'usman@homechef.local', phone: '+923123334403', address: 'Street 7, F-10/2, Islamabad' },
  hira: { name: 'Hira Shah', email: 'hira@homechef.local', phone: '+923364445504', address: 'Flat 3B, Clifton Block 4, Karachi' },
};

const DISHES = [
  // Ayesha - desi home cooking
  { key: 'biryani', chef: 'ayesha', name: 'Chicken Biryani', category: 'meal', price: 650, rating: 4.8, photo: '1589302168068-964664d93dc0', description: 'Fragrant basmati layered with spiced chicken, fried onions and fresh mint. Served with raita.' },
  { key: 'muttonBiryani', chef: 'ayesha', name: 'Mutton Handi Biryani', category: 'meal', price: 950, rating: 4.7, photo: '1701579231305-d84d8af9a3fd', description: 'Slow-cooked mutton biryani sealed in a handi with saffron and whole spices.' },
  { key: 'karahi', chef: 'ayesha', name: 'Chicken Karahi', category: 'meal', price: 1200, rating: 4.6, photo: '1585937421612-70a008356fbe', description: 'Half kg chicken karahi in tomato, ginger and green chilli masala. Serves two.' },
  { key: 'nihari', chef: 'ayesha', name: 'Beef Nihari with Naan', category: 'meal', price: 850, rating: 4.9, photo: '1565557623262-b51c2513a641', description: 'Overnight-simmered beef shank nihari with two fresh naans, ginger and lemon.' },
  { key: 'daal', chef: 'ayesha', name: 'Daal Mash Tadka', category: 'meal', price: 400, rating: 4.3, photo: '1626500155537-93690c24099e', description: 'Creamy white lentils finished with a garlic and cumin tadka.' },
  { key: 'thali', chef: 'ayesha', name: 'Homestyle Thali', category: 'meal', price: 750, rating: 4.5, photo: '1546833999-b9f581a1996d', description: 'Daal, seasonal sabzi, raita, salad and two chapatis. Changes daily.' },
  { key: 'pulao', chef: 'ayesha', name: 'Chicken Yakhni Pulao', category: 'meal', price: 600, rating: 4.4, photo: '1631515243349-e0cb75fb8d3a', description: 'Rice cooked in rich chicken yakhni with a leg piece and shami kabab.' },

  // Bilal - BBQ and fast food
  { key: 'seekh', chef: 'bilal', name: 'Beef Seekh Kabab Platter', category: 'meal', price: 900, rating: 4.7, photo: '1603360946369-dc9bb6258143', description: 'Four charcoal-grilled seekh kababs with fries, salad and mint chutney.' },
  { key: 'tikka', chef: 'bilal', name: 'Chicken Tikka Boti', category: 'snack', price: 700, rating: 4.6, photo: '1599487488170-d11ec9c172f0', description: 'Twelve pieces of yoghurt-marinated chicken boti straight off the coals.' },
  { key: 'shawarma', chef: 'bilal', name: 'Chicken Shawarma', category: 'snack', price: 450, rating: 4.4, photo: '1529006557810-274b9b2fc783', description: 'Pita roll stuffed with grilled chicken, garlic sauce, pickles and fries.' },
  { key: 'burger', chef: 'bilal', name: 'Double Smash Burger', category: 'snack', price: 850, rating: 4.5, photo: '1568901346375-23c9450c58cd', description: 'Two smashed beef patties, cheddar, caramelised onions and house sauce.' },
  { key: 'fries', chef: 'bilal', name: 'Loaded Masala Fries', category: 'snack', price: 350, rating: 4.1, photo: '1573080496219-bb080dd4f877', description: 'Crispy fries tossed in chaat masala and topped with cheese sauce.' },
  { key: 'sandwich', chef: 'bilal', name: 'Grilled Club Sandwich', category: 'snack', price: 550, rating: 4.2, photo: '1528735602780-2552fd46c7af', description: 'Triple-decker with chicken, egg, cheese and veggies. Served with fries.' },
  { key: 'samosa', chef: 'bilal', name: 'Aloo Samosa (4 pcs)', category: 'snack', price: 200, rating: 4.3, photo: '1601050690597-df0568f70950', description: 'Crisp homemade samosas with spiced potato filling and imli chutney.' },

  // Sana - desserts and drinks
  { key: 'cake', chef: 'sana', name: 'Chocolate Fudge Cake (1 lb)', category: 'dessert', price: 1800, rating: 4.9, photo: '1578985545062-69928b1d9587', description: 'Moist chocolate sponge layered with fudge ganache. Order a day ahead.' },
  { key: 'brownies', chef: 'sana', name: 'Fudge Brownies (6 pcs)', category: 'dessert', price: 900, rating: 4.7, photo: '1564355808539-22fda35bed7e', description: 'Dense, gooey brownies made with dark chocolate.' },
  { key: 'cheesecake', chef: 'sana', name: 'Strawberry Cheesecake Slice', category: 'dessert', price: 650, rating: 4.6, photo: '1589119908995-c6837fa14848', description: 'Baked New York cheesecake with fresh strawberry topping.' },
  { key: 'blueberry', chef: 'sana', name: 'Blueberry Cheesecake Slice', category: 'dessert', price: 650, rating: 4.5, photo: '1533134242443-d4fd215305ad', description: 'Creamy baked cheesecake with blueberry compote.' },
  { key: 'zarda', chef: 'sana', name: 'Shahi Zarda', category: 'dessert', price: 500, rating: 4.4, photo: '1666190092689-e3968aa0c32c', description: 'Saffron sweet rice with nuts, raisins and khoya. Half kg.' },
  { key: 'shake', chef: 'sana', name: 'Chocolate Shake', category: 'drink', price: 450, rating: 4.3, photo: '1553787499-6f9133860278', description: 'Thick chocolate shake topped with whipped cream.' },
  { key: 'margarita', chef: 'sana', name: 'Mint Margarita', category: 'drink', price: 300, rating: 4.5, photo: '1513558161293-cdaf765ed2fd', description: 'Fresh mint, lemon and crushed ice. No alcohol.' },
  { key: 'icedLatte', chef: 'sana', name: 'Iced Latte', category: 'drink', price: 480, rating: 4.2, photo: '1517701604599-bb29b565090c', description: 'Double espresso over ice with chilled milk.' },

  // Test Chef - continental
  { key: 'salad', chef: 'test', name: 'Grilled Chicken Salad Bowl', category: 'meal', price: 750, rating: 4.4, photo: '1546069901-ba9599a7e63c', description: 'Grilled chicken, boiled egg, corn, cabbage and greens with honey-mustard dressing.' },
  { key: 'pasta', chef: 'test', name: 'Chicken Arrabbiata Pasta', category: 'meal', price: 950, rating: 4.3, photo: '1621996346565-e3dbc646d9a9', description: 'Penne in spicy tomato sauce with grilled chicken and parmesan.' },
  { key: 'pizza', chef: 'test', name: 'Chicken Tikka Pizza (Medium)', category: 'meal', price: 1400, rating: 4.6, photo: '1565299624946-b28f40a0ae38', description: 'Hand-stretched base with chicken tikka, onions, peppers and mozzarella.' },
  { key: 'butterChicken', chef: 'test', name: 'Butter Chicken with Naan', category: 'meal', price: 1100, rating: 4.8, photo: '1631452180519-c014fe946bc7', description: 'Tandoori chicken in a silky tomato-butter gravy with two naans.' },
  { key: 'limeSoda', chef: 'test', name: 'Fresh Lime Soda', category: 'drink', price: 250, rating: 4.0, photo: '1621263764928-df1444c5e859', description: 'Fresh lime with soda, sweet or salted.' },
];

/** @typedef {[dishKey: string, quantity: number]} OrderLine */
/** @type {Array<[customer: string, daysAgo: number, hour: number, status: string, lines: OrderLine[]]>} */
const ORDERS = [
  ['test', 0, 12, 'pending', [['biryani', 2], ['margarita', 2]]],
  ['ali', 0, 13, 'pending', [['seekh', 1], ['fries', 1], ['shake', 1]]],
  ['fatima', 0, 19, 'pending', [['cake', 1]]],
  ['hira', 0, 20, 'preparing', [['butterChicken', 1], ['limeSoda', 2]]],
  ['usman', 1, 13, 'preparing', [['nihari', 2], ['samosa', 1]]],
  ['test', 1, 20, 'preparing', [['pizza', 1], ['brownies', 1]]],
  ['ali', 2, 21, 'completed', [['karahi', 1], ['icedLatte', 2]]],
  ['fatima', 3, 14, 'completed', [['salad', 1], ['cheesecake', 1]]],
  ['hira', 4, 19, 'completed', [['shawarma', 3], ['margarita', 3]]],
  ['usman', 5, 13, 'completed', [['thali', 2], ['zarda', 1]]],
  ['test', 6, 21, 'completed', [['burger', 2], ['fries', 1]]],
  ['ali', 8, 14, 'completed', [['muttonBiryani', 1], ['blueberry', 2]]],
  ['fatima', 9, 20, 'cancelled', [['pasta', 1]]],
  ['hira', 11, 13, 'completed', [['pulao', 2], ['daal', 1], ['shake', 1]]],
  ['usman', 12, 18, 'completed', [['tikka', 1], ['sandwich', 1]]],
  ['test', 13, 19, 'cancelled', [['cake', 1], ['margarita', 1]]],
];

// [customer, chef, days ago, message]
const FEEDBACK = [
  ['ali', 'ayesha', 2, 'Karahi was perfect, just like home. Will order again this weekend!'],
  ['fatima', 'test', 3, 'Salad was fresh and filling. Dressing could be a little less sweet.'],
  ['hira', 'bilal', 4, 'Shawarmas arrived hot and the garlic sauce was amazing.'],
  ['usman', 'ayesha', 5, 'The thali portion was generous. Daal tasted homemade.'],
  ['usman', 'sana', 5, 'Zarda was a hit at our family dinner.'],
  ['test', 'bilal', 6, 'Burgers were great but delivery took about 15 minutes longer than expected.'],
  ['ali', 'sana', 8, 'Best blueberry cheesecake I have had in Karachi.'],
  ['hira', 'ayesha', 11, 'Pulao was flavourful, but I would like a bit more raita next time.'],
];

const CATEGORY = { meal: 'Meal', snack: 'Snack', dessert: 'Dessert', drink: 'Drink' };
const WORKFLOW_PATH = {
  pending: [],
  preparing: ['confirmed', 'preparing'],
  completed: ['confirmed', 'preparing', 'ready', 'out_for_delivery', 'completed'],
  cancelled: ['cancelled']
};
const kitchenName = (user) => `${user.name}'s Kitchen`;

async function ensureUsers(accounts, password, label) {
  const users = {};
  for (const [key, account] of Object.entries(accounts)) {
    let user = await User.findOne({ email: account.email });
    if (!user) {
      user = await User.create({
        name: account.name,
        email: account.email,
        password: await hashPassword(password),
        phone: account.phone || '',
        emailVerifiedAt: new Date(),
        addresses: account.address ? [{ label: 'Home', line1: account.address, phone: account.phone || '', isDefault: true }] : []
      });
      console.log(`  + ${label.padEnd(8)} ${account.email}`);
    } else {
      console.log(`  = ${label.padEnd(8)} ${account.email} (already exists, left unchanged)`);
    }
    users[key] = { user, account };
  }
  return users;
}

async function ensureBusiness(chef) {
  const name = kitchenName(chef.user);
  let business = await Business.findOne({ ownerId: chef.user._id, name, deletedAt: null });
  if (!business) {
    business = await businessService.createBusiness({
      owner: chef.user,
      input: { name, type: 'home_chef', description: `Home cooking by ${chef.user.name}.`, contact: { phone: chef.account.phone || '' }, address: { line1: chef.account.address || '' } },
      ctx: { actorId: chef.user._id, actorName: chef.user.name, actorEmail: chef.user.email },
      byPlatformAdmin: true
    });
    console.log(`  + business ${name}`);
  }
  return business;
}

async function resetBusiness(business) {
  const businessId = business._id;
  await Promise.all([
    Order.deleteMany({ businessId }), Payment.deleteMany({ businessId }), CustomerProfile.deleteMany({ businessId }),
    Product.deleteMany({ businessId }), Review.deleteMany({ businessId }), InventoryLevel.deleteMany({ businessId }),
    InventoryMovement.deleteMany({ businessId }), Coupon.deleteMany({ businessId }), CouponRedemption.deleteMany({ businessId }),
    Promotion.deleteMany({ businessId }), Category.deleteMany({ businessId }), Branch.deleteMany({ businessId }),
    Membership.deleteMany({ businessId }), Business.deleteOne({ _id: businessId })
  ]);
}


const ADMIN = { name: 'Platform Admin', email: 'admin@veylora.local', password: 'Admin@12345' };
const RIDER = { name: 'Raza Rider', email: 'rider@homechef.local', password: 'Rider@12345', phone: '+923001110000' };
const GROCERY_ITEMS = [
  { name: 'Fresh Milk (1 L)', price: 230, stock: 40, category: 'Dairy', photo: '1563636619-e9143da7973b' },
  { name: 'Farm Eggs (Dozen)', price: 420, stock: 25, category: 'Dairy', photo: '1582722872445-44dc5f7e3c8f' },
  { name: 'Whole Wheat Bread', price: 180, stock: 3, category: 'Pantry', photo: '1509440159596-0249088772ff' },
  { name: 'Basmati Rice (5 kg)', price: 2150, stock: 12, category: 'Pantry', photo: '1586201375761-83865001e31c' },
  { name: 'Bananas (Dozen)', price: 240, stock: 0, category: 'Fresh produce', photo: '1571771894821-ce9b6c11b08e' }
];

/** Coupons, promotions, delivery zones, a rider, a grocery business and a platform admin. */
async function ensureExtras(chefs, businesses) {
  const admin = await User.findOne({ email: ADMIN.email });
  if (!admin) {
    await User.create({ name: ADMIN.name, email: ADMIN.email, password: await hashPassword(ADMIN.password), platformRole: 'super_admin', emailVerifiedAt: new Date() });
    console.log(`  + admin    ${ADMIN.email}`);
  }

  for (const business of Object.values(businesses)) {
    const branch = await Branch.findOne({ businessId: business._id, isDefault: true });
    if (branch && branch.deliveryZones.length === 0) {
      branch.deliveryZones = [
        { name: 'Nearby (within 3 km)', areas: [], fee: 150, minimumOrder: 0, estimatedMinutes: 40, active: true },
        { name: 'City-wide', areas: [], fee: 300, minimumOrder: 1000, estimatedMinutes: 70, active: true }
      ];
      await branch.save();
    }
    if (!(await Coupon.exists({ businessId: business._id, code: 'WELCOME10' }))) {
      await Coupon.create({ businessId: business._id, code: 'WELCOME10', description: '10% off your order (up to Rs 300)', type: 'percentage', value: 10, maxDiscount: 300, minimumOrderAmount: 500, perCustomerLimit: 1, usageLimit: 500 });
    }
  }

  const ayesha = businesses.ayesha;
  const welcome = await Coupon.findOne({ businessId: ayesha._id, code: 'WELCOME10' });
  if (!(await Promotion.exists({ businessId: ayesha._id }))) {
    await Promotion.create({ businessId: ayesha._id, title: 'Weekend biryani feast', subtitle: 'Use WELCOME10 for 10% off your first order', couponId: welcome._id, active: true });
  }

  let rider = await User.findOne({ email: RIDER.email });
  if (!rider) {
    rider = await User.create({ name: RIDER.name, email: RIDER.email, phone: RIDER.phone, password: await hashPassword(RIDER.password), emailVerifiedAt: new Date() });
    console.log(`  + rider    ${RIDER.email}`);
  }
  if (!(await Membership.exists({ businessId: ayesha._id, userId: rider._id }))) {
    await Membership.create({ businessId: ayesha._id, userId: rider._id, role: 'delivery', status: 'active', joinedAt: new Date() });
  }

  // A second vertical owned by Sana: grocery with tracked inventory.
  const owner = chefs.sana.user;
  let grocery = await Business.findOne({ ownerId: owner._id, type: 'grocery', deletedAt: null });
  if (!grocery) {
    grocery = await businessService.createBusiness({
      owner,
      input: { name: 'Fresh Basket Grocery', type: 'grocery', description: 'Daily groceries delivered from Islamabad.', address: { line1: 'G-11 Markaz', city: 'Islamabad' } },
      ctx: { actorId: owner._id, actorName: owner.name, actorEmail: owner.email },
      byPlatformAdmin: true
    });
    console.log('  + business Fresh Basket Grocery');
  }
  const groceryBranch = await Branch.findOne({ businessId: grocery._id, isDefault: true });
  for (const item of GROCERY_ITEMS) {
    if (await Product.exists({ businessId: grocery._id, name: item.name, deletedAt: null })) continue;
    const category = await Category.findOne({ businessId: grocery._id, name: item.category }).lean();
    const product = await Product.create({
      businessId: grocery._id, name: item.name, slug: slugify(item.name), price: item.price, status: 'published', available: true,
      categoryId: category?._id || null, images: [{ url: img(item.photo), alt: item.name }], trackInventory: true, createdBy: owner._id
    });
    await InventoryLevel.create({ businessId: grocery._id, branchId: groceryBranch._id, productId: product._id, onHand: item.stock, reserved: 0, lowStockThreshold: 5 });
    await InventoryMovement.create({ businessId: grocery._id, branchId: groceryBranch._id, productId: product._id, type: 'initial', quantity: item.stock, field: 'onHand', onHandAfter: item.stock, reservedAfter: 0, reason: 'Demo stock', actorId: owner._id });
  }
}

async function main() {
  await mongoose.connect(MONGO_URI);
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  console.log(`Seeding demo data into ${MONGO_URI}${RESET ? ' (reset)' : ''}`);

  console.log('Accounts:');
  const chefs = await ensureUsers(CHEFS, CHEF_PASSWORD, 'chef');
  const customers = await ensureUsers(CUSTOMERS, CUSTOMER_PASSWORD, 'customer');

  if (RESET) {
    for (const chef of Object.values(chefs)) {
      const existing = await Business.find({ ownerId: chef.user._id, name: kitchenName(chef.user) });
      for (const business of existing) await resetBusiness(business);
    }
    console.log('  removed demo businesses and their data');
  }

  console.log('Businesses and dishes:');
  const businesses = {};
  for (const [key, chef] of Object.entries(chefs)) businesses[key] = await ensureBusiness(chef);

  const products = {};
  for (const dish of DISHES) {
    const business = businesses[dish.chef];
    let product = await Product.findOne({ businessId: business._id, name: dish.name, deletedAt: null });
    if (!product) {
      const category = await Category.findOne({ businessId: business._id, name: CATEGORY[dish.category] || 'Meal' }).lean();
      product = await Product.create({
        businessId: business._id,
        name: dish.name,
        slug: `${dish.key.toLowerCase()}-${String(business._id).slice(-4)}`,
        description: dish.description,
        categoryId: category?._id || null,
        images: [{ url: img(dish.photo), alt: dish.name }],
        price: dish.price,
        status: 'published',
        available: true,
        featured: dish.rating >= 4.8,
        rating: { average: dish.rating, count: 1 },
        createdBy: chefs[dish.chef].user._id
      });
    }
    products[dish.key] = { product, business };
  }
  console.log(`  ${DISHES.length} dishes ready`);
  await ensureExtras(chefs, businesses);
  console.log('  coupons, promotion, delivery zones, rider, grocery business and admin ready');

  if (await Order.exists({ businessId: { $in: Object.values(businesses).map((business) => business._id) } })) {
    console.log('Orders already exist for the demo businesses; skipping orders and feedback (use --reset to recreate).');
    return;
  }

  console.log('Orders (placed through checkout, then moved through the workflow):');
  let placed = 0;
  for (const [customerKey, days, hour, status, lines] of ORDERS) {
    const { user, account } = customers[customerKey];
    const byBusiness = new Map();
    for (const [dishKey, quantity] of lines) {
      const { product, business } = products[dishKey];
      if (!byBusiness.has(String(business._id))) byBusiness.set(String(business._id), { business, items: [] });
      byBusiness.get(String(business._id)).items.push({ productId: product._id, quantity, options: [] });
    }
    for (const { business, items } of byBusiness.values()) {
      const branch = await Branch.findOne({ businessId: business._id, isDefault: true }).lean();
      const zoneId = branch?.deliveryZones?.find((zone) => zone.active && !zone.minimumOrder)?._id;
      const { order } = await checkout.placeOrder(
        user,
        { businessId: business._id, items, paymentMethod: 'cod', fulfillment: { type: 'delivery', zoneId, phone: account.phone || '+923000000000', address: { line1: account.address || 'Demo address', city: '' } } },
        { ip: '127.0.0.1', userAgent: 'seed-demo' }
      );
      const owner = await User.findById(business.ownerId);
      for (const next of WORKFLOW_PATH[status]) {
        await orders.transition({ business, isSystem: true }, owner, order._id, { status: next, note: 'Demo data' });
      }
      const at = daysAgo(days, hour);
      // Mongoose drops the immutable `createdAt` from updates without an error; the driver keeps it.
      await Order.collection.updateOne({ _id: order._id }, { $set: { createdAt: at, 'statusHistory.$[].at': at, ...(status === 'completed' ? { completedAt: at } : {}) } });
      await Payment.collection.updateOne({ orderId: order._id }, { $set: { createdAt: at } });
      await CustomerProfile.updateOne({ businessId: business._id, customerId: user._id }, { $min: { firstOrderAt: at } });
      placed += 1;
    }
  }
  console.log(`  ${placed} orders placed`);

  for (const [customerKey, chefKey, days, message] of FEEDBACK) {
    await Review.create({ businessId: businesses[chefKey]._id, customerId: customers[customerKey].user._id, type: 'report', comment: message, createdAt: daysAgo(days) });
  }
  console.log(`  ${FEEDBACK.length} customer feedback reports`);
  console.log(`\nDone. Chef password: ${CHEF_PASSWORD} · Customer password: ${CUSTOMER_PASSWORD} · Admin ${ADMIN.email} / ${ADMIN.password} · Rider ${RIDER.email} / ${RIDER.password}`);
}

main()
  .catch((error) => {
    console.error('Seeding failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await bus.flush();
    await mongoose.disconnect();
  });
