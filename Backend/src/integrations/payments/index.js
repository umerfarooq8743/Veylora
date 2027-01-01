const { config } = require('../../config/env');
const { errors } = require('../../core/http/errors');
const { PAYMENT_METHOD, PAYMENT_STATUS } = require('../../core/constants/enums');

/**
 * Payment provider adapters.
 * - manual: cash on delivery and in-person cash. Settled by staff recording the payment.
 * - stripe: card payments. Present as an adapter boundary only; it reports itself as
 *   unconfigured and refuses to process until STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET
 *   are set AND the intent/webhook implementation below is completed. It never fakes success.
 */

/**
 * @typedef {object} PaymentProvider
 * @property {string} key
 * @property {string[]} methods
 * @property {() => boolean} isConfigured
 * @property {(charge: import('../../types').Charge) => Promise<{ status: string, providerReference: string }>} initiate
 *   Starts collecting a charge; throws when the provider cannot take it.
 */

/** @type {Record<string, PaymentProvider>} */
const providers = {
  manual: {
    key: 'manual',
    methods: [PAYMENT_METHOD.COD, PAYMENT_METHOD.CASH],
    isConfigured: () => true,
    async initiate() {
      return { status: PAYMENT_STATUS.PENDING, providerReference: '' };
    }
  },
  stripe: {
    key: 'stripe',
    methods: [PAYMENT_METHOD.CARD],
    isConfigured: () => Boolean(config.stripe.secretKey && config.stripe.webhookSecret && process.env.STRIPE_ADAPTER_ENABLED === 'true'),
    async initiate() {
      throw errors.unavailable('Card payments are not configured for this platform.', 'PAYMENT_PROVIDER_NOT_CONFIGURED');
    }
  }
};

function providerForMethod(method) {
  return Object.values(providers).find((provider) => provider.methods.includes(method)) || null;
}

/** Methods a business enabled in settings that also have a configured provider. */
function availableMethods(enabledMethods) {
  return enabledMethods.filter((method) => providerForMethod(method)?.isConfigured());
}

function providerStatus() {
  return Object.values(providers).map((provider) => ({ key: provider.key, methods: provider.methods, configured: provider.isConfigured() }));
}

module.exports = { providerForMethod, availableMethods, providerStatus };
