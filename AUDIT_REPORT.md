# Veylora (formerly HomeChef) — Audit Report

> First audit: 2026-11-21 (HomeChef) · Updated: 2026-11-22 (after the Veylora transformation) and 2027-01-01 (premium UI, centralisation and type checking)
> Scope: all source in `Backend/` and `vite-frontend/`, dependencies, runtime behaviour (API tests on MongoDB, real-browser E2E, manual screenshots), UI/UX and accessibility, and the HomeChef data migration.
> Companion document: [DOCUMENTATION.md](DOCUMENTATION.md).

## 1. Executive summary

HomeChef was a single-marketplace prototype with three critical security flaws: client-controlled order totals, self-assigned admin roles, and client-supplied order items. It had no tenancy, minimal tests and vulnerable dependencies. Veylora replaces it with a multi-business platform in which every security-relevant decision is made on the server and is covered by automated tests.

| Area | HomeChef (before) | Veylora (now) | Rating |
|---|---|---|---|
| Order totals | Taken from the browser | Recalculated on the server in minor units; tests prove client prices are ignored | ✅ Resolved |
| Registration role | `role: admin` accepted | Role never read from input | ✅ Resolved |
| Authorization | Role inside the JWT, partial checks | DB-backed session and user per request; 36-permission catalogue; tenant isolation; ownership | ✅ Strong |
| Tenancy | None | Businesses, memberships, branch scope, 404 for foreign tenants | ✅ Strong |
| Tokens | 1 h JWT in localStorage | 15 min in-memory access token + rotating httpOnly refresh cookie with reuse detection | ✅ Strong |
| Errors | Raw error objects returned | Standard envelope; no stacks or database errors | ✅ Resolved |
| Validation | Ad hoc | zod everywhere; operator-injection guard | ✅ Strong |
| Dependencies | Critical and high advisories in both apps | Production: 0 vulnerabilities in both | ✅ Clean |
| Tests | 6 unit tests | 196 backend + 166 frontend + 14-step E2E + 95.7% mutation score + type checks | ✅ Strong |
| UI/UX | Basic pages, desktop-first | Premium design system, light/dark, mobile-first, accessible | ✅ Strong |

**Residual risk:** low for the current scope (COD/cash commerce, single API instance). The open items in §9 are integrations (email, card payments, maps) and scaling infrastructure. They are not defects in the shipped behaviour.

## 2. Original HomeChef findings and resolution

| # | Severity | Finding | Resolution and evidence |
|---|---|---|---|
| 1 | Critical | `POST /orders/place` trusted the client `totalPrice` and item prices | `checkout.service` re-prices from the database; `commerce.test.js › ignores client prices and totals` |
| 2 | Critical | Order items (name, price, chef) were client-supplied | Lines built from published catalog records with snapshots; foreign, draft and unavailable items rejected (`blocks unavailable, draft, foreign…`) |
| 3 | Critical | `POST /auth/register` accepted `role: admin` | Role never read; `auth.test.js › ignores any client-supplied role` |
| 4 | High | Any customer could overwrite a dish rating | One review per customer per product, only after a completed order; average recomputed (`allows one review per purchased product…`) |
| 5 | High | Raw database errors returned to clients | Central `errorHandler`; tests assert no stack or `node_modules` in responses |
| 6 | High | Missing input validation (crash on a missing email) | zod schemas on all routes; 422 with field details |
| 7 | High | Vulnerable mongoose (`$nor` sanitizeFilter), `jws`, `body-parser`, `axios`, `form-data`, zod 3 | Upgraded; production audit clean |
| 8 | Medium | Cart lost on refresh; no quantities | Persistent cart with quantities, variants and options; server quote |
| 9 | Medium | Chefs could not edit or delete dishes | Product CRUD with ownership (`products.update_own`) |
| 10 | Medium | Search and filters only on the current page | Server-side search, filters, sort and pagination |
| 11 | Medium | Authorization read from localStorage | Permissions served by the API; server enforces every rule |
| 12 | Medium | Password reset flow non-functional | Hashed, expiring, single-use tokens; email adapter clearly reports "not configured" |
| 13 | Low | `AdminFeedback` page unreachable | Replaced by Reviews & Reports and the audit log |

## 3. Security controls and verification

