import { describe, expect, it } from 'vitest';
import { getServerConfig } from '../config/env.js';

describe('server environment validation', () => {
  it('uses safe development defaults without a database URI', () => {
    expect(getServerConfig({})).toEqual({
      NODE_ENV: 'development',
      PORT: 5000,
      CLIENT_URL: 'http://localhost:5173',
      MONGODB_URI: undefined,
      JWT_ACCESS_SECRET: undefined,
      JWT_REFRESH_SECRET: undefined,
      JWT_ACCESS_EXPIRES_IN: '15m',
      JWT_REFRESH_EXPIRES_IN: '7d',
      OTP_HASH_SECRET: undefined,
      OTP_EXPIRY_MINUTES: 5,
      OTP_RESEND_COOLDOWN_SECONDS: 60,
      OTP_MAX_ATTEMPTS: 5,
      OTP_MAX_RESENDS: 3,
      INVITATION_EXPIRY_HOURS: 24,
      INVITATION_RESEND_COOLDOWN_SECONDS: 300,
      SMTP_HOST: undefined,
      SMTP_PORT: 587,
      SMTP_SECURE: false,
      SMTP_USER: undefined,
      SMTP_PASS: undefined,
      SMTP_FROM_NAME: 'WorkSync AI',
      SMTP_FROM_EMAIL: undefined,
    });
  });

  it('rejects malformed database URIs without echoing their value', () => {
    let message = '';
    try {
      getServerConfig({ MONGODB_URI: 'not-a-uri-private-marker' });
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }

    expect(message).toContain(
      'MONGODB_URI: Expected a valid mongodb:// or mongodb+srv:// connection URI',
    );
    expect(message).not.toContain('private-marker');
  });

  it('requires a database URI for production startup', () => {
    expect(() => getServerConfig({ NODE_ENV: 'production' })).toThrow(
      'MONGODB_URI: Required in production',
    );
    expect(() => getServerConfig({ NODE_ENV: 'production' })).toThrow(
      'JWT_ACCESS_SECRET: Required in production',
    );
  });

  it('accepts a valid database URI and configured frontend origin', () => {
    const config = getServerConfig({
      NODE_ENV: 'test',
      CLIENT_URL: 'http://localhost:5173',
      MONGODB_URI: 'mongodb://localhost:27017/worksync',
    });
    expect(config.MONGODB_URI).toBe('mongodb://localhost:27017/worksync');
  });

  it('requires all SMTP settings when delivery is partially configured', () => {
    expect(() => getServerConfig({ SMTP_HOST: 'smtp.gmail.com' })).toThrow(
      'SMTP_USER: Required when SMTP is configured',
    );
  });

  it('parses SMTP Secure values as strict booleans', () => {
    expect(getServerConfig({ SMTP_SECURE: 'false' }).SMTP_SECURE).toBe(false);
    expect(getServerConfig({ SMTP_SECURE: 'true' }).SMTP_SECURE).toBe(true);
    expect(() => getServerConfig({ SMTP_SECURE: 'maybe' })).toThrow('SMTP_SECURE');
  });

  it('validates configurable invitation expiry and resend cooldown bounds', () => {
    expect(
      getServerConfig({
        INVITATION_EXPIRY_HOURS: '48',
        INVITATION_RESEND_COOLDOWN_SECONDS: '600',
      }),
    ).toMatchObject({
      INVITATION_EXPIRY_HOURS: 48,
      INVITATION_RESEND_COOLDOWN_SECONDS: 600,
    });
    expect(() => getServerConfig({ INVITATION_EXPIRY_HOURS: '0' })).toThrow(
      'INVITATION_EXPIRY_HOURS',
    );
    expect(() => getServerConfig({ INVITATION_RESEND_COOLDOWN_SECONDS: '30' })).toThrow(
      'INVITATION_RESEND_COOLDOWN_SECONDS',
    );
  });
});
