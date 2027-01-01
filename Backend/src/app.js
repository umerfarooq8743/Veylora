const path = require('path');
const express = require('express');
const { default: helmet } = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const { config } = require('./config/env');
const { isDatabaseReady } = require('./config/database');
const { requestId, accessLog, rejectOperatorInjection, limiter } = require('./core/middleware/security');
const { authenticate, requirePlatformAdmin } = require('./core/middleware/authenticate');
const { errorHandler, notFoundHandler } = require('./core/middleware/errorHandler');
const { ok } = require('./core/http/response');

const { buildAuthRouter } = require('./modules/auth/auth.routes');
const { buildBusinessRouter } = require('./modules/businesses/business.routes');
const { buildMeRouter } = require('./modules/me/me.routes');
const storefront = require('./modules/storefront/storefront.routes');
const platform = require('./modules/platform/platform.routes');
const branches = require('./modules/branches/branch.routes');
const categories = require('./modules/catalog/category.routes');
const products = require('./modules/catalog/product.routes');
const inventory = require('./modules/inventory/inventory.routes');
const orders = require('./modules/orders/order.routes');
const payments = require('./modules/payments/payment.routes');
const customers = require('./modules/customers/customer.routes');
const reviews = require('./modules/reviews/review.routes');
const { coupons, promotions } = require('./modules/promotions/promotion.routes');
const { team, invitations } = require('./modules/team/team.routes');
const { dashboard, reports } = require('./modules/analytics/analytics.routes');
const { businessAudit } = require('./modules/audit/audit.routes');
const { businessUploads } = require('./modules/files/upload.routes');
const { businessSearch } = require('./modules/search/search.routes');
const notifications = require('./modules/notifications/notification.service');
const bus = require('./core/events/bus');

let handlersRegistered = false;

/**
 * Builds the Express application without listening, so tests can drive it with supertest.
 * @param {{ rateLimit?: boolean }} options
 */
function createApp({ rateLimit = !config.isTest } = {}) {
  if (!handlersRegistered) {
    notifications.registerHandlers();
    handlersRegistered = true;
  }

  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', /^\d+$/.test(config.trustProxy) ? Number(config.trustProxy) : config.trustProxy);

  app.use(requestId);
  if (!config.isTest) app.use(accessLog);
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: { defaultSrc: ["'none'"], imgSrc: ["'self'", 'data:'], frameAncestors: ["'none'"] }
      },
      crossOriginResourcePolicy: { policy: 'cross-origin' }
    })
  );
  app.use(
    cors({
      origin(origin, callback) {
        // Requests without an Origin header (curl, server-to-server) are allowed; browsers
        // from origins outside the allowlist receive no CORS headers and are blocked.
        callback(null, !origin || config.corsOrigins.includes(origin));
      },
      credentials: true,
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Veylora-Client', 'X-Request-Id'],
      exposedHeaders: ['X-Request-Id', 'Content-Disposition'],
      maxAge: 600
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(cookieParser());
  app.use(rejectOperatorInjection);

  // Uploaded files: static, no directory listing, sniffing disabled, served as images only.
  app.use(
    '/uploads',
    express.static(path.resolve(config.uploads.dir), {
      index: false,
      dotfiles: 'deny',
      fallthrough: false,
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; sandbox");
        res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
      }
    })
  );

  const api = express.Router();
  api.use(limiter({ windowMinutes: 15, limit: 1500, enabled: rateLimit }));

  api.get('/health', (_req, res) => ok(res, { status: 'ok', uptime: Math.round(process.uptime()) }));
  api.get('/ready', (_req, res) => {
    const ready = isDatabaseReady();
    res.status(ready ? 200 : 503).json({ success: ready, data: { database: ready ? 'connected' : 'unavailable' } });
  });

  api.use('/auth', buildAuthRouter({ rateLimit }));
  api.use('/storefront', storefront);
  api.use('/invitations', invitations);

  api.use('/me', authenticate, buildMeRouter({ rateLimit }));
  api.use('/platform', authenticate, requirePlatformAdmin, platform);

  api.use(
    '/businesses',
    authenticate,
    buildBusinessRouter({
      '/branches': branches,
      '/categories': categories,
      '/products': products,
      '/inventory': inventory,
      '/orders': orders,
      '/payments': payments,
      '/customers': customers,
      '/reviews': reviews,
      '/coupons': coupons,
      '/promotions': promotions,
      '/team': team,
      '/analytics': dashboard,
      '/reports': reports,
      '/audit-logs': businessAudit,
      '/uploads': businessUploads,
      '/search': businessSearch
    })
  );

  app.use('/api', api);
  app.get('/', (_req, res) => res.json({ name: 'Veylora API', docs: '/api/health' }));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp, bus };
