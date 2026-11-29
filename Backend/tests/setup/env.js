const path = require('path');
const os = require('os');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-hs256-signing';
process.env.EMAIL_PROVIDER = 'disabled';
process.env.UPLOAD_DIR = path.relative(path.resolve(__dirname, '../..'), path.join(os.tmpdir(), 'veylora-test-uploads'));
process.env.AUTO_APPROVE_BUSINESSES = 'true';
process.env.ALLOW_SELF_SERVE_BUSINESSES = 'true';