| Control | Verified by |
|---|---|
| Invalid, forged, `alg:none` and expired JWTs rejected | `core.test.js › tokens`, `auth.test.js › rejects missing, malformed…` |
| Refresh rotation and reuse detection | `auth.test.js › rotates refresh tokens and revokes the session on reuse`. A replaced token is accepted for 10 seconds (see §4): someone holding a stolen token could use it in that window, and its later use is still detected |
| CSRF header on cookie endpoints | `auth.test.js › requires the client header` |
| Logout, disable and password change take effect immediately | `auth.test.js` session tests |
| Lockout and login rate limiting | `locks the account after repeated failures`; `limits repeated login attempts`; also seen live (HTTP 429 after repeated demo logins) |
| Reset tokens hashed, single-use and expiring | `uses single-use, expiring, hashed tokens…`, `rejects expired reset tokens` |
| NoSQL operator injection rejected | `rejects NoSQL operator injection`, `hasDangerousKey` unit tests |
| Tenant isolation and IDOR on 11 resources | `tenancy.test.js › blocks every tenant-scoped resource…`, `prevents IDOR…` |
| Body `businessId` ignored; cross-tenant references rejected | `ignores a businessId injected…`, `rejects references to another business…` |
| Privilege escalation blocked | `admins cannot grant admin, ownership, or permissions they lack`, `members cannot change their own role…` |
| Ownership (chef vs chef) and branch scope | `chefs can only modify products they created`, `branch managers only see their branches` |
| Suspension enforced, hidden from storefront | `platform admins can access any business; suspension blocks members` |
| No overselling or coupon over-redemption under concurrency | `never oversells under concurrent checkouts`, `survives concurrent redemption attempts…` |
| Idempotent checkout | `is idempotent for retried submissions` |
| Uploads accept real images only | `accepts real images only for uploads` |
| Audit log immutable and free of secrets | `is immutable through the model layer`, `never stores passwords or tokens` |
| Security headers, CORS allowlist, body size limit | `sets security headers…`, `does not grant CORS to unknown origins`, `rejects oversized bodies` |
| Demo credentials excluded from production bundle | Build check: 0 occurrences in `dist/assets` |
| Live stream requires authentication and is capped per user | `engagement.test.js › rejects anonymous connections`; 5 streams per user, 25 s heartbeat, closed on shutdown |
| Favorites are private and limited to published products | `engagement.test.js › saves, lists and removes published products only` |
| Opening-hours enforcement is server-side | `engagement.test.js › blocks checkout only when enforcement is on` |
| Real-time delivery verified end to end | Browser check: a live board went from 2 to 3 tickets without refreshing when a customer ordered; notification toast shown |

## 4. Defects found and fixed during the transformation

| Defect | Impact | Fix |
|---|---|---|
| zod 4 applies `.default()` inside `.partial()` | Every PATCH silently reset omitted fields | `patchOf()` strips defaults; unit-tested |
| Password change logged out the session that made it | Poor UX | Rely on session revocation, not `iat` |
| Delivery assignment accepted non-delivery members | Wrong person assigned | Assignee must hold `delivery.update` |
| Unique `(businessId, sequence)` index failed on un-migrated databases | Index build error | Partial index; migration builds indexes after conversion |
| Register → onboarding redirect raced the guest guard | Sellers landed on the home page | Guard only redirects users already signed in on arrival |
| Checkout response `meta` broke the order redirect | `/orders/undefined` | Client reads `data` explicitly |
| Order chart y-axis duplicated ticks for small counts | Misleading axis | Integer tick steps |
| Old seeder produced future timestamps | "Placed in 10 hours" | Seeder clamps; local demo data corrected |
| Redeclared `tone` variable in `StatCard` (premium pass) | Dev server crash overlay | Renamed; build and tests re-run |
| Glass buttons unreadable in dark mode (premium pass) | Low contrast | Specific overrides; re-verified by screenshot |
| Reloading a page while it was still loading signed the user out (2027-01-01) | The cancelled refresh looked like a stolen token, so the session was revoked | 10-second grace period for the replaced token, atomic rotation, one refresh at a time across tabs |
| "Set exact count" with an empty box saved zero stock (2027-01-01) | Product shown as sold out | Save is disabled until a count is entered |
| Refunds sent at the same moment could exceed the amount paid (2027-01-01) | Wrong payment records | Refund rules in one pure module, applied with an atomic conditional update |
| Business colours changed only some elements; white text on light colours was unreadable (2027-01-01) | Inconsistent branding, low contrast | `useBusinessTheme`, derived shades, automatic text colour |
| Chart labels shrank with the chart (2027-01-01) | Unreadable on phones | Charts are drawn at their real width |
| Large amounts broke across two lines in the key figures (2027-01-01) | "Rs 9,15 / 0" on the dashboard | Amounts never wrap; the sparkline shrinks instead |
| Demo orders were all dated today (2027-01-01) | Mongoose drops changes to `createdAt` without an error | The seeder writes the date through the driver |
| Cancelling an order closed the dialog even when the request failed (2027-01-01) | The typed reason was lost | The dialog and reason stay until the request succeeds |
| File pickers could not be reached with the keyboard (2027-01-01) | No image upload or import without a mouse | Shared `FileInput` |
| Order chart axis read 0, 3, 5, 8, 10 (2027-01-02) | Uneven steps from rounding 2.5 | Count axes only use whole-number steps |
| Buttons cut off business names in lists on phones (2027-01-02) | Similar names looked the same | Buttons move below the name when space is short |

