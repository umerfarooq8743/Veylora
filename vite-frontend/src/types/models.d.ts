/**
 * Shapes the API returns, used from JavaScript through JSDoc:
 *   /** @param {import('../types/models').Order} order *\/
 * Only fields the web app reads are listed.
 */
import type { COUPON_TYPE, FULFILLMENT_TYPE, ORDER_STATUS, PAYMENT_METHOD, PAYMENT_STATUS } from '../constants/enums';

type ValueOf<T> = T[keyof T];

export type Id = string;
export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'accent';
export type OrderStatus = ValueOf<typeof ORDER_STATUS>;
export type FulfillmentType = ValueOf<typeof FULFILLMENT_TYPE>;
export type PaymentMethod = ValueOf<typeof PAYMENT_METHOD>;
export type PaymentStatus = ValueOf<typeof PAYMENT_STATUS>;
export type CouponType = ValueOf<typeof COUPON_TYPE>;

export interface StatusMeta {
  key?: string;
  label: string;
  tone?: Tone;
  terminal?: boolean;
}

export interface Workflow {
  statuses?: StatusMeta[];
  transitions?: Record<string, string[]>;
  deliveryOnly?: string[];
}

export interface StatusEvent {
  status: string;
  at?: string;
  note?: string;
}

export interface BusinessRef {
  _id: Id;
  name: string;
  slug?: string;
  currency?: string;
  locale?: string;
}

export interface Variant {
  _id: Id;
  name: string;
  price: number;
  active?: boolean;
}

export interface ProductOption {
  _id: Id;
  name: string;
  priceDelta?: number;
}

export interface OptionGroup {
  _id?: Id;
  name: string;
  required?: boolean;
  maxSelect?: number;
  options: ProductOption[];
}

export interface Product {
  _id: Id;
  name: string;
  price: number;
  compareAtPrice?: number;
  images?: { url: string; alt?: string }[];
  variants?: Variant[];
  optionGroups?: OptionGroup[];
  businessId?: BusinessRef;
  available?: boolean;
  inStock?: boolean;
}

export interface CartLine {
  key: string;
  productId: Id;
  variantId: Id | null;
  variantName: string;
  options: Id[];
  optionLabels: string[];
  name: string;
  imageUrl: string;
  quantity: number;
  /** Display only until the server quote arrives. */
  priceHint: number;
}

export interface Cart {
  business: BusinessRef | null;
  items: CartLine[];
}

export interface OrderItem {
  _id?: Id;
  productId?: Id;
  name: string;
  variantId?: Id | null;
  variantName?: string;
  options?: { group?: string; name: string }[];
  quantity: number;
}

export interface Order {
  _id: Id;
  orderNumber: string;
  status: OrderStatus;
  createdAt: string;
  items: OrderItem[];
  fulfillment?: { type?: FulfillmentType };
  statusHistory?: StatusEvent[];
  /** Customer endpoints only: whether the business still allows the customer to cancel. */
  canCancel?: boolean;
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}
