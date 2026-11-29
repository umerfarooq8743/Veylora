/**
 * Business type registry. Each vertical declares its default modules, order workflow,
 * catalog labels and attribute presets, so new verticals are configuration rather than forks.
 */
const ALL_MODULES = Object.freeze([
  'catalog', 'inventory', 'orders', 'customers', 'delivery', 'payments',
  'promotions', 'reviews', 'analytics', 'team', 'audit'
]);
const CORE_MODULES = Object.freeze(['catalog', 'orders', 'team']);

const FOOD_WORKFLOW = {
  statuses: [
    { key: 'pending', label: 'Pending', tone: 'warning' },
    { key: 'confirmed', label: 'Confirmed', tone: 'info' },
    { key: 'preparing', label: 'Preparing', tone: 'info' },
    { key: 'ready', label: 'Ready', tone: 'accent' },
    { key: 'out_for_delivery', label: 'Out for delivery', tone: 'accent' },
    { key: 'completed', label: 'Completed', tone: 'success', terminal: true },
    { key: 'cancelled', label: 'Cancelled', tone: 'danger', terminal: true }
  ],
  transitions: {
    pending: ['confirmed', 'preparing', 'cancelled'],
    confirmed: ['preparing', 'cancelled'],
    preparing: ['ready', 'cancelled'],
    ready: ['out_for_delivery', 'completed'],
    out_for_delivery: ['completed'],
    completed: [],
    cancelled: []
  },
  /** Status at which reserved stock is committed (deducted from on-hand). */
  commitStockAt: ['confirmed', 'preparing'],
  /** Statuses that only make sense for delivery orders. */
  deliveryOnly: ['out_for_delivery']
};

const RETAIL_WORKFLOW = {
  statuses: [
    { key: 'pending', label: 'Pending', tone: 'warning' },
    { key: 'confirmed', label: 'Confirmed', tone: 'info' },
    { key: 'processing', label: 'Processing', tone: 'info' },
    { key: 'ready', label: 'Ready for pickup', tone: 'accent' },
    { key: 'out_for_delivery', label: 'Out for delivery', tone: 'accent' },
    { key: 'completed', label: 'Completed', tone: 'success', terminal: true },
    { key: 'cancelled', label: 'Cancelled', tone: 'danger', terminal: true }
  ],
  transitions: {
    pending: ['confirmed', 'cancelled'],
    confirmed: ['processing', 'cancelled'],
    processing: ['ready', 'out_for_delivery', 'cancelled'],
    ready: ['completed', 'out_for_delivery'],
    out_for_delivery: ['completed'],
    completed: [],
    cancelled: []
  },
  commitStockAt: ['confirmed', 'processing'],
  deliveryOnly: ['out_for_delivery']
};

const SERVICE_WORKFLOW = {
  statuses: [
    { key: 'pending', label: 'Requested', tone: 'warning' },
    { key: 'confirmed', label: 'Scheduled', tone: 'info' },
    { key: 'in_progress', label: 'In progress', tone: 'accent' },
    { key: 'completed', label: 'Completed', tone: 'success', terminal: true },
    { key: 'cancelled', label: 'Cancelled', tone: 'danger', terminal: true }
  ],
  transitions: {
    pending: ['confirmed', 'cancelled'],
    confirmed: ['in_progress', 'cancelled'],
    in_progress: ['completed'],
    completed: [],
    cancelled: []
  },
  commitStockAt: ['confirmed'],
  deliveryOnly: []
};

const FOOD_ATTRIBUTES = [
  { key: 'ingredients', label: 'Ingredients', type: 'list' },
  { key: 'allergens', label: 'Allergens', type: 'list' },
  { key: 'dietaryLabels', label: 'Dietary labels', type: 'list' },
  { key: 'prepTimeMinutes', label: 'Preparation time (minutes)', type: 'number' },
  { key: 'servingSize', label: 'Serving size', type: 'text' }
];