## 5. Code quality and architecture

| Aspect | Assessment |
|---|---|
| Structure | Domain modules with thin routes and services; shared core for validation, errors, tenancy, permissions, settings, money, CSV |
| Duplication | Generic `tenantCrud` for plain resources; one pricing engine shared by quote, checkout and migration; one `DataTable` for all lists |
| Configuration | Validated environment; settings registry with schemas and defaults; business-type registry for verticals |
| Consistency | Standard response envelope and error codes; URL-synced list state; shared form and feedback patterns |
| Single sources | Enums shared by models, schemas and services; the web copy is checked against the API by a contract test; labels, payment actions, cart rules, workflow helpers and brand colours each live in one module |
| Types | `tsc` checks the JavaScript through JSDoc in both packages: 0 errors. In the web app this covers shared logic, not the `.jsx` components |
| Lint | 0 errors. 29 warnings remain, all advisory React Compiler rules (`refs`, `set-state-in-effect`) and fast-refresh export notices on provider files; reviewed and accepted |
| Tests | 113 unit + 83 integration (backend), 166 frontend, 14-step E2E, mutation 95.7% |
| Data integrity | Atomic conditional updates with compensation (no multi-document transactions required); snapshots on orders; soft deletes for products; immutable audit |

## 6. UI/UX, accessibility and responsive audit

| Area | Finding | Status |
|---|---|---|
| Visual design | Premium token-based "ink and paper" system: one brand colour, hairlines, large product photos, custom "V" logo, muted per-name avatars and covers | ✅ |
| Themes | Light, dark, system; no flash on load; per-business brand colours, radius and density | ✅ |
| Information design | Welcome banner with live task chips; KPI tiles with comparison and sparklines; setup checklist from real data; order progress stepper | ✅ |
| States | Loading skeletons, empty states with actions, error with retry, access-denied, offline/timeout messages | ✅ |
| Forms | Labels, hints, inline server errors, required markers, `aria-invalid`/`aria-describedby` | ✅ |
| Keyboard and screen readers | Skip links, landmarks, focus-visible, focus-trapped dialogs, accessible names on icon buttons, live regions, keyboard-inspectable charts with table view | ✅ |
| Motion | Subtle transitions; disabled under `prefers-reduced-motion` | ✅ |
| Charts | Single series per chart, no dual axes, validated colour contrast on light and dark surfaces, chart/table toggle | ✅ |
| Responsive | No horizontal overflow at 320–1440 px on storefront, orders, dashboard, products, settings; bottom tab bar, drawers and table cards on phones; safe-area aware | ✅ |
| Resilience | Product media fall back to a gradient when external images fail or load slowly | ✅ |
| Gaps | UI text is English only (RTL ready); no automated axe scan in CI yet | ⚠ Roadmap |

## 7. Performance

