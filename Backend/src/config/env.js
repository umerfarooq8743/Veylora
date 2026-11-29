const path = require('path');
const { z } = require('zod');

require('dotenv').config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

const DEV_JWT_SECRET = 'veylora-local-development-only-secret-change-me';

const boolString = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((value) => (value === undefined ? undefined : value === 'true' || value === '1'));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  MONGO_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/veylora'),
  JWT_SECRET: z.string().optional(),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_ISSUER: z.string().default('veylora-api'),
  JWT_AUDIENCE: z.string().default('veylora-web'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().positive().max(365).default(30),
  CORS_ORIGINS: z.string().default('http://127.0.0.1:5173,http://localhost:5173'),
  COOKIE_SECURE: boolString,
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  APP_URL: z.string().url().default('http://localhost:5173'),
  EMAIL_PROVIDER: z.enum(['log', 'disabled']).default('log'),
  EMAIL_FROM: z.string().default('Veylora <no-reply@veylora.local>'),
  REQUIRE_EMAIL_VERIFICATION: boolString,
  ALLOW_SELF_SERVE_BUSINESSES: boolString,
  AUTO_APPROVE_BUSINESSES: boolString,
  UPLOAD_DIR: z.string().default('uploads'),
  MAX_UPLOAD_MB: z.coerce.number().positive().max(25).default(5),
  PUBLIC_API_URL: z.string().default(''),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  TRUST_PROXY: z.string().optional(),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).optional(),
  BCRYPT_ROUNDS: z.coerce.number().int().min(10).max(15).default(12),
  MAX_FAILED_LOGINS: z.coerce.number().int().positive().default(5),
  LOCKOUT_MINUTES: z.coerce.number().int().positive().default(15)
});

function buildConfig(source = process.env) {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const env = parsed.data;
  const isProduction = env.NODE_ENV === 'production';

  if (isProduction && (!env.JWT_SECRET || env.JWT_SECRET.length < 32)) {
    throw new Error('JWT_SECRET must be set to at least 32 characters in production');
  }
  if (isProduction && env.JWT_SECRET === DEV_JWT_SECRET) {
    throw new Error('JWT_SECRET must not use the development default in production');
  }
  if (env.COOKIE_SAMESITE === 'none' && env.COOKIE_SECURE === false) {
    throw new Error('COOKIE_SAMESITE=none requires COOKIE_SECURE=true');
  }

  return Object.freeze({
    nodeEnv: env.NODE_ENV,
    isProduction,
    isTest: env.NODE_ENV === 'test',
    port: env.PORT,
    mongoUri: env.MONGO_URI,
    jwt: Object.freeze({
      secret: env.JWT_SECRET || DEV_JWT_SECRET,
      accessTtl: env.JWT_ACCESS_TTL,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE
    }),
    refreshTokenTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    corsOrigins: env.CORS_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean),
    cookie: Object.freeze({
      secure: env.COOKIE_SECURE ?? isProduction,
      sameSite: env.COOKIE_SAMESITE
    }),
    appUrl: env.APP_URL.replace(/\/$/, ''),
    email: Object.freeze({ provider: env.EMAIL_PROVIDER, from: env.EMAIL_FROM }),
    requireEmailVerification: env.REQUIRE_EMAIL_VERIFICATION ?? false,
    allowSelfServeBusinesses: env.ALLOW_SELF_SERVE_BUSINESSES ?? true,
    autoApproveBusinesses: env.AUTO_APPROVE_BUSINESSES ?? !isProduction,
    uploads: Object.freeze({
      dir: path.resolve(__dirname, '../..', env.UPLOAD_DIR),
      maxBytes: Math.round(env.MAX_UPLOAD_MB * 1024 * 1024),
      publicBaseUrl: env.PUBLIC_API_URL.replace(/\/$/, '')
    }),
    stripe: Object.freeze({ secretKey: env.STRIPE_SECRET_KEY, webhookSecret: env.STRIPE_WEBHOOK_SECRET }),
    trustProxy: env.TRUST_PROXY,
    logLevel: env.LOG_LEVEL || (env.NODE_ENV === 'test' ? 'silent' : 'info'),
    security: Object.freeze({
      bcryptRounds: env.NODE_ENV === 'test' ? 10 : env.BCRYPT_ROUNDS,
      maxFailedLogins: env.MAX_FAILED_LOGINS,
      lockoutMinutes: env.LOCKOUT_MINUTES
    })
  });
}

const config = buildConfig();

module.exports = { config, buildConfig, DEV_JWT_SECRET };
