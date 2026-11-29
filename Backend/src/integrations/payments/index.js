const { config } = require('../../config/env');
const { errors } = require('../../core/http/errors');

/**
 * Payment provider adapters.
 * - manual: cash on delivery and in-person cash. Settled by staff recording the payment.
 * - stripe: card payments. Present as an adapter boundary only; it reports itself as
 *   unconfigured and refuses to process until STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET
 *   are set AND the intent/webhook implementation below is completed. It never fakes success.
 */
const providers = {
  manual: {
    key: 'manual',
    methods: ['cod', 'cash'],
    isConfigured: () => true,
    async initiate() {
      return { status: 'pending', providerReference: '' };
    }
  },
  stripe: {
    key: 'stripe',
    methods: ['card'],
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
