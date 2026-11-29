/** Display metadata for statuses. Order statuses come from the business workflow (API). */
export const PAYMENT_STATUS = {
  pending: { label: 'Pending', tone: 'warning' },
  paid: { label: 'Paid', tone: 'success' },
  failed: { label: 'Failed', tone: 'danger' },
  refunded: { label: 'Refunded', tone: 'info' },
  partially_refunded: { label: 'Partially refunded', tone: 'info' }
};

export const PAYMENT_METHOD = { cod: 'Cash on delivery', cash: 'Cash', card: 'Card' };

export const PRODUCT_STATUS = {
  draft: { label: 'Draft', tone: undefined },
  published: { label: 'Published', tone: 'success' },
  archived: { label: 'Archived', tone: 'warning' }
};

export const BUSINESS_STATUS = {
  active: { label: 'Active', tone: 'success' },
  pending: { label: 'Pending approval', tone: 'warning' },
  suspended: { label: 'Suspended', tone: 'danger' }
};

export const MEMBER_STATUS = {
  active: { label: 'Active', tone: 'success' },
  invited: { label: 'Invited', tone: 'info' },
  disabled: { label: 'Disabled', tone: 'danger' }
};

export const DEFAULT_ORDER_STATUS = {
  pending: { label: 'Pending', tone: 'warning' },
  confirmed: { label: 'Confirmed', tone: 'info' },
  preparing: { label: 'Preparing', tone: 'info' },
  processing: { label: 'Processing', tone: 'info' },
  in_progress: { label: 'In progress', tone: 'accent' },
  ready: { label: 'Ready', tone: 'accent' },
  out_for_delivery: { label: 'Out for delivery', tone: 'accent' },
  completed: { label: 'Completed', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'danger' }
};

export function orderStatusMeta(status, workflow) {
  const fromWorkflow = workflow?.statuses?.find((item) => item.key === status);
  return fromWorkflow || DEFAULT_ORDER_STATUS[status] || { label: status, tone: undefined };
}

export const AUDIT_ACTION_LABELS = {
  'business.created': 'Created the business',
  'business.updated': 'Updated the business profile',
  'settings.updated': 'Changed settings',
  'product.created': 'Created a product',
  'product.updated': 'Updated a product',
  'product.price_changed': 'Changed a price',
  'product.deleted': 'Deleted a product',
  'inventory.adjusted': 'Adjusted stock',
  'order.created': 'Order placed',
  'order.status_changed': 'Changed order status',
  'order.cancelled': 'Cancelled an order',
  'order.updated': 'Edited an order',
  'payment.paid': 'Recorded a payment',
  'payment.refunded': 'Recorded a refund',
  'team.member_invited': 'Invited a team member',
  'team.member_updated': 'Changed a team member',
  'team.member_removed': 'Removed a team member',
  'role.created': 'Created a role',
  'role.updated': 'Updated a role',
  'auth.login': 'Signed in',
  'auth.login_failed': 'Failed sign-in',
  'auth.logout': 'Signed out',
  'auth.password_changed': 'Changed password',
  'auth.password_reset': 'Reset password'
};
