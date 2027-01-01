# Veylora — Complete Project Documentation

> **One platform. Multiple businesses.**
> Owner: Veylora engineering · Last updated: 2027-01-01 · Status: feature-complete for COD/cash commerce; see [§17](#17-limitations-and-roadmap) for open items.
> Companion document: [AUDIT_REPORT.md](AUDIT_REPORT.md) (security, quality and verification evidence).

## Contents

1. [Executive summary](#1-executive-summary)
2. [What is in the project](#2-what-is-in-the-project)
3. [Quick start and demo accounts](#3-quick-start-and-demo-accounts)
4. [Architecture](#4-architecture)
5. [Engineering rules](#5-engineering-rules)
6. [Multi-business tenancy](#6-multi-business-tenancy)
7. [Roles and permissions](#7-roles-and-permissions)
8. [Business types, workflows and commerce rules](#8-business-types-workflows-and-commerce-rules)
9. [Business settings](#9-business-settings)
10. [Data model](#10-data-model)
11. [Security model](#11-security-model)
12. [UI, theme and design system](#12-ui-theme-and-design-system)
13. [API reference](#13-api-reference)
14. [Configuration (environment variables)](#14-configuration-environment-variables)
15. [Deployment](#15-deployment)
16. [HomeChef migration and demo data](#16-homechef-migration-and-demo-data)
17. [Limitations and roadmap](#17-limitations-and-roadmap)
18. [Testing and quality gates](#18-testing-and-quality-gates)
19. [Repository map](#19-repository-map)

---

## 1. Executive summary

Veylora is a multi-business commerce and management platform rebuilt from the HomeChef food-ordering app. One installation hosts many independent businesses: home chefs, restaurants, cloud kitchens, grocery and retail stores, marketplaces and service businesses. Each business runs its own storefront, catalog, inventory, orders, team, customers, promotions and analytics, and its data is isolated from every other business.

| Audience | What they get |
|---|---|
| **Customers** | Storefront across all businesses, server-side search, live Open/Closed status, persistent cart, delivery or pickup checkout with coupons, real-time order tracking with a visual progress stepper, saved items (favorites), one-click reorder, reviews and reports, saved addresses, live notifications |
| **Business teams** | Live orders board (kitchen display with timers, one-click status, sound alerts and real-time updates), Dashboard with real analytics, orders workflow, product catalog with variants and options, per-branch inventory, CRM, payments reconciliation, coupons and promotions, reviews, reports and CSV exports, team and custom roles, extensive settings, audit log |
| **Platform admins** | Console to create, approve and suspend businesses, manage users, see platform analytics, integration status and the platform-wide audit log |

| Fact | Value |
|---|---|
| Stack | React 19 + Vite 8 (web) · Node.js ≥ 20.19, Express 5, Mongoose 9 / MongoDB 7 (API) |
| Size | 88 backend and 59 frontend source files (tests not counted) |
| Quality | 196 backend tests, 166 frontend tests, 14-step real-browser E2E, 95.7% mutation score on money, pricing and payment rules, 0 type errors, 0 production dependency vulnerabilities |

## 2. What is in the project

### 2.1 Customer-facing features

| Feature | Details |
|---|---|
| Discover | Hero with the top-rated real products, business carousel with colour covers, product grid with server-side search, category/featured/price filters, sorting and pagination |
| Business storefront | Cover, logo, rating, today's hours, promotions with coupon codes, categories, call and report actions; brand colours and RTL applied per business |
| Product dialog | Images, dietary labels, allergens, ingredients, prep time, variants (sizes), option groups (required/max choices, price add-ons), quantity, reviews with business responses |
| Cart | Persistent (survives refresh), one business at a time (prompts before switching), quantities, server-confirmed prices and "price updated" notices |
| Checkout | Delivery or pickup (per business settings), delivery zones with fee and minimum, saved or new address, phone, notes, coupon, payment method, server totals, idempotent submission (safe retries) |
| Orders | List and detail with a visual status stepper that updates live, cancellation while allowed, review after completion, **Order again** (rebuilds the order in the cart from the current menu, matching sizes and extras by name and skipping anything unavailable) |
| Saved | Heart button on every product card and in the product dialog; **Saved** page lists favourites (only published items from active businesses); guests are asked to sign in |
| Open / closed | Storefront badge "Open now · until 22:00" or "Closed · opens tomorrow 09:00" computed in the business timezone (overnight hours supported); a notice when the business only accepts orders during opening hours |
| Account | Profile and photo, addresses, password change, active sessions (sign out others), login history, theme, notification preferences |
| Notifications | Bell with unread count, drawer and mark-read; new notifications arrive **instantly** over a live connection with a toast |

### 2.2 Business workspace (`/app/:businessId`)

| Area | Highlights |
|---|---|
| Dashboard | Welcome panel with live task chips and quick actions; key figures in one strip with comparison vs previous period and sparklines; setup checklist computed from real data; revenue area chart, orders column chart, customer growth, top products, order status, branch performance, inventory alerts, pending tasks, recent orders, activity; date presets and custom range; branch filter; widgets you can show or hide; CSV export |
| Live board | Kitchen display (`/app/:id/live`): one column per open workflow status, oldest first; tickets show items, notes, fulfilment, total and a live timer (green < 20 min, amber < 40 min, red after); one click moves an order to its next status; new orders appear instantly with an optional chime; full-screen "Kitchen mode"; a Live/Reconnecting indicator with automatic polling fallback |
| Orders | Status tabs with counts, search (number, customer, phone), filters (fulfillment, payment, dates), auto-refresh every 30 s, CSV export; detail with progress stepper, permitted transitions only, cancellation with reason, delivery assignment, internal notes, payment recording, activity, printable invoice |
| My deliveries | Delivery staff see only their assigned orders and can move them to out for delivery / completed |
| Products | Table with images, stock, sales; bulk publish/unpublish/feature/archive/delete; duplicate; CSV import with row-level preview; CSV export; form with images (upload or URL), variants, option groups, vertical attributes, custom fields, availability schedule, inventory tracking |
| Categories | Two levels (category and subcategory), ordering, visibility |
| Inventory | Stock per branch (on hand, reserved, available), low-stock filter, adjustments (add/remove or set) with reasons and thresholds, full movement history |
| Customers | Segments (new, repeat, inactive, blocked), spend and average order, tags, notes, block ordering, loyalty points, order and feedback history, CSV export |
| Payments | Collected / refunded / net / outstanding summary; mark paid or failed, partial or full refunds, references, event timeline |
| Coupons & promotions | Percentage or fixed, cap, minimum, dates, total and per-customer limits; storefront banners linked to coupons |
| Reviews | Product reviews and private reports, hide/show, public responses |
| Reports | Sales by day, product performance, inventory, customers, payments, staff activity, coupon performance: on screen, printable, CSV |
| Audit log | Filterable, detail drawer with before/after values |
| Team & roles | Invitations (shareable link when email is not configured), roles, branch scope, disable/remove; custom roles from the permission catalogue |
| Branches | Locations with codes, default branch, delivery zones (fee, minimum, estimate) |
| Settings | 14 sections (see [§9](#9-business-settings)) |
| Global | Real-time updates (Server-Sent Events) for notifications and order changes; Ctrl/Cmd+K search across products, orders, customers, branches and team; notification center; business switcher; branch selector; light/dark/system theme |

### 2.3 Platform console (`/platform`, super admins)

Overview KPIs and orders trend, top businesses (each in its own currency), integration status (payments, email), businesses (create for an existing owner, approve, suspend with a reason, open), users (enable/disable, grant/revoke super admin with a last-admin safeguard), platform audit log, global search.

## 3. Quick start and demo accounts

Requirements: Node.js 20.19+ and MongoDB 7 (local or Atlas).

```bash
# API (terminal 1)
cd Backend
cp .env.example .env          # set MONGO_URI and JWT_SECRET
npm install
npm run dev                   # http://127.0.0.1:5000  (GET /api/health)

# Web app (terminal 2)
cd vite-frontend
cp .env.example .env
npm install
npm run dev                   # http://localhost:5173  (proxies /api and /uploads to :5000)

# Optional, development database only
cd Backend && npm run seed:demo
```

**Demo accounts** (created by the migration and `npm run seed:demo`; the login page lists them with one-click fill in development builds only):

| Role | Email | Password | What to explore |
|---|---|---|---|
| Platform admin | `admin@veylora.local` | `Admin@12345` | Console: businesses, users, audit |
| Business owner | `ayesha.chef@homechef.local` | `Chef@12345` | Dashboard, orders, products, team, settings |
| Owner of two businesses | `sana.chef@homechef.local` | `Chef@12345` | Business switcher; Fresh Basket Grocery inventory and low-stock |
| Other owners | `bilal.chef@homechef.local`, `chef@test.local` | `Chef@12345` | |
| Customer | `ali@homechef.local` (also `fatima@`, `usman@`, `hira@`) | `Customer@12345` | Storefront, checkout with `WELCOME10`, order tracking |
| Delivery rider | `rider@homechef.local` | `Rider@12345` | "My deliveries" only |

Never deploy these accounts to production. The first real platform admin is either a migrated HomeChef `admin` or is promoted in the database: `db.users.updateOne({ email: "you@example.com" }, { $set: { platformRole: "super_admin" } })`.

### Scripts

| Where | Command | Purpose |
|---|---|---|
| Backend | `npm run dev` / `npm start` | Run the API (nodemon / node) |
| Backend | `npm test` | Unit and integration tests on an in-memory MongoDB replica set |
| Backend | `npx vitest run --config vitest.unit.config.js` | Fast unit subset (no database) |
| Backend | `npm run test:mutation` | Mutation testing (pricing, payment rules, CSV, money) |
| Backend | `npm run typecheck` | Type-check the JavaScript through JSDoc (`tsc`, no output files) |
| Backend | `npm run check` | Load every module (smoke check) |
| Backend | `npm run migrate:homechef` / `:apply` | HomeChef migration (dry run / apply) |
| Backend | `npm run seed:demo [-- --reset]` | Development demo data |
| Frontend | `npm run dev` / `build` / `preview` | Dev server / production build / preview |
| Frontend | `npm test` / `npm run lint` / `npm run typecheck` | Component tests / ESLint / type check of shared logic (`api`, `constants`, `hooks`, `utils`) |
| Frontend | `npm run e2e` | Real-browser E2E (API and web app must be running; `E2E_BASE_URL`, `E2E_BROWSER`) |

## 4. Architecture

```
Browser (React SPA)                    Node API (Express 5)                     MongoDB
 ├─ access token in memory   ──/api──▶  requestId → helmet → CORS → limits  ──▶  tenant-scoped
 ├─ httpOnly refresh cookie             → injection guard → rate limit           collections
 └─ cart in localStorage                → authenticate → resolveTenant           (+ TTL indexes)
                                        → requireModule/Permission → validate
                                        → service → envelope / errorHandler
                                        └─ event bus → notifications, alerts
```

### 4.1 Backend (`Backend/src`)

| Folder | Responsibility |
|---|---|
| `config/` | `loadEnv.js` loads `.env` for the API and the scripts; `env.js` validates every environment variable with zod at startup (fails fast in production); `database.js` connection lifecycle |
| `core/constants/enums.js` | Every fixed set of values (order, payment, fulfilment, product, membership and other statuses and types); models, schemas and services take their values from here |
| `types.d.ts` | Shared interfaces used in JSDoc (paging, CRUD options and hooks, filters, charges) |
| `core/http/` | `AppError` + `errors.*` factories; response envelope; `tenantCrud` generic tenant-scoped CRUD router |
| `core/middleware/` | `authenticate` (JWT + live session and user check), `tenant` (business context, `requirePermission`, `requireModule`), `security` (request id, access log, operator-injection guard, CSRF header, rate limiters), `errorHandler` |
| `core/validation/` | zod helpers (`objectId`, `money`, `password`, `phone`, `pagination`, `patchOf`), `validate()` middleware |
| `core/permissions/` | Permission catalogue and system roles |
| `core/config/businessTypes.js` | Business-type registry: modules, workflow, labels, attributes, inventory default |
| `core/settings/registry.js` | Settings sections (schema + defaults), `resolveSettings()` |
| `core/events/bus.js` | In-process event bus (`emit`, `on`, `flush`) |
| `core/utils/` | Money (minor units), CSV (formula-safe), pagination/sort allowlists, slugs |
| `models/` | Mongoose models ([§10](#10-data-model)), registered through `defineModel.js` |
| `modules/payments/` | `payment.rules.js` (pure rules: which actions a status allows, how much can be refunded) and `payment.service.js` (applies them atomically) |
| `modules/catalog/stockFlags.js` | One definition of `inStock` for lists, product details and saved items |
| `modules/` | auth, me, storefront, businesses, branches, team, catalog (products, categories, import), inventory, orders (pricing, checkout, workflow), payments, customers, reviews, promotions, notifications, analytics (+ reports), audit, files, search, platform, realtime (Server-Sent Events) |
| `integrations/` | `email` (log/disabled), `payments` (manual; Stripe boundary disabled), `storage` (local disk, image signature checks) |
| `scripts/` | `migrate-homechef.js`, `seedDemo.js` |
| `app.js` / `server.js` | App factory (used by tests) / process entry with graceful shutdown |

Response envelope: `{ success: true, data, meta? }` or `{ success: false, error: { code, message, details? }, requestId }`.

### 4.2 Frontend (`vite-frontend/src`)

| Folder | Responsibility |
|---|---|
| `app/` | `App.jsx` (lazy, cached route components; legacy redirects), `guards.jsx` (UX-only), `providers/` (Auth, Theme, Feedback [toasts + confirm], Cart, Workspace, Realtime [live stream with reconnect and token refresh], Favorites) |
| `api/client.js` | Axios instance, in-memory token, single-flight refresh, `ApiError` with field errors, CSV download |
| `components/ui/` | Button, Dialog/Drawer (focus trap), Field/Input/Select/Textarea/Switch/Checkbox/Segmented/TagInput/`useForm`, Card, StatCard, Badge, Avatar, Menu, Tabs, Pagination, Empty/Error/AccessDenied states |
| `components/tables/` | `DataTable`: server-driven search/sort/filters/pagination, column visibility, selection and bulk actions, export, skeletons, mobile cards |
| `components/charts/` | Area, column, bar-list and sparkline charts (single series, chart/table toggle, keyboard inspection) |
| `components/navigation/` | Logo, user menu, business switcher, notification center, command palette |
| `components/commerce/` | Product card, product dialog and product browser, price summary, quantity stepper, product image: shared by the storefront, cart, checkout and orders |
| `components/feedback/` | Order progress stepper, `StatusBadge` / `OrderStatusBadge`, `ErrorBoundary` |
| `constants/` | `enums.js` (the same values as the API; `contract.test.js` fails when the two differ), `status.js` (label and tone for every value), `navigation.js` |
| `types/models.d.ts` | Interfaces for API records, used in JSDoc |
| `utils/` | `cart`, `workflow`, `payments`, `brand` (business colours and contrast), `format`, `keyboard`, `navigation` |
| `layouts/` | `StoreLayout`, `AppShell` → `WorkspaceLayout` / `PlatformLayout` |
| `modules/` | auth, storefront (+ checkout), account, onboarding, dashboard (+ getting started), orders, products, inventory, customers, sales, team, settings, insights, platform |
| `hooks/` | `useQuery` (abort + stale protection), `useAction`, `useDebounced`, `useLocalStorage`, `useMediaQuery`, `useHotkey`, `useListParams` (URL-synced lists), `useInterval`, `useSearchField` (search box applied after a pause), `useElementWidth` |
| `styles/` | `tokens.css`, `base.css`, `components.css`, `layout.css`, `commerce.css` (storefront, cart, checkout), `premium.css` ([§12](#12-ui-theme-and-design-system)) |

Every route is its own chunk. Data access always goes through `api/client.js`; pages never call Axios directly.

## 5. Engineering rules

These rules are binding for all contributors.

1. **The server is the authority.** Prices, totals, discounts, tax, stock, permissions and tenant membership are decided by the API. The UI only hides what a user cannot do.
2. **Tenant scope on every query.** Tenant-owned queries use `req.tenant.businessId`; ids from the body are never trusted; referenced ids are re-checked against the same business; foreign tenants get 404.
3. **Validate every input** with zod through `validate()`. Use `patchOf()` for PATCH schemas (zod 4 applies defaults inside `.partial()`).
4. **Thin routes, logic in services.** Reuse `tenantCrud` for plain resources; do not duplicate pricing, stock or permission logic.
5. **Money in minor units.** Use `core/utils/money` and `pricing.js`; never add floats.
6. **Consistency without transactions.** Stock and coupon changes are atomic conditional updates with compensation on failure; add a concurrency test for any new counter.
7. **Audit sensitive actions** via `audit.record`; never log passwords, tokens or card data.
8. **Errors through `errors.*`.** Never return raw exceptions; the error handler formats everything.
9. **No fake data.** Dashboards, reports and widgets show real records or an empty state; demo data lives only in `seedDemo.js` for development databases.
10. **No placeholder integrations that pretend to work.** Unconfigured providers report "not configured" and refuse; they never simulate success.
11. **Settings must do something.** A new setting needs a schema and default in the registry and server-side enforcement.
12. **UI consistency.** Use tokens and shared components; every data view handles loading, empty, error and access-denied states and works from 320 px.
13. **Accessibility.** Labels on every control, focus-visible states, keyboard access for dialogs, menus and charts, `prefers-reduced-motion` respected, never colour alone.
14. **Tests with every change.** Unit tests for pure logic, integration tests for API behaviour (including permission and isolation cases); keep the mutation score ≥ 90% for pricing/money.
    Type checks must stay at 0 errors in both packages.
15. **One source for fixed values.** Use the enums in `constants/enums.js` and the labels in `constants/status.js`; never write a status as a string or a label in a page. Change the API and web enums together.
16. **Dialogs with a form use `FormDialog`.** It submits with Enter, blocks double submits and shows progress.
17. **Secrets stay out of git.** `.env` files are ignored; production refuses to start without a strong `JWT_SECRET`.

## 6. Multi-business tenancy

- **Business** is the tenant; every tenant-owned document carries `businessId`.
- **Membership** links a user to a business with one role (system key or custom role) and an optional `branchIds` scope (empty means all branches). Statuses: invited, active, disabled.
- Tenant APIs live under `/api/businesses/:businessId/...`. `resolveTenant` loads the business and the caller's active membership (or platform-admin status) before any handler runs and exposes `can()`, `canAccessBranch()`, `branchFilter()` and enabled `modules`.
- Disabled modules hide navigation and make their APIs return `MODULE_DISABLED`.
- Suspended or pending businesses block members (`BUSINESS_SUSPENDED` / `BUSINESS_PENDING`) and disappear from the storefront; platform admins keep access.
- Customers are ordinary users; a per-business `CustomerProfile` records their relationship with each business.
- Users can belong to several businesses and switch from the sidebar; the last business opened is remembered.

## 7. Roles and permissions

36 permissions in 10 groups (`core/permissions/catalogue.js`):

| Group | Permissions |
|---|---|
| Business | `business.read`, `business.update`, `branches.manage` |
| Catalog | `products.read`, `products.create`, `products.update`, `products.update_own`, `products.delete`, `products.delete_own`, `products.import`, `categories.manage` |
| Inventory | `inventory.read`, `inventory.adjust` |
| Orders | `orders.read`, `orders.update_status`, `orders.edit`, `orders.cancel`, `orders.export` |
| Delivery | `delivery.read`, `delivery.update`, `delivery.manage` |
| Payments | `payments.read`, `payments.update` |
| Customers | `customers.read`, `customers.update` |
| Marketing | `promotions.manage`, `reviews.read`, `reviews.moderate` |
| Insights | `analytics.read`, `reports.read`, `audit.read` |
| Administration | `team.read`, `team.manage`, `roles.manage`, `settings.read`, `settings.update` |

| System role | Permissions | Summary |
|---|---|---|
| Owner | 36 | Everything; the only member who can grant Admin and change modules |
| Admin | 35 | Everything except `roles.manage` |
| Branch Manager | 23 | Orders, inventory, delivery, payments, catalog editing, reports for their branches |
| Chef / Kitchen | 10 | Create products, edit/delete **own** products, move orders through the workflow |
| Inventory Manager | 9 | Stock, availability, product import/export |
| Delivery Staff | 3 | Only orders assigned to them |
| Custom | any subset | Built in Roles |

Platform roles: `user` (default) and `super_admin`.

**Escalation rules:** members can only grant roles or create custom roles whose permissions they already hold; ownership cannot be granted; members cannot change their own membership or the owner's; disabling or removing a member takes effect on their next request.

## 8. Business types, workflows and commerce rules

| Type | Labels | Workflow | Inventory default |
|---|---|---|---|
| home_chef, restaurant, cloud_kitchen | Dish / Menu item | pending → confirmed → preparing → ready → out_for_delivery* → completed | Off |
| grocery, retail, marketplace, other | Product / Listing | pending → confirmed → processing → ready / out_for_delivery* → completed | On |
| services | Service | pending → confirmed (scheduled) → in_progress → completed | Off |

\* delivery orders only. `cancelled` is allowed from early states.

**Inventory lifecycle:** reserved at placement → committed (deducted) at confirmed/processing/preparing → released if cancelled before commit → restored if cancelled after commit (when `restockOnCancel` is on). Low-stock alerts fire once per threshold crossing.

**Checkout pipeline:**
1. The cart holds only ids and quantities; displayed prices are hints.
2. `POST /me/cart/quote` re-prices from the catalog and validates availability, schedule, stock, zone, minimum order, coupon and tax.
3. `POST /me/checkout` (with `idempotencyKey`) re-quotes, claims the coupon atomically, reserves stock atomically, creates the order, payment and CRM stats, audits, and emits `order.placed`. Any failure undoes the completed steps.
4. Status changes go through `order.service.transition`. It validates the workflow transition and the caller's permission (delivery staff only on assigned orders), and uses an optimistic status check. Side effects follow: stock, COD settlement on completion, loyalty points, sold counts, coupon release on cancel, audit and notifications.

**Pricing:** integer minor units; option add-ons on top of variant or base price; coupon before tax (percentage capped by `maxDiscount`, fixed capped at the eligible subtotal, product targeting); inclusive tax is extracted rather than added; delivery is free at or above the threshold.

## 9. Business settings

Settings are business-scoped, permission-protected (`settings.read` / `settings.update`), validated by the server and merged onto defaults at read time (invalid stored sections fall back to defaults).

| Section | Controls (all enforced) |
|---|---|
| Business profile | Name, description, logo, cover, contact, address, currency, timezone, locale, tax (enabled, label, rate, inclusive, registration) |
| general | Business hours, date format, accepting orders (blocks checkout), **only accept orders during opening hours** (`enforceHours`, off by default; the storefront always shows Open/Closed) |
| appearance | Brand and accent colours, corner style, density (storefront and workspace) |
| modules | Enabled modules (owner only; core modules always on) |
| orders | Auto-confirm, number prefix, minimum order, statuses customers may cancel in, phone required |
| inventory | Allow negative stock, restock on cancel, default low-stock threshold, hide out of stock |
| checkout | Delivery and pickup availability, order notes |
| delivery | Default fee, free-delivery threshold, default estimate (zones live on branches) |
| financial | Payment methods, invoice prefix and footer |
| notifications | Staff new-order alerts and email, low-stock alerts, customer status updates |
| customers | Loyalty points and rate, repeat-customer threshold |
| localization | Text direction (auto from locale / LTR / RTL), first day of week |
| advanced | Custom labels, custom product fields (validated on save), feature flags |
| security & data | Links to account security, roles and exports (passwords and sessions are per person) |

## 10. Data model

| Collection | Key fields / relationships | Notable indexes |
|---|---|---|
| users | email, `password` (bcrypt, select:false), `platformRole`, addresses[], preferences, lockout fields, `legacyRole` | email unique |
| sessions | userId, hashed rotating refresh token + previous hash, ip, user agent, `revokedAt` | TTL on `expiresAt` |
| businesses | slug, type, status, modules, settings, tax, currency, timezone, locale, ownerId, `legacyChefId` | slug unique |
| branches | businessId, code, isDefault, status, deliveryZones[] | (businessId, code) unique |
| memberships | businessId, userId or inviteEmail, role, customRoleId, branchIds[], status, hashed invite token | (businessId, userId) unique partial; (businessId, inviteEmail) unique for invites |
| roles | businessId, name, permissions[] (validated) | (businessId, name) unique, case-insensitive |
| categories | businessId, slug, parentId (two levels) | (businessId, slug) unique |
| products | businessId, price, compareAtPrice, variants[], optionGroups[], attributes, customFields, availability, trackInventory, rating, soldCount, createdBy, soft delete | (businessId, slug) unique; text index |
| inventorylevels | businessId, branchId, productId, onHand, reserved, threshold | (businessId, branchId, productId) unique |
| inventorymovements | type, signed quantity, after values, orderId, actor | (businessId, createdAt) |
| orders | businessId, branchId, sequence/orderNumber, customer snapshot, item and price snapshots, pricing, coupon, fulfillment, payment, statusHistory, inventoryState, idempotencyKey, `legacyOrderId` | (businessId, sequence) unique partial; (customerId, idempotencyKey) unique partial |
| payments | orderId, method, provider, amount, refundedAmount, status, events[] | orderId unique |
| coupons / couponredemptions | Code per business, limits, targeting / one redemption per order | (businessId, code) unique |
| promotions | Storefront banners, optional coupon | businessId |
| reviews | `review` (one per customer per product) or `report`, moderation, response | (productId, customerId) unique for reviews |
| customerprofiles | Per-business CRM: stats, tags, notes, status, loyalty | (businessId, customerId) unique |
| notifications | userId, type, dedupeKey | (userId, dedupeKey) unique; 180-day TTL |
| favorites | userId, productId | (userId, productId) unique; (userId, createdAt) |
| auditlogs | Actor, business, action, resource, sanitised before/after/metadata, ip | Append-only (update/delete hooks throw) |
| counters | Per-business order sequences | — |

**Events:**

| Event | Handler |
|---|---|
| `order.placed` | Notify members with `orders.read` (branch-scoped); optional staff email |
| `order.status_changed` | Notify the customer (business setting + customer preference) |
| `order.assigned` | Notify the assigned delivery staff member |
| `inventory.low` | Notify members with `inventory.adjust` |
| `team.invited` | Notify an existing user of their invitation |
| `review.created` | Notify members with `reviews.read` |

Duplicates are dropped by the `(userId, dedupeKey)` unique index. Every stored notification is also pushed live to the recipient (`notification` event), and order placement or status changes push an `order.updated` event to members who can see the order (and the customer and assigned rider), which refreshes live boards without polling.

## 11. Security model

| Area | Control |
|---|---|
| Access tokens | HS256 pinned, `iss`/`aud`, 15 min; every request re-checks session and user in the database (logout, revocation and disabling are immediate) |
| Refresh tokens | 256-bit random, SHA-256 at rest, rotated on every use. A replaced token keeps working for 10 seconds, because a page reload can cancel a refresh before the browser stores the new token; presenting it later revokes the session. Rotation is atomic, and retries do not extend the 10 seconds; httpOnly cookie scoped to `/api/auth`; cookie endpoints require `X-Veylora-Client: web` (CSRF) |
| Passwords | bcrypt cost 12 (legacy hashes upgraded on login); 8+ characters with letters and numbers; lockout after 5 failures for 15 min; change revokes other sessions, reset revokes all |
| One-time tokens | Reset, verify and invite tokens are random, hashed, expiring and single-use; responses never reveal whether an account exists |
| Input | zod everywhere; unknown keys stripped; `$`, `.`, `__proto__` keys rejected; regex input escaped; 1 MB JSON limit |
| Authorization | Permission and module checks on every tenant route, resource ownership, tenant scoping, 404 for foreign tenants, escalation guards |
| Transport | Helmet (API CSP `default-src 'none'`), exact-match CORS allowlist, request ids, rate limits (login per IP+email, register, reset, checkout, reviews, global) |
| Files | Magic-byte image detection, size limits, random names, `nosniff`, sandboxed CSP on `/uploads` |
| Exports | CSV formula-injection protection |
| Audit | Sensitive actions recorded with secrets redacted; entries immutable through the models |

## 12. UI, theme and design system

### 12.1 Design principles

Calm, premium and data-first: generous spacing, clear hierarchy, near-black ink on paper-white surfaces, one brand colour reserved for actions and state, hairlines instead of heavy shadows, and every screen designed for phones first (320 px) and scaled up to wide monitors.

### 12.2 Brand

| Element | Specification |
|---|---|
| Logo | Rounded, folded-ribbon "V" (back arm translucent, front arm solid white with a soft drop shadow) on a glossy squircle tile: indigo-violet gradient, top sheen, warm amber-to-rose corner glow and an amber four-point spark. Source: `components/navigation/Logo.jsx` (`LogoMark`, `Logo` lockup; colours follow the active brand) and `public/favicon.svg`. Chosen over an angular V and a circular "orb" variant after side-by-side review at 16–128 px on light and dark backgrounds |
| App icons | `public/icon-192.png`, `icon-512.png`, `apple-touch-icon.png` (iOS), `icon-maskable-512.png` (Android adaptive, mark inside the 80% safe zone) and `manifest.webmanifest`, so Veylora can be installed to a home screen with its own icon and theme colour |
| Wordmark | "Veylora", Geist 760, tracking −0.035em |
| Brand colour | `--brand` #5b4cf0 (indigo-violet); businesses can override it in Settings → Appearance |
| Accent | `--accent` #f0a23b (warm amber) |
| Ink panels | `--ink`, `--ink-line`, `--on-ink`, `--on-ink-2`: near-black panels with one soft brand glow, for the dashboard welcome and the sign-in page |
| Business colours | `useBusinessTheme(appearance)` applies a business's colours, corners and density to the whole page while its workspace or storefront is open. Hover, tint and text shades are derived in `tokens.css`; text on the brand colour switches between white and ink to stay readable (`utils/brand.js`) |

### 12.3 Tokens (`styles/tokens.css`)

| Category | Tokens |
|---|---|
| Colour (light/dark) | `--bg`, `--surface`, `--surface-2/3`, `--border`, `--border-strong`, `--text`, `--text-2`, `--text-3`, status `--success/--warning/--danger/--info` with `-soft` variants |
| Typography | Geist (UI) and Geist Mono (numbers, codes); sizes `--text-xs` (12) → `--text-display` (fluid 37–64 px); tight tracking on headings; tabular numerals in tables |
| Spacing | 4 px grid: `--space-1` (4) … `--space-16` (64) |
| Radius | `--radius-xs/sm/md/lg/xl` scaled by `--radius-scale` (Settings: sharp 0.45 / soft 1 / round 1.45) |
| Density | `--control-h` 38 px (compact 34), `--row-pad` |
| Elevation | `--shadow-xs/sm/md/lg`, premium `--shadow-card`, `--shadow-card-hover`, `--glow-brand`, inset highlight |
| Motion | `--ease`, `--ease-out`, durations 120/180/260 ms; all set to 0 under `prefers-reduced-motion` |
| Layout | Sidebar 248 px (68 collapsed), topbar 60 px, content max 1320 px, safe-area insets |
| Charts | Single series in `--chart-1` (validated contrast ≥ 3:1 on light and dark surfaces), 10% area wash, hairline grid |

### 12.4 Themes

Light, dark and system modes (`ThemeProvider`); the saved theme is applied before first paint to avoid flashes. Dark mode is a separately tuned palette with deeper surfaces and stronger glows. Business appearance (colours, radius, density) is applied inside that business's workspace and storefront. RTL is applied automatically for Urdu, Arabic, Persian, Hebrew, Pashto and Sindhi locales, or by setting.

### 12.5 Premium layer (`styles/premium.css`, `styles/commerce.css`)

`premium.css` holds the "ink and paper" finish: solid brand buttons, ink welcome and sign-in panels, key figures as one strip with hairlines, quiet sidebar and tabs, and the live order board. `commerce.css` holds every shopping surface: a photo-led hero, borderless product cards with large images, business cards, cart, checkout and customer orders. Avatars and covers without a picture use muted colours derived from the name, dark enough for white text on every hue (tested).

### 12.6 Components and patterns

| Component | Behaviour |
|---|---|
| Buttons | primary (solid brand), secondary, ghost, soft, danger; sizes sm/md/lg; loading state; icon-only with labels |
| Forms | `Field` wires label, hint, error and `aria-describedby`; `useForm` maps server 422 errors to fields |
| Dialog / Drawer | Focus trap, Escape, scroll lock, focus restore; dialogs become bottom sheets on phones |
| FormDialog | Dialog that owns its form: Enter submits, a second submit is ignored while the first runs, fields stay open on error |
| FileInput | Styled file picker that works with the keyboard; the same file can be chosen twice in a row |
| ChoiceCard | Native radio presented as a card (business type, address, payment method) |
| DataTable | Server-driven; column visibility saved per table; selection and bulk bar; cards under 760 px |
| Charts | Drawn at their real width, so axis text stays readable on phones; Chart/Table toggle, crosshair tooltip, arrow-key inspection, integer ticks for counts |
| Stepper | Order progress, horizontal on desktop and vertical on phones; shows cancellation point |
| Feedback | Toasts with life bar, confirm dialogs, skeletons, empty/error/access-denied states |
| Navigation | Collapsible sidebar with a user card, phone drawer and bottom tab bar, command palette, breadcrumbs; cards shine on hover |

### 12.7 Responsive and accessibility standards

Verified without horizontal overflow at 320, 360, 375, 390, 414, 768, 1024, 1280 and 1440 px. Touch targets of 36–48 px, safe-area padding for notched phones, sticky headers, and readable 15 px base text. Skip links, landmarks, visible focus rings, accessible names on icon buttons, `aria-live` for toasts and tooltips, and keyboard support for menus, dialogs, tabs and charts.

## 13. API reference

Base path `/api`. JSON in and out. Authenticated requests send `Authorization: Bearer <accessToken>`; `/auth/refresh` and `/auth/logout` use the cookie plus `X-Veylora-Client: web`. Lists accept `page` (default 1), `limit` (≤ 100), `q`, `sort` (`field` / `-field`, allowlisted) and return `meta: { page, limit, total, totalPages }`.

Error codes: `VALIDATION_ERROR` 422 (with `details[]`), `UNAUTHORIZED` / `TOKEN_EXPIRED` / `SESSION_INVALID` 401, `PERMISSION_DENIED` / `MODULE_DISABLED` / `BUSINESS_SUSPENDED` / `PRIVILEGE_ESCALATION` 403, `NOT_FOUND` 404, `CONFLICT` / `DUPLICATE` / `INVALID_TRANSITION` / `INSUFFICIENT_STOCK` / `CHECKOUT_INVALID` / `COUPON_INVALID` 409, `RATE_LIMITED` 429.

### 13.1 Health and auth

| Method | Path | Notes |
|---|---|---|
| GET | `/health`, `/ready` | Liveness; readiness (503 without database) |
| POST | `/auth/register` | `name, email, password` (role ignored); sets refresh cookie |
| POST | `/auth/login` | `email, password`; rate limited and lockout |
| POST | `/auth/refresh`, `/auth/logout` | Cookie + client header |
| POST | `/auth/forgot-password`, `/auth/reset-password`, `/auth/verify-email` | One-time token flows |
| GET | `/auth/me` | User and memberships |
| POST | `/auth/resend-verification`, `/auth/change-password` | |
| GET / DELETE / POST | `/auth/sessions`, `/auth/sessions/:id`, `/auth/sessions/revoke-others` | Session management |
| GET | `/auth/login-history` | Last 30 auth events |

### 13.2 Storefront (public)

| Method | Path | Notes |
|---|---|---|
| GET | `/storefront/businesses` | Active businesses (`type`, `q`) |
| GET | `/storefront/businesses/:slug` | Profile, categories, branches/zones, promotions, hours, checkout options, payment methods, theme, `openStatus`, `enforceHours` |
| GET | `/storefront/products` | `businessId, businessType, categoryId, featured, minPrice, maxPrice, dietary, tag, q, sort`; adds `inStock` |
| GET | `/storefront/products/:productId` | Product plus visible reviews |

### 13.3 Customer (`/me`, authenticated)

| Method | Path | Notes |
|---|---|---|
| PATCH | `/me/profile` | Name, phone, preferences |
| POST | `/me/avatar` | Image upload |
| POST / PATCH / DELETE | `/me/addresses[/:id]` | Up to 10, one default |
| POST | `/me/cart/quote` | Server-priced quote, `canCheckout` |
| POST | `/me/checkout` | Quote body + `paymentMethod, notes, idempotencyKey, fulfillment{phone, address}`; 201, or 200 with `meta.replayed` |
| GET | `/me/orders`, `/me/orders/:id` | Own orders (detail includes the business workflow and `canCancel`) |
| POST | `/me/orders/:id/cancel` | Only in customer-cancellable statuses |
| POST | `/me/reviews`, `/me/reports` | Review after a completed order; private report |
| GET / POST / DELETE | `/me/notifications`, `/me/notifications/read` | List (`unreadCount`), mark read, clear read |
| GET / PUT / DELETE | `/me/favorites`, `/me/favorites/:productId` | Saved products (`{ ids, items }`); PUT is idempotent |
| GET | `/me/stream` | Server-Sent Events: `ready`, `notification`, `order.updated`; heartbeat every 25 s; max 5 streams per user; send the bearer token as a header (fetch-based client) |

### 13.4 Business (`/businesses`)

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/businesses` | — | The caller's memberships |
| GET | `/businesses/metadata` | — | Business types, permission catalogue |
| POST | `/businesses` | — | Self-serve onboarding; creator becomes owner |
| GET | `/:id` | member | Context: business, role, permissions, modules, branches, settings, type config |
| PATCH | `/:id` | `business.update` | Profile, regional, tax; modules owner-only |
| GET / PATCH | `/:id/settings`, `/:id/settings/:section` | `settings.read` / `settings.update` | Validated sections |

All rows below are prefixed with `/businesses/:id`:

| Resource | Endpoints | Permission |
|---|---|---|
| Branches | `GET/POST /branches`, `GET/PATCH/DELETE /branches/:bid` | `business.read` / `branches.manage` |
| Categories | `GET/POST /categories`, `GET/PATCH/DELETE /categories/:cid` | `products.read` / `categories.manage` |
| Products | `GET /products`, `GET /products/:pid`, `POST /products`, `PATCH /products/:pid`, `DELETE /products/:pid`, `POST /products/:pid/duplicate`, `POST /products/bulk`, `GET /products/export`, `POST /products/import/preview`, `POST /products/import/commit` | `products.*` (own-variants for chefs), `products.import` |
| Inventory | `GET /inventory`, `GET /inventory/movements`, `POST /inventory/adjust` | `inventory.read` / `inventory.adjust` |
| Orders | `GET /orders`, `GET /orders/status-counts`, `GET /orders/export`, `GET /orders/delivery-staff`, `GET /orders/:oid`, `GET /orders/:oid/invoice`, `POST /orders/:oid/status`, `PATCH /orders/:oid` | `orders.*`, `delivery.*` |
| Payments | `GET /payments`, `GET /payments/summary`, `POST /payments/:pid/events` | `payments.read` / `payments.update` |
| Customers | `GET /customers`, `GET /customers/export`, `GET /customers/:uid`, `PATCH /customers/:uid` | `customers.read` / `customers.update` |
| Coupons, promotions | `GET/POST /coupons`, `GET/PATCH/DELETE /coupons/:id` (same for `/promotions`) | `promotions.manage` |
| Reviews | `GET /reviews`, `PATCH /reviews/:rid` | `reviews.read` / `reviews.moderate` |
| Team | `GET /team/members`, `POST /team/invitations`, `PATCH/DELETE /team/members/:mid`, `GET/POST /team/roles`, `PATCH/DELETE /team/roles/:rid` | `team.*`, `roles.manage` |
| Analytics, reports, audit | `GET /analytics/dashboard`, `GET /reports`, `GET /reports/:report?format=json\|csv`, `GET /audit-logs` | `analytics.read`, `reports.read`, `audit.read` |
| Uploads, search | `POST /uploads?purpose=product\|logo\|cover\|promotion`, `GET /search?q=` | Write permissions / readable results only |

Invitations: `GET /api/invitations/preview?token=` (public), `POST /api/invitations/accept` (authenticated, email must match).

### 13.5 Platform (`/platform`, super admin)

`GET /dashboard`, `GET /integrations`, `GET /search`, `GET/POST /businesses`, `PATCH /businesses/:id/status`, `GET /users`, `PATCH /users/:id`, `GET /audit-logs`.

HomeChef endpoints (`/api/dishes*`, `/api/orders/place|all|update|chef`, `/api/feedback*`) were replaced. Their frontend routes redirect (`/home`, `/chef`, `/admin`, `/admin-dishes`, `/profile`).

## 14. Configuration (environment variables)

### 14.1 API (`Backend/.env`; template in `Backend/.env.example`)

| Variable | Default | Notes |
|---|---|---|
| `NODE_ENV` | development | `production` enables strict checks |
| `PORT` | 5000 | |
| `MONGO_URI` | `mongodb://127.0.0.1:27017/veylora` | |
| `JWT_SECRET` | dev-only fallback | Required in production (≥ 32 chars) |
| `JWT_ACCESS_TTL` | 15m | |
| `REFRESH_TOKEN_TTL_DAYS` | 30 | |
| `CORS_ORIGINS` | localhost:5173 | Exact origins, comma-separated |
| `APP_URL` | http://localhost:5173 | Used in emailed links |
| `COOKIE_SECURE` / `COOKIE_SAMESITE` | secure in production / lax | `none` requires secure |
| `TRUST_PROXY` | — | Set behind a proxy |
| `EMAIL_PROVIDER` / `EMAIL_FROM` | log | `log` prints links in development only |
| `REQUIRE_EMAIL_VERIFICATION` | false | |
| `ALLOW_SELF_SERVE_BUSINESSES` / `AUTO_APPROVE_BUSINESSES` | true / true in dev, false in prod | |
| `UPLOAD_DIR`, `MAX_UPLOAD_MB`, `PUBLIC_API_URL` | uploads, 5, — | |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_ADAPTER_ENABLED` | — | Card payments are not implemented; keep disabled |
| `BCRYPT_ROUNDS`, `MAX_FAILED_LOGINS`, `LOCKOUT_MINUTES`, `LOG_LEVEL` | 12, 5, 15, info | |

### 14.2 Web (`vite-frontend/.env`)

| Variable | Default | Notes |
|---|---|---|
| `VITE_API_BASE_URL` | /api | Full URL if the API is on another origin |
| `VITE_ASSET_BASE_URL` | — | Prefix for `/uploads` images on another origin |
| `VITE_DEV_API_TARGET` | http://127.0.0.1:5000 | Dev proxy target |

## 15. Deployment

Veylora needs a persistent Node API, MongoDB and static hosting; it cannot run as a static-only site.

```
https://app.example.com  (vite-frontend/dist)
   └─ /api/*, /uploads/*  → reverse proxy → Node API (Render, Railway, Fly.io, VM or container)
                                               └─ MongoDB Atlas (replica set)
```

Serving the API on the same origin keeps the refresh cookie first-party (`SameSite=Lax`). If the API must be on another site, set `COOKIE_SAMESITE=none`, `COOKIE_SECURE=true`, the exact `CORS_ORIGINS`, and `VITE_API_BASE_URL` / `VITE_ASSET_BASE_URL`.

**API:** `npm ci --omit=dev && NODE_ENV=production node server.js`. Health `GET /api/health`, readiness `GET /api/ready`. SIGTERM/SIGINT drains requests and events, then closes MongoDB (15 s timeout). JSON logs go to stdout/stderr.

**Web:** `npm ci && VITE_API_BASE_URL=/api npm run build`; serve `dist/` with SPA fallback and long-cache `assets/*`. Recommended headers: CSP (self, Google Fonts, `data:`/`https:` images, the inline theme script hash), `nosniff`, `strict-origin-when-cross-origin`, a restrictive `Permissions-Policy`.

**Scaling beyond one instance:** move rate limiting to a shared store (Redis), fan live events out through Redis pub/sub (the SSE registry is in-process), the event bus to a durable queue (BullMQ, Redis Streams or SQS), and uploads to object storage (S3/R2 adapter in `integrations/storage`). Proxies must not buffer `/api/me/stream` (the API sends `X-Accel-Buffering: no`; on nginx also set `proxy_buffering off` and a read timeout above 30 s).

**CI:** `.github/workflows/ci.yml` runs backend type check, tests and audit, frontend lint, type check, tests, build and audit, and E2E against MongoDB 7 with Chrome, uploading screenshots.

**Production checklist:**
- [ ] Strong `JWT_SECRET` in a secret manager
- [ ] Real HTTPS `CORS_ORIGINS` and `APP_URL`; `TRUST_PROXY` set
- [ ] Atlas IP allowlist, least-privilege user, backups
- [ ] Persistent uploads storage
- [ ] Email provider adapter
- [ ] Migration applied after a backup
- [ ] A real platform admin; demo accounts absent
- [ ] CI green

## 16. HomeChef migration and demo data

`Backend/scripts/migrate-homechef.js` converts a HomeChef database in place and is idempotent.

| HomeChef | Veylora |
|---|---|
| `role: admin` | `platformRole: super_admin` (role kept in `legacyRole`) |
| `address` text | Default saved address |
| Each chef | `home_chef` business "<Chef>'s Kitchen" with owner membership, main branch and default categories |
| `dishes` | Published products (price, image, category, rating; `legacyDishId`) |
| `orders` | One order per chef business with snapshots, payment record and CRM stats; totals recalculated from item prices (`legacyOrderId`) |
| `feedbacks` | Private reports on the chef's business |

**Steps:**
1. Run your own `mongodump`.
2. Dry run: `npm run migrate:homechef`.
3. Apply: `npm run migrate:homechef:apply`. This backs up `users`, `dishes`, `orders` and `feedbacks` to `legacy_backup_<timestamp>_*`, converts the data, then builds indexes.
4. Sign in with existing credentials (passwords remain valid).

**Rollback** (mongosh, API stopped):

```js
const ts = '<timestamp>';
for (const name of ['users', 'dishes', 'orders', 'feedbacks']) {
  db[name].drop();
  db[`legacy_backup_${ts}_${name}`].aggregate([{ $out: name }]);
}
```

**Local state (2026-11-22):** the local `homechef` database was migrated (backup `legacy_backup_20261121211144_*`): 10 users, 4 chef businesses, 27 products, 16 → 26 orders, 8 reports. `seedDemo.js` then added coupons (`WELCOME10`), a promotion, delivery zones, a rider, the Fresh Basket Grocery business with tracked stock, and the demo admin. Six demo orders with future timestamps (produced by the old seeder) were clamped to the past.

## 17. Limitations and roadmap

| Item | Status | Next step |
|---|---|---|
| Email delivery | Not configured (log in development) | Add an SMTP/SES/Resend adapter; enable verification and staff emails |
| Card payments | Adapter boundary only; refuses to process | Stripe PaymentIntents + webhook signature verification + refunds |
| Live tracking / maps | Not implemented | Maps provider, geocoded zones, courier location feed |
| Excel / PDF | CSV exports; browser "Save as PDF" | Native `.xlsx` export and server-side PDF invoices |
| Image optimisation | Validated, not resized | `sharp` thumbnails or a CDN transform |
| Horizontal scaling | In-process rate limits, events and live-stream registry | Redis store, Redis pub/sub for live events, durable queue |
| Translations | RTL and formatting ready; English text | i18n catalogue (Urdu first) |
| Loyalty redemption | Points accrue; no redemption at checkout | Points-as-discount rule in pricing |

## 18. Testing and quality gates

| Suite | Location | What it proves |
|---|---|---|
| Backend unit (113) | `Backend/tests/unit` | Pricing, coupons, tax, schedules, business hours (overnight, timezone, next opening), CSV, money, env, settings, permissions, workflows, tokens, injection guard, validation, payment and refund rules, mutation-hardening edge cases |
| Backend integration (83) | `Backend/tests/integration` | Auth lifecycle and attacks, tenant isolation and IDOR, privilege escalation, ownership, branch scope, settings enforcement, audit immutability, storefront, checkout integrity, coupon and inventory concurrency, workflow, delivery staff, refunds, analytics, reports, reviews, import, uploads, migration, opening-hours enforcement, favorites, live stream (auth required, notification push, staff notified when an order is placed), sign-in surviving a cancelled refresh and several tabs, partial updates keeping other fields, simultaneous refunds |
| Frontend (166) | `vite-frontend/src/test` | Formatting, `ApiError`, cart, DataTable, accessible fields, `useForm`, permission-aware navigation, statuses, live-board helpers (next status, elapsed time), Open/Closed badge, `FormDialog`, menus and tabs by keyboard, cart and reorder rules, business colours and contrast, charts, stock adjustment, cancelling an order, file pickers by keyboard, and the contract between web and API enums |
| E2E (14 steps) | `vite-frontend/e2e/smoke.mjs` | Register → onboard → product → mobile checkout → workflow → dashboard revenue → audit → access denied → 9-width overflow check → dark mode, with zero console errors |
| Mutation | `Backend/stryker.config.json` | 95.7% on `pricing.js`, `payment.rules.js`, `csv.js`, `money.js` |

Integration tests use `mongodb-memory-server` (local `mongod` reused when installed). Vitest 5 note: use the injected globals; importing `describe`/`expect` from `vitest` in this setup loads a second runner instance.

**Release gate:** all suites green, type checks and lint at 0 errors, build passes, `npm audit --omit=dev` clean, mutation ≥ 90% on pricing and money.

## 19. Repository map

```
Veylora/
├─ DOCUMENTATION.md          this document
├─ AUDIT_REPORT.md           security and quality audit
├─ .github/workflows/ci.yml  CI pipeline
├─ Backend/
│  ├─ server.js              entry (→ src/server.js)
│  ├─ src/ (config, core, models, modules, integrations, app.js, server.js)
│  ├─ scripts/ (migrate-homechef.js, seedDemo.js)
│  ├─ tests/ (unit, integration, setup, helpers.js)
│  ├─ vitest.config.js, vitest.unit.config.js, stryker.config.json, tsconfig.json, .env.example
└─ vite-frontend/
   ├─ index.html, vite.config.js, vitest.config.js, eslint.config.js, tsconfig.json, .env.example
   ├─ public/ (favicon.svg, icon-192.png, icon-512.png, apple-touch-icon.png, icon-maskable-512.png, manifest.webmanifest)
   ├─ e2e/smoke.mjs
   └─ src/ (app, api, components, constants, hooks, layouts, modules, styles, test, types, utils, main.jsx)
```
