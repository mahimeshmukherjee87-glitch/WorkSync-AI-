import { randomBytes } from 'node:crypto';

// Integration suites must never fall back to a developer's configured Atlas URI or SMTP account.
delete process.env.MONGODB_URI;
for (const name of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM_EMAIL']) {
  delete process.env[name];
}

process.env.NODE_ENV = 'test';
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.JWT_ACCESS_SECRET = randomBytes(32).toString('base64url');
process.env.JWT_REFRESH_SECRET = randomBytes(32).toString('base64url');
process.env.OTP_HASH_SECRET = randomBytes(32).toString('base64url');
