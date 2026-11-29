const { config } = require('../../config/env');
const { logger } = require('../../core/logger');

/**
 * Email adapter. Only the `log` (development) and `disabled` providers exist.
 * No real delivery happens until a provider adapter (SMTP, SES, Resend...) is added here
 * and selected with EMAIL_PROVIDER. Callers receive { delivered } so the UI never claims
 * an email was sent when it was not.
 */
const providers = {
  log: {
    async send(message) {
      if (config.isProduction) {
        logger.warn('EMAIL_PROVIDER=log in production: email not delivered', { to: message.to, subject: message.subject });
        return { delivered: false };
      }
      // Development only: print the message so local flows (reset links, invites) can be completed.
      logger.info(`[email:dev] To: ${message.to} | ${message.subject}\n${message.text}`);
      return { delivered: false, logged: true };
    }
  },
  disabled: {
    async send() {
      return { delivered: false };
    }
  }
};

async function sendEmail(message) {
  const provider = providers[config.email.provider] || providers.disabled;
  try {
    return await provider.send({ from: config.email.from, ...message });
  } catch (error) {
    logger.error('Email send failed', { error, subject: message.subject });
    return { delivered: false, error: true };
  }
}

function isDeliveryConfigured() {
  return !['log', 'disabled'].includes(config.email.provider);
}

module.exports = { sendEmail, isDeliveryConfigured };
