/** Interfaces shared across API modules. Types only: nothing here exists at runtime. */
import type { Model } from 'mongoose';

export type SortSpec = Record<string, 1 | -1>;
export type MongoFilter = Record<string, any>;

export interface PageOptions {
  page?: number;
  limit?: number;
  sort?: SortSpec;
  select?: string | Record<string, 0 | 1>;
  populate?: any;
  lean?: boolean;
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PageResult<T = any> {
  items: T[];
  meta: PageMeta;
}

/** Resource-specific rules for `tenantCrud`. Throw an AppError to reject the change. */
export interface CrudHooks {
  /** Returns the data to store. */
  beforeCreate?(data: any, req: any): any;
  afterCreate?(doc: any, req: any): any;
  /** Returns the data to apply to `doc`. */
  beforeUpdate?(data: any, doc: any, req: any): any;
  afterUpdate?(doc: any, req: any): any;
  beforeDelete?(doc: any, req: any): any;
}

export interface CrudOptions {
  model: Model<any>;
  /** Audit name, e.g. "coupon" → "coupon.created". */
  resource: string;
  /** Name used in "X was not found" messages. */
  label: string;
  /** Feature module that must be enabled for the business. */
  module?: string;
  readPermission: string | string[];
  writePermission: string;
  createSchema: any;
  updateSchema: any;
  filterSchema?: any;
  buildFilter?(filters: any, req: any): MongoFilter | Promise<MongoFilter>;
  searchFields?: string[];
  sortFields?: string[];
  defaultSort?: SortSpec;
  auditFields?: string[];
  hooks?: CrudHooks;
}

/** What a payment provider is asked to collect. */
export interface Charge {
  amount: number;
  currency: string;
}