| Item | Status |
|---|---|
| Code splitting | Every route lazy-loaded; vendor, router and icon chunks separated |
| Network | Request cancellation and stale-response protection; debounced search; polling paused when the tab is hidden |
| Queries | Indexed tenant queries, bounded aggregations with row caps, paginated lists, projections on public endpoints |
| Caching | No shared caches holding tenant data (avoids leakage) |
| Open | Image resizing/CDN; Redis-backed rate limiting and queue for multi-instance deployments |

## 8. Dependencies and supply chain

| Scope | Result |
|---|---|
| Backend production (`npm audit --omit=dev`) | 0 vulnerabilities. On 2027-01-01 this showed 2 critical entries (MongoDB driver, Mongoose); the driver fix exists only from version 7.9, so Mongoose was upgraded from 8 to 9 and the full suite re-run |
| Frontend (full) | 0 vulnerabilities |
| Backend dev tooling | 5 moderate advisories inside Stryker's own dependencies (`minimatch`, `qs` via `typed-rest-client`); no non-breaking fix; not installed in production |
| CI | Fails on high-severity production advisories |

## 9. Risk register (open items)

| # | Risk / gap | Likelihood | Impact | Mitigation now | Recommended action |
|---|---|---|---|---|---|
| R1 | No email provider: reset, verification and invitation emails are not delivered | High | Medium | Links printed in development; invite link shown to the inviter | Implement an SMTP/SES/Resend adapter before launch |
| R2 | Card payments unavailable | Certain | Medium | Card method hidden; adapter refuses and never fakes success | Implement Stripe with webhook verification |
| R3 | In-process rate limits, events and live-stream registry with multiple instances | Medium | Medium | Single instance supported; clients fall back to polling when the stream drops | Redis store, Redis pub/sub for live events, durable queue |
| R9 | Proxies that buffer responses delay live updates | Medium | Low | `X-Accel-Buffering: no`, heartbeats, automatic reconnect, polling fallback | Disable buffering for `/api/me/stream` on the reverse proxy |
| R4 | Local-disk uploads lost on ephemeral hosts | Medium | Medium | Persistent volume documented | S3/R2 adapter |
| R5 | Demo accounts in a shared database | Low | High | Seeder refuses production; demo list shown only in development builds | Never run the seeder against production; delete demo users if copied |
| R6 | Unknown password for migrated `admin@test.local` | Low | Low | Demo admin available | Reset via forgot-password once email is configured, or reset in the database |
| R7 | No live delivery tracking | Certain | Low | Status-based tracking with honest copy | Maps/courier integration |
| R8 | English-only UI text | Certain | Low | RTL and formatting ready | i18n catalogue (Urdu) |

## 10. Verification results

### 10.1 2027-01-01

| Check | Result |
|---|---|
| Backend tests | 196 / 196 passed (113 unit, 83 integration) on Mongoose 9 |
| Frontend tests | 166 / 166 passed |
| Type checks | 0 errors in both packages |
| Lint / build | 0 errors, 29 warnings / pass |
| Mutation testing | 95.7% of 558 mutants (pricing 95.7%, payment rules 100%, CSV 93.5%, money 100%) |
| E2E (Chrome, production build, separate in-memory database) | 14 / 14 steps, 0 console errors, no overflow at 9 widths |
| Visual review | Screenshots of storefront, product, cart, checkout, orders, dashboard, board, products, settings, sign-in, platform admin, reports and invoice; desktop and 390 px, light and dark |
| `npm audit --omit=dev` | 0 vulnerabilities in both apps |

### 10.2 2026-11-22

| Check | Result |
|---|---|
| Backend tests | 165 / 165 passed (97 unit, 68 integration) |
| Frontend tests | 28 / 28 passed |
| E2E (Chrome) | 14 / 14 steps, 0 console errors (re-run after the live-updates, favorites, reorder and opening-hours release) |
| Premium pass verification | Build passes, 20/20 frontend tests, screenshots reviewed in light, dark, 1440 px and 390 px |
| Responsive | No overflow at 320, 360, 375, 390, 414, 768, 1024, 1280, 1440 px |
| Mutation testing | 95.1% (pricing 95.7%, CSV 93.5%, money 100%), up from 87.7%; the remaining 24 survivors are judged equivalent |
| Build / lint | Pass / 0 errors |
| `npm audit --omit=dev` | 0 vulnerabilities in both apps |
| Migration | Dry run, then apply with backup on the local `homechef` database; demo logins verified through the API |
