/**
 * Central permission catalogue. Every business-scoped endpoint checks one of these keys
 * on the server. The frontend receives the resolved list only to hide unavailable UI.
 */
const PERMISSION_GROUPS = [
  {
    key: 'business',
    label: 'Business',
    permissions: {
      'business.read': 'View business profile',
      'business.update': 'Edit business profile, branding and tax configuration',
      'branches.manage': 'Create, edit and deactivate branches'
    }
  },
  {
    key: 'catalog',
    label: 'Catalog',
    permissions: {
      'products.read': 'View products, including drafts',
      'products.create': 'Create products',
      'products.update': 'Edit any product',
      'products.update_own': 'Edit products they created',
      'products.delete': 'Archive or delete any product',
      'products.delete_own': 'Archive or delete products they created',
      'products.import': 'Import and export products',
      'categories.manage': 'Manage categories'
    }
  },
  {
    key: 'inventory',
    label: 'Inventory',
    permissions: {
      'inventory.read': 'View stock levels and movements',
      'inventory.adjust': 'Adjust stock and thresholds'
    }
  },
  {
    key: 'orders',
    label: 'Orders',
    permissions: {
      'orders.read': 'View orders',
      'orders.update_status': 'Move orders through the workflow',
      'orders.edit': 'Edit order notes, branch and assignment',
      'orders.cancel': 'Cancel orders',
      'orders.export': 'Export orders'
    }
  },
  {
    key: 'delivery',
    label: 'Delivery',
    permissions: {
      'delivery.read': 'View deliveries assigned to them',
      'delivery.update': 'Update status of deliveries assigned to them',
      'delivery.manage': 'Assign deliveries and manage zones'
    }
  },
  {
    key: 'payments',
    label: 'Payments',
    permissions: {
      'payments.read': 'View payments and financial summaries',
      'payments.update': 'Record payments and refunds'
    }
  },
  {
    key: 'customers',
    label: 'Customers',
    permissions: {
      'customers.read': 'View customer profiles and history',
      'customers.update': 'Edit customer notes, tags and status'
    }
  },
  {
    key: 'marketing',
    label: 'Marketing',
    permissions: {
      'promotions.manage': 'Manage coupons, banners and campaigns',
      'reviews.read': 'View reviews and reports',
      'reviews.moderate': 'Hide reviews and respond'
    }
  },
  {
    key: 'insights',
    label: 'Insights',
    permissions: {
      'analytics.read': 'View dashboard analytics',
      'reports.read': 'View and export reports',
      'audit.read': 'View the audit log'
    }
  },
  {
    key: 'administration',
    label: 'Administration',
    permissions: {
      'team.read': 'View team members',
      'team.manage': 'Invite, edit and deactivate team members',
      'roles.manage': 'Create and edit custom roles',
      'settings.read': 'View business settings',
      'settings.update': 'Change business settings'
    }
  }
];

const PERMISSIONS = Object.freeze(
  Object.fromEntries(PERMISSION_GROUPS.flatMap((group) => Object.entries(group.permissions)))
);
const ALL_PERMISSIONS = Object.freeze(Object.keys(PERMISSIONS));

const without = (...excluded) => ALL_PERMISSIONS.filter((permission) => !excluded.includes(permission));

const SYSTEM_ROLES = Object.freeze({
  owner: {
    key: 'owner',
    name: 'Business Owner',
    description: 'Full control of the business, including team and roles.',
    permissions: ALL_PERMISSIONS
  },
  admin: {
    key: 'admin',
    name: 'Business Admin',
    description: 'Manages daily operations, catalog, orders and team.',
    permissions: without('roles.manage')
  },
  branch_manager: {
    key: 'branch_manager',
    name: 'Branch Manager',
    description: 'Runs assigned branches: orders, stock, delivery and staff visibility.',
    permissions: [
      'business.read', 'products.read', 'products.create', 'products.update', 'categories.manage',
      'inventory.read', 'inventory.adjust', 'orders.read', 'orders.update_status', 'orders.edit',
      'orders.cancel', 'orders.export', 'delivery.read', 'delivery.update', 'delivery.manage',
      'payments.read', 'payments.update', 'customers.read', 'reviews.read', 'analytics.read',
      'reports.read', 'team.read', 'settings.read'
    ]
  },
  chef: {
    key: 'chef',
    name: 'Chef / Kitchen Staff',
    description: 'Creates their own dishes and prepares orders.',
    permissions: [
      'business.read', 'products.read', 'products.create', 'products.update_own', 'products.delete_own',
      'inventory.read', 'orders.read', 'orders.update_status', 'reviews.read', 'analytics.read'
    ]
  },
  inventory_manager: {
    key: 'inventory_manager',
    name: 'Inventory Manager',
    description: 'Maintains stock levels, thresholds and catalog availability.',
    permissions: [
      'business.read', 'products.read', 'products.update', 'products.import', 'categories.manage',
      'inventory.read', 'inventory.adjust', 'orders.read', 'reports.read'
    ]
  },
  delivery: {
    key: 'delivery',
    name: 'Delivery Staff',
    description: 'Sees and updates the deliveries assigned to them.',
    permissions: ['business.read', 'delivery.read', 'delivery.update']
  }
});

const ASSIGNABLE_SYSTEM_ROLES = Object.keys(SYSTEM_ROLES).filter((key) => key !== 'owner');

function isValidPermission(permission) {
  return Object.prototype.hasOwnProperty.call(PERMISSIONS, permission);
}

module.exports = {
  PERMISSION_GROUPS,
  PERMISSIONS,
  ALL_PERMISSIONS,
  SYSTEM_ROLES,
  ASSIGNABLE_SYSTEM_ROLES,
  isValidPermission
};