const BUSINESS_TYPES = Object.freeze({
  home_chef: {
    label: 'Home chef',
    group: 'food',
    labels: { product: 'Dish', products: 'Dishes', category: 'Course' },
    defaultCategories: ['Meal', 'Snack', 'Dessert', 'Drink'],
    modules: ['catalog', 'orders', 'customers', 'delivery', 'payments', 'reviews', 'analytics', 'team', 'promotions', 'audit'],
    workflow: FOOD_WORKFLOW,
    attributes: FOOD_ATTRIBUTES,
    trackInventoryByDefault: false
  },
  restaurant: {
    label: 'Restaurant',
    group: 'food',
    labels: { product: 'Menu item', products: 'Menu', category: 'Menu section' },
    defaultCategories: ['Starters', 'Mains', 'Desserts', 'Drinks'],
    modules: ALL_MODULES,
    workflow: FOOD_WORKFLOW,
    attributes: FOOD_ATTRIBUTES,
    trackInventoryByDefault: false
  },
  cloud_kitchen: {
    label: 'Cloud kitchen',
    group: 'food',
    labels: { product: 'Menu item', products: 'Menu', category: 'Menu section' },
    defaultCategories: ['Bowls', 'Wraps', 'Sides', 'Drinks'],
    modules: ALL_MODULES,
    workflow: FOOD_WORKFLOW,
    attributes: FOOD_ATTRIBUTES,
    trackInventoryByDefault: false
  },
  grocery: {
    label: 'Grocery',
    group: 'retail',
    labels: { product: 'Product', products: 'Products', category: 'Aisle' },
    defaultCategories: ['Fresh produce', 'Dairy', 'Pantry', 'Household'],
    modules: ALL_MODULES,
    workflow: RETAIL_WORKFLOW,
    attributes: [
      { key: 'brand', label: 'Brand', type: 'text' },
      { key: 'unit', label: 'Unit (kg, litre, pack)', type: 'text' },
      { key: 'origin', label: 'Origin', type: 'text' }
    ],
    trackInventoryByDefault: true
  },
  retail: {
    label: 'Retail store',
    group: 'retail',
    labels: { product: 'Product', products: 'Products', category: 'Category' },
    defaultCategories: ['New arrivals', 'Best sellers'],
    modules: ALL_MODULES,
    workflow: RETAIL_WORKFLOW,
    attributes: [
      { key: 'brand', label: 'Brand', type: 'text' },
      { key: 'material', label: 'Material', type: 'text' },
      { key: 'warranty', label: 'Warranty', type: 'text' }
    ],
    trackInventoryByDefault: true
  },
  marketplace: {
    label: 'Local marketplace',
    group: 'retail',
    labels: { product: 'Listing', products: 'Listings', category: 'Category' },
    defaultCategories: [],
    modules: ALL_MODULES,
    workflow: RETAIL_WORKFLOW,
    attributes: [{ key: 'condition', label: 'Condition', type: 'text' }],
    trackInventoryByDefault: true
  },
  services: {
    label: 'Service business',
    group: 'services',
    labels: { product: 'Service', products: 'Services', category: 'Service type' },
    defaultCategories: [],
    modules: ['catalog', 'orders', 'customers', 'payments', 'promotions', 'reviews', 'analytics', 'team', 'audit'],
    workflow: SERVICE_WORKFLOW,
    attributes: [
      { key: 'durationMinutes', label: 'Duration (minutes)', type: 'number' },
      { key: 'location', label: 'Location', type: 'text' }
    ],
    trackInventoryByDefault: false
  },
  other: {
    label: 'Other',
    group: 'retail',
    labels: { product: 'Product', products: 'Products', category: 'Category' },
    defaultCategories: [],
    modules: ALL_MODULES,
    workflow: RETAIL_WORKFLOW,
    attributes: [],
    trackInventoryByDefault: false
  }
});

const BUSINESS_TYPE_KEYS = Object.freeze(Object.keys(BUSINESS_TYPES));

function getBusinessType(type) {
  return BUSINESS_TYPES[type] || BUSINESS_TYPES.other;
}

function getWorkflow(business) {
  return getBusinessType(business?.type).workflow;
}

function canTransition(workflow, from, to) {
  return Boolean(workflow.transitions[from]?.includes(to));
}

module.exports = {
  ALL_MODULES,
  CORE_MODULES,
  BUSINESS_TYPES,
  BUSINESS_TYPE_KEYS,
  getBusinessType,
  getWorkflow,
  canTransition
};
