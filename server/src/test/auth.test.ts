import cookieParser from 'cookie-parser';
import { createHash, createHmac } from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { getServerConfig } from '../config/env.js';
import { createAuthRouter, registerSchema } from '../routes/authRoutes.js';
import { createAuthService, digestChallenge, normalizeEmail } from '../services/authService.js';
import { errorHandler } from '../middlewares/errorHandler.js';

const modelMocks = vi.hoisted(() => ({
  User: {
    findOne: vi.fn(),
    findById: vi.fn(),
    findOneAndUpdate: vi.fn(),
    findByIdAndUpdate: vi.fn(),
    create: vi.fn(),
    updateOne: vi.fn(),
  },
  VerificationChallenge: {
    findOne: vi.fn(),
    findOneAndUpdate: vi.fn(),
    updateMany: vi.fn(),
    updateOne: vi.fn(),
    create: vi.fn(),
    deleteOne: vi.fn(),
  },
  AuthSession: { create: vi.fn(), findOneAndUpdate: vi.fn(), findOne: vi.fn(), updateOne: vi.fn() },
}));

vi.mock('../models/User.js', () => ({ User: modelMocks.User }));
vi.mock('../models/VerificationChallenge.js', () => ({
  VerificationChallenge: modelMocks.VerificationChallenge,
}));
vi.mock('../models/AuthSession.js', () => ({ AuthSession: modelMocks.AuthSession }));
vi.mock('bcryptjs', () => ({
  default: {
    hash: vi.fn().mockResolvedValue('bcrypt-hash-value'),
    compare: vi.fn().mockResolvedValue(true),
    hashSync: vi.fn().mockReturnValue('dummy-hash'),
  },
}));

function queryResult<T>(value: T) {
  const query = {
    select: vi.fn(() => query),
    sort: vi.fn(() => query),
    then: (resolve: (value: T) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(value).then(resolve, reject),
  };
  return query;
}

const userId = new Types.ObjectId();
const baseUser = {
  _id: userId,
  name: 'Taylor Morgan',
  email: 'taylor@example.com',
  passwordHash: 'stored-hash',
  avatar: null,
  isEmailVerified: false,
  emailVerifiedAt: null,
  lastLoginAt: null,
  authVersion: 0,
  otpActiveChallengeIdHash: digestChallenge('test-challenge'),
  otpWindowStartedAt: null,
  otpSendCount: 0,
  otpLastSentAt: null,
  otpFailedAttempts: 0,
};
const config = getServerConfig({
  NODE_ENV: 'test',
  JWT_ACCESS_SECRET: 'a'.repeat(48),
  JWT_REFRESH_SECRET: 'r'.repeat(48),
  OTP_HASH_SECRET: 'o'.repeat(48),
  OTP_EXPIRY_MINUTES: '5',
  OTP_RESEND_COOLDOWN_SECONDS: '60',
  OTP_MAX_ATTEMPTS: '5',
  OTP_MAX_RESENDS: '3',
});
const fixedNow = new Date('2026-12-09T10:00:00.000Z');

function challengeIdentifierForTest(nonce: string): string {
  return createHmac('sha256', config.OTP_HASH_SECRET!)
    .update(`challenge:${String(userId)}:${nonce}`)
    .digest('base64url');
}

function makeMailer(configured = true) {
  return {
    configured,
    verifyConnection: vi.fn().mockResolvedValue(undefined),
    sendVerificationEmail: vi.fn().mockResolvedValue('accepted'),
  };
}

function makeChallenge(overrides: Record<string, unknown> = {}) {
  return {
    _id: new Types.ObjectId(),
    userId,
    challengeIdHash: digestChallenge('test-challenge'),
    challengeNonce: 'test-challenge-nonce',
    otpHash: 'a'.repeat(64),
    emailSnapshot: 'taylor@example.com',
    expiresAt: new Date(fixedNow.getTime() + 5 * 60_000),
    challengeExpiresAt: new Date(fixedNow.getTime() + 15 * 60_000),
    deliveryStatus: 'accepted',
    failedAttempts: 0,
    resendCount: 0,
    lastSentAt: new Date(fixedNow.getTime() - 61_000),
    consumedAt: null,
    ...overrides,
  };
}

function makeService(mailer = makeMailer()) {
  return createAuthService({ config, mailer, now: () => new Date(fixedNow) });
}

function makeTransactionStub() {
  const session = {
    withTransaction: vi.fn(async (operation: () => Promise<void>) => operation()),
    endSession: vi.fn().mockResolvedValue(undefined),
  };
  vi.spyOn(mongoose, 'startSession').mockResolvedValue(session as never);
  return session;
}

beforeEach(() => {
  for (const model of Object.values(modelMocks)) {
    for (const method of Object.values(model)) method.mockReset();
  }
  vi.mocked(bcrypt.hash)
    .mockReset()
    .mockReturnValue('bcrypt-hash-value' as never);
  vi.mocked(bcrypt.compare)
    .mockReset()
    .mockReturnValue(true as never);
  modelMocks.User.updateOne.mockResolvedValue({ modifiedCount: 1 });
  modelMocks.User.findOneAndUpdate.mockReturnValue(queryResult(null));
  modelMocks.AuthSession.create.mockResolvedValue([]);
  modelMocks.VerificationChallenge.updateMany.mockResolvedValue({ modifiedCount: 1 });
  modelMocks.VerificationChallenge.updateOne.mockResolvedValue({ modifiedCount: 1 });
  modelMocks.VerificationChallenge.deleteOne.mockResolvedValue({ deletedCount: 1 });
});

afterEach(() => vi.restoreAllMocks());

describe('authentication input and account creation', () => {
  it('normalizes email consistently and validates strong registration passwords', () => {
    expect(normalizeEmail('  Taylor@Example.COM  ')).toBe('taylor@example.com');
    expect(
      registerSchema.safeParse({
        name: 'Taylor Morgan',
        email: 'TAYLOR@example.com',
        password: 'short',
      }).success,
    ).toBe(false);
    expect(
      registerSchema.safeParse({
        name: 'Taylor Morgan',
        email: 'TAYLOR@example.com',
        password: 'BetterPassword2026',
      }).data?.email,
    ).toBe('taylor@example.com');
  });

  it('rejects password inputs over bcrypt’s UTF-8 byte limit without truncating', () => {
    const asciiAtLimit = `${'A'}${'a'.repeat(70)}1`;
    const asciiTooLong = `${'A'}${'a'.repeat(71)}1`;
    const unicodeAtLimit = `Aa1${'é'.repeat(34)}x`;
    const unicodeTooLong = `Aa1${'é'.repeat(35)}`;
    const input = (password: string) => ({
      name: 'Taylor Morgan',
      email: 'taylor@example.com',
      password,
    });

    expect(Buffer.byteLength(asciiAtLimit, 'utf8')).toBe(72);
    expect(registerSchema.safeParse(input(asciiAtLimit)).success).toBe(true);
    expect(registerSchema.safeParse(input(asciiTooLong)).success).toBe(false);
    expect(Buffer.byteLength(unicodeAtLimit, 'utf8')).toBe(72);
    expect(registerSchema.safeParse(input(unicodeAtLimit)).success).toBe(true);
    expect(Buffer.byteLength(unicodeTooLong, 'utf8')).toBe(73);
    expect(registerSchema.safeParse(input(unicodeTooLong)).success).toBe(false);
  });

  it('rejects over-limit passwords in the service even when request validation is bypassed', async () => {
    await expect(
      makeService().register({
        name: 'Taylor Morgan',
        email: 'taylor@example.com',
        password: `Aa1${'é'.repeat(35)}`,
      }),
    ).rejects.toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR' });
    expect(bcrypt.hash).not.toHaveBeenCalled();
  });

  it('hashes a password and returns only a sanitized user on registration', async () => {
    const mailer = makeMailer();
    modelMocks.User.findOne.mockReturnValue(queryResult(null));
    modelMocks.User.create.mockResolvedValue({ ...baseUser, email: 'taylor@example.com' });
    const service = makeService(mailer);

    const result = await service.register({
      name: 'Taylor Morgan',
      email: ' Taylor@Example.COM ',
      password: 'BetterPassword2026',
    });

    expect(bcrypt.hash).toHaveBeenCalledWith('BetterPassword2026', 12);
    expect(modelMocks.User.create).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'taylor@example.com',
        passwordHash: 'bcrypt-hash-value',
        isEmailVerified: false,
        emailVerifiedAt: null,
      }),
    );
    expect(result).not.toHaveProperty('passwordHash');
    expect(mailer.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('starts OTP verification during registration using the exact normalized account recipient', async () => {
    const mailer = makeMailer();
    modelMocks.User.findOne.mockReturnValue(queryResult(null));
    modelMocks.User.create.mockResolvedValue({ ...baseUser, email: 'taylor@example.com' });
    modelMocks.User.findById.mockReturnValue(queryResult(baseUser));
    modelMocks.VerificationChallenge.create.mockImplementation(async (data) => ({
      ...data,
      _id: new Types.ObjectId(),
    }));

    const result = await makeService(mailer).registerAndStartVerification({
      name: 'Taylor Morgan',
      email: ' Taylor@Example.COM ',
      password: 'BetterPassword2026',
    });

    expect(result).toMatchObject({
      requiresEmailVerification: true,
      deliveryStatus: 'accepted',
      user: { email: 'taylor@example.com', isEmailVerified: false },
    });
    expect(mailer.sendVerificationEmail.mock.calls[0]?.[0]).toBe('taylor@example.com');
    expect(mailer.sendVerificationEmail).toHaveBeenCalledOnce();
    expect(modelMocks.AuthSession.create).not.toHaveBeenCalled();
    expect(result.challengeIdentifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(JSON.stringify(result)).not.toContain(mailer.sendVerificationEmail.mock.calls[0]?.[2]);
  });

  it('preserves a new account and retryable challenge when registration email fails', async () => {
    const mailer = makeMailer();
    mailer.sendVerificationEmail.mockRejectedValueOnce(new Error('private SMTP response'));
    modelMocks.User.findOne.mockReturnValue(queryResult(null));
    modelMocks.User.create.mockResolvedValue({ ...baseUser, email: 'taylor@example.com' });
    modelMocks.User.findById.mockReturnValue(queryResult(baseUser));
    modelMocks.VerificationChallenge.create.mockImplementation(async (data) => ({
      ...data,
      _id: new Types.ObjectId(),
    }));

    const result = await makeService(mailer).registerAndStartVerification({
      name: 'Taylor Morgan',
      email: 'taylor@example.com',
      password: 'BetterPassword2026',
    });

    expect(result).toMatchObject({ requiresEmailVerification: true, deliveryStatus: 'failed' });
    expect(modelMocks.User.create).toHaveBeenCalledOnce();
    expect(modelMocks.VerificationChallenge.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ challengeIdHash: expect.any(String) }),
      { $set: { deliveryStatus: 'failed' } },
    );
    expect(modelMocks.AuthSession.create).not.toHaveBeenCalled();
    expect(modelMocks.VerificationChallenge.deleteOne).not.toHaveBeenCalled();
  });

  it('prevents duplicate registrations and handles a duplicate-key race safely', async () => {
    modelMocks.User.findOne.mockReturnValue(queryResult({ _id: userId }));
    await expect(
      makeService().register({
        name: 'Taylor Morgan',
        email: 'taylor@example.com',
        password: 'BetterPassword2026',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'EMAIL_ALREADY_REGISTERED' });

    modelMocks.User.findOne.mockReturnValue(queryResult(null));
    modelMocks.User.create.mockRejectedValue(
      Object.assign(new Error('duplicate key'), { code: 11000 }),
    );
    await expect(
      makeService().register({
        name: 'Taylor Morgan',
        email: 'taylor@example.com',
        password: 'BetterPassword2026',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'EMAIL_ALREADY_REGISTERED' });
  });
});

describe('login and email verification challenges', () => {
  it('rejects invalid credentials with the same generic response', async () => {
    modelMocks.User.findOne.mockReturnValue(queryResult(null));
    await expect(
      makeService().login({ email: 'unknown@example.com', password: 'anything' }),
    ).rejects.toMatchObject({
      statusCode: 401,
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid email or password',
    });
  });

  it('sends one six-digit OTP on first valid unverified login without returning it', async () => {
    const mailer = makeMailer();
    modelMocks.User.findOne.mockReturnValue(queryResult(baseUser));
    modelMocks.User.findById.mockReturnValue(queryResult(baseUser));
    modelMocks.VerificationChallenge.findOne.mockReturnValue(queryResult(null));
    modelMocks.VerificationChallenge.create.mockImplementation(async (data) => ({
      ...data,
      _id: new Types.ObjectId(),
    }));

    const result = await makeService(mailer).login({
      email: 'TAYLOR@example.com',
      password: 'correct-password',
    });

    expect(result).toMatchObject({
      requiresEmailVerification: true,
      maskedEmail: expect.stringContaining('@'),
    });
    if (result.requiresEmailVerification) {
      expect(result.message).toBe(
        'A verification code was accepted by the email provider for delivery.',
      );
    }
    expect(result).not.toHaveProperty('otp');
    expect(result).not.toHaveProperty('challengeIdentifier', undefined);
    expect(mailer.sendVerificationEmail).toHaveBeenCalledOnce();
    const otpSent = mailer.sendVerificationEmail.mock.calls[0]?.[2];
    expect(otpSent).toMatch(/^\d{6}$/);
    expect(modelMocks.VerificationChallenge.create).toHaveBeenCalledWith(
      expect.objectContaining({
        otpHash: expect.not.stringMatching(/^\d{6}$/),
        failedAttempts: 0,
      }),
    );
  });

  it('reuses the cookie-bound challenge without copying it or sending another OTP', async () => {
    const mailer = makeMailer();
    const active = makeChallenge({ challengeIdHash: digestChallenge('existing-challenge') });
    modelMocks.User.findOne.mockReturnValue(
      queryResult({ ...baseUser, otpActiveChallengeIdHash: active.challengeIdHash }),
    );
    modelMocks.VerificationChallenge.findOne.mockReturnValue(queryResult(active));

    const result = await makeService(mailer).login(
      {
        email: 'taylor@example.com',
        password: 'correct-password',
      },
      'existing-challenge',
    );

    expect(result.requiresEmailVerification).toBe(true);
    expect(mailer.sendVerificationEmail).not.toHaveBeenCalled();
    expect(modelMocks.VerificationChallenge.create).not.toHaveBeenCalled();
  });

  it('allows only one OTP reservation during concurrent first logins', async () => {
    const mailer = makeMailer();
    modelMocks.User.findOne.mockReturnValue(queryResult(baseUser));
    modelMocks.User.findById.mockReturnValue(queryResult(baseUser));
    modelMocks.VerificationChallenge.findOne.mockReturnValue(queryResult(null));
    modelMocks.VerificationChallenge.create.mockImplementation(async (data) => ({
      ...data,
      _id: new Types.ObjectId(),
    }));
    modelMocks.User.updateOne
      .mockResolvedValueOnce({ modifiedCount: 1 })
      .mockResolvedValueOnce({ modifiedCount: 0 });

    const service = makeService(mailer);
    const results = await Promise.allSettled([
      service.login({ email: 'taylor@example.com', password: 'correct-password' }),
      service.login({ email: 'taylor@example.com', password: 'correct-password' }),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(modelMocks.VerificationChallenge.create).toHaveBeenCalledOnce();
    expect(mailer.sendVerificationEmail).toHaveBeenCalledOnce();
  });

  it('restores the same active challenge in another browser without copying or resending it', async () => {
    const mailer = makeMailer();
    const nonce = 'cross-browser-challenge-nonce';
    const identifier = challengeIdentifierForTest(nonce);
    const oldChallenge = makeChallenge({
      challengeIdHash: digestChallenge(identifier),
      challengeNonce: nonce,
      lastSentAt: new Date(fixedNow.getTime() - 61_000),
    });
    modelMocks.User.findOne.mockReturnValue(
      queryResult({ ...baseUser, otpActiveChallengeIdHash: oldChallenge.challengeIdHash }),
    );
    modelMocks.User.findById.mockReturnValue(
      queryResult({ ...baseUser, otpActiveChallengeIdHash: oldChallenge.challengeIdHash }),
    );
    modelMocks.VerificationChallenge.findOne.mockReturnValue(queryResult(oldChallenge));
    modelMocks.VerificationChallenge.create.mockImplementation(async (data) => ({
      ...data,
      _id: new Types.ObjectId(),
    }));

    const result = await makeService(mailer).login({
      email: 'taylor@example.com',
      password: 'correct-password',
    });

    expect(result).toMatchObject({
      requiresEmailVerification: true,
      challengeIdentifier: identifier,
    });
    expect(modelMocks.VerificationChallenge.create).not.toHaveBeenCalled();
    expect(mailer.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('allows only one concurrent resend and rotates the OTP hash on that challenge', async () => {
    const mailer = makeMailer();
    const challenge = makeChallenge({ lastSentAt: new Date(fixedNow.getTime() - 61_000) });
    modelMocks.VerificationChallenge.findOne.mockReturnValue(queryResult(challenge));
    modelMocks.User.findById.mockReturnValue(queryResult(baseUser));
    modelMocks.User.updateOne
      .mockResolvedValueOnce({ modifiedCount: 1 })
      .mockResolvedValueOnce({ modifiedCount: 0 });
    modelMocks.VerificationChallenge.findOneAndUpdate.mockResolvedValue(challenge);

    const service = makeService(mailer);
    const results = await Promise.allSettled([
      service.resendOtp('test-challenge'),
      service.resendOtp('test-challenge'),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(modelMocks.VerificationChallenge.findOneAndUpdate).toHaveBeenCalledOnce();
    expect(mailer.sendVerificationEmail).toHaveBeenCalledOnce();
  });

  it('keeps an unverified challenge recoverable when first-login email delivery fails', async () => {
    const mailer = makeMailer();
    mailer.sendVerificationEmail.mockRejectedValueOnce(new Error('SMTP private diagnostic'));
    modelMocks.User.findOne.mockReturnValue(queryResult(baseUser));
    modelMocks.User.findById.mockReturnValue(queryResult(baseUser));
    modelMocks.VerificationChallenge.findOne.mockReturnValue(queryResult(null));
    modelMocks.VerificationChallenge.create.mockImplementation(async (data) => ({
      ...data,
      _id: new Types.ObjectId(),
    }));
    const result = await makeService(mailer).login({
      email: 'taylor@example.com',
      password: 'correct-password',
    });
    expect(result).toMatchObject({ requiresEmailVerification: true, deliveryStatus: 'failed' });
    expect(modelMocks.VerificationChallenge.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ challengeIdHash: expect.any(String) }),
      { $set: { deliveryStatus: 'failed' } },
    );
    expect(modelMocks.VerificationChallenge.deleteOne).not.toHaveBeenCalled();
    expect(mailer.sendVerificationEmail).toHaveBeenCalledOnce();
  });

  it('does not send OTP during returning verified-user login and creates a session', async () => {
    const verifiedUser = { ...baseUser, isEmailVerified: true, emailVerifiedAt: fixedNow };
    const mailer = makeMailer();
    modelMocks.User.findOne.mockReturnValue(queryResult(verifiedUser));
    modelMocks.AuthSession.create.mockResolvedValue([]);
    makeTransactionStub();

    const result = await makeService(mailer).login({
      email: 'taylor@example.com',
      password: 'correct-password',
    });

    expect(result).toMatchObject({
      requiresEmailVerification: false,
      user: { isEmailVerified: true },
    });
    expect(mailer.sendVerificationEmail).not.toHaveBeenCalled();
    expect(modelMocks.VerificationChallenge.create).not.toHaveBeenCalled();
    expect(modelMocks.AuthSession.create).toHaveBeenCalledOnce();
  });

  it('rejects verification from a missing or expired challenge', async () => {
    modelMocks.VerificationChallenge.findOne.mockReturnValue(queryResult(null));
    await expect(makeService().verifyEmail('unknown-challenge', '123456')).rejects.toMatchObject({
      code: 'CHALLENGE_INVALID',
    });

    modelMocks.VerificationChallenge.findOne.mockReturnValue(
      queryResult(
        makeChallenge({
          expiresAt: new Date(fixedNow.getTime() - 1),
        }),
      ),
    );
    await expect(makeService().verifyEmail('test-challenge', '123456')).rejects.toMatchObject({
      statusCode: 410,
      code: 'OTP_EXPIRED',
    });
  });

  it('requires credential revalidation after the overall verification challenge expires', async () => {
    const mailer = makeMailer();
    const expiredChallenge = makeChallenge({
      challengeExpiresAt: new Date(fixedNow.getTime() - 1),
    });
    modelMocks.VerificationChallenge.findOne.mockReturnValue(queryResult(expiredChallenge));
    const service = makeService(mailer);

    await expect(service.getChallenge('test-challenge')).rejects.toMatchObject({
      code: 'CHALLENGE_EXPIRED',
    });
    await expect(service.resendOtp('test-challenge')).rejects.toMatchObject({
      code: 'CHALLENGE_EXPIRED',
    });
    expect(mailer.sendVerificationEmail).not.toHaveBeenCalled();
  });

  it('counts wrong OTP attempts atomically and stops at five attempts', async () => {
    const challenge = makeChallenge();
    modelMocks.VerificationChallenge.findOne.mockReturnValue(queryResult(challenge));
    modelMocks.User.findById.mockReturnValue(queryResult({ ...baseUser, otpFailedAttempts: 0 }));
    modelMocks.VerificationChallenge.findOneAndUpdate.mockResolvedValue({
      ...challenge,
      failedAttempts: 1,
    });
    await expect(makeService().verifyEmail('test-challenge', '000000')).rejects.toMatchObject({
      statusCode: 400,
      code: 'OTP_INVALID',
    });
    expect(modelMocks.VerificationChallenge.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ failedAttempts: { $lt: 5 }, consumedAt: null }),
      { $inc: { failedAttempts: 1 } },
      { new: true },
    );
    expect(modelMocks.User.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: userId, otpFailedAttempts: { $lt: 5 } }),
      { $inc: { otpFailedAttempts: 1 } },
    );

    modelMocks.VerificationChallenge.findOne.mockReturnValue(
      queryResult({ ...challenge, failedAttempts: 5 }),
    );
    await expect(makeService().verifyEmail('test-challenge', '000000')).rejects.toMatchObject({
      statusCode: 429,
      code: 'OTP_ATTEMPTS_EXCEEDED',
    });
  });

  it('keeps concurrent wrong-code requests within the account-wide attempt cap', async () => {
    const challenge = makeChallenge({ failedAttempts: 4 });
    modelMocks.VerificationChallenge.findOne.mockReturnValue(queryResult(challenge));
    modelMocks.User.findById.mockReturnValue(queryResult({ ...baseUser, otpFailedAttempts: 4 }));
    modelMocks.User.updateOne
      .mockResolvedValueOnce({ modifiedCount: 1 })
      .mockResolvedValueOnce({ modifiedCount: 0 });
    modelMocks.VerificationChallenge.findOneAndUpdate.mockResolvedValue({
      ...challenge,
      failedAttempts: 5,
    });

    const results = await Promise.allSettled([
      makeService().verifyEmail('test-challenge', '000000'),
      makeService().verifyEmail('test-challenge', '000000'),
    ]);

    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(2);
    expect(
      results
        .filter((result) => result.status === 'rejected')
        .map((result) => (result.status === 'rejected' ? result.reason.code : undefined)),
    ).toEqual(expect.arrayContaining(['OTP_INVALID', 'OTP_ATTEMPTS_EXCEEDED']));
    expect(modelMocks.User.updateOne).toHaveBeenCalledTimes(2);
    expect(modelMocks.VerificationChallenge.findOneAndUpdate).toHaveBeenCalledOnce();
  });

  it('rejects reuse after a challenge has been consumed', async () => {
    modelMocks.VerificationChallenge.findOne.mockReturnValue(queryResult(null));
    await expect(makeService().verifyEmail('test-challenge', '012345')).rejects.toMatchObject({
      code: 'CHALLENGE_INVALID',
    });
    expect(modelMocks.VerificationChallenge.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        challengeIdHash: digestChallenge('test-challenge'),
        consumedAt: null,
      }),
    );
  });

  it('rejects stale challenge copies that are no longer canonical for the account', async () => {
    const stale = makeChallenge();
    modelMocks.VerificationChallenge.findOne.mockReturnValue(queryResult(stale));
    modelMocks.User.findById.mockReturnValue(
      queryResult({ ...baseUser, otpActiveChallengeIdHash: digestChallenge('new-challenge') }),
    );

    await expect(makeService().verifyEmail('test-challenge', '012345')).rejects.toMatchObject({
      code: 'CHALLENGE_INVALID',
    });
    expect(modelMocks.User.updateOne).not.toHaveBeenCalled();
    expect(modelMocks.User.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('rejects a challenge issued for a previous email address', async () => {
    const oldAddressChallenge = makeChallenge({ emailSnapshot: 'old@example.com' });
    modelMocks.VerificationChallenge.findOne.mockReturnValue(queryResult(oldAddressChallenge));
    modelMocks.User.findById.mockReturnValue(queryResult(baseUser));

    await expect(makeService().verifyEmail('test-challenge', '012345')).rejects.toMatchObject({
      code: 'CHALLENGE_INVALID',
    });
  });

  it('allows a correct OTP to be consumed only once under concurrent verification', async () => {
    const code = '012345';
    const challenge = makeChallenge({ otpHash: createHmacForTest(userId, code) });
    const verifiedUser = { ...baseUser, isEmailVerified: true, emailVerifiedAt: fixedNow };
    modelMocks.VerificationChallenge.findOne.mockReturnValue(queryResult(challenge));
    modelMocks.User.findById.mockReturnValue(queryResult(baseUser));
    modelMocks.User.findOneAndUpdate
      .mockReturnValueOnce(queryResult(verifiedUser))
      .mockReturnValueOnce(queryResult(null));
    modelMocks.VerificationChallenge.findOneAndUpdate.mockResolvedValue({
      ...challenge,
      consumedAt: fixedNow,
    });
    makeTransactionStub();

    const results = await Promise.allSettled([
      makeService().verifyEmail('test-challenge', code),
      makeService().verifyEmail('test-challenge', code),
    ]);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(modelMocks.User.findOneAndUpdate).toHaveBeenCalledTimes(2);
    expect(modelMocks.VerificationChallenge.findOneAndUpdate).toHaveBeenCalledOnce();
    expect(modelMocks.AuthSession.create).toHaveBeenCalledOnce();
  });

  it('atomically verifies the user, consumes outstanding challenges, and creates a session', async () => {
    const code = '012345';
    const challenge = makeChallenge({
      otpHash: createHmacForTest(userId, code),
      challengeIdHash: digestChallenge('test-challenge'),
    });
    const verifiedUser = { ...baseUser, isEmailVerified: true, emailVerifiedAt: fixedNow };
    modelMocks.VerificationChallenge.findOne.mockReturnValue(queryResult(challenge));
    modelMocks.VerificationChallenge.findOneAndUpdate.mockResolvedValue({
      ...challenge,
      consumedAt: fixedNow,
    });
    modelMocks.User.findById.mockReturnValue(queryResult({ ...baseUser, otpFailedAttempts: 0 }));
    modelMocks.User.findOneAndUpdate.mockReturnValue(queryResult(verifiedUser));
    makeTransactionStub();

    const result = await makeService().verifyEmail('test-challenge', code);

    expect(result.user.isEmailVerified).toBe(true);
    expect(result.tokens.accessToken).toBeTruthy();
    expect(result.tokens.refreshToken).toBeTruthy();
    expect(modelMocks.VerificationChallenge.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ consumedAt: null, failedAttempts: { $lt: 5 } }),
      { $set: { consumedAt: fixedNow } },
      expect.objectContaining({ new: true }),
    );
    expect(modelMocks.VerificationChallenge.updateMany).toHaveBeenCalledOnce();
    expect(modelMocks.User.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: userId,
        otpActiveChallengeIdHash: digestChallenge('test-challenge'),
      }),
      {
        $set: {
          isEmailVerified: true,
          emailVerifiedAt: fixedNow,
          lastLoginAt: fixedNow,
          otpFailedAttempts: 0,
          otpActiveChallengeIdHash: null,
        },
      },
      expect.objectContaining({ session: expect.anything() }),
    );
  });

  it('enforces OTP resend cooldown and replaces the stored hash on resend', async () => {
    const mailer = makeMailer();
    const challenge = makeChallenge({ lastSentAt: fixedNow });
    modelMocks.VerificationChallenge.findOne.mockReturnValue(queryResult(challenge));
    modelMocks.User.findById.mockReturnValue(queryResult(baseUser));
    await expect(makeService(mailer).resendOtp('test-challenge')).rejects.toMatchObject({
      statusCode: 429,
      code: 'OTP_COOLDOWN',
    });
    expect(mailer.sendVerificationEmail).not.toHaveBeenCalled();

    const readyChallenge = makeChallenge({ expiresAt: new Date(fixedNow.getTime() - 1) });
    modelMocks.VerificationChallenge.findOne.mockReturnValue(queryResult(readyChallenge));
    modelMocks.User.findById.mockReturnValue(
      queryResult({ ...baseUser, otpActiveChallengeIdHash: readyChallenge.challengeIdHash }),
    );
    modelMocks.User.updateOne.mockResolvedValue({ modifiedCount: 1 });
    modelMocks.VerificationChallenge.findOneAndUpdate.mockResolvedValue(readyChallenge);
    const result = await makeService(mailer).resendOtp('test-challenge');
    expect(result.resendAvailableAt).toEqual(new Date(fixedNow.getTime() + 60_000));
    expect(result.expiresAt).toEqual(new Date(fixedNow.getTime() + 5 * 60_000));
    expect(modelMocks.VerificationChallenge.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: readyChallenge._id,
        challengeIdHash: digestChallenge('test-challenge'),
      }),
      expect.objectContaining({
        $set: expect.objectContaining({ lastSentAt: fixedNow, failedAttempts: 0 }),
        $inc: { resendCount: 1 },
      }),
      { new: true },
    );
    expect(mailer.sendVerificationEmail).toHaveBeenCalledOnce();
    const newOtp = mailer.sendVerificationEmail.mock.calls[0]?.[2];
    expect(newOtp).toMatch(/^\d{6}$/);
    expect(modelMocks.VerificationChallenge.findOneAndUpdate.mock.calls[0]?.[1]).toMatchObject({
      $set: {
        otpHash: createHmacForTest(userId, newOtp!),
        lastSentAt: fixedNow,
        failedAttempts: 0,
      },
    });
  });

  it('returns a safe failed status after a rotated resend email fails', async () => {
    const mailer = makeMailer();
    mailer.sendVerificationEmail.mockRejectedValueOnce(new Error('private SMTP response'));
    const challenge = makeChallenge({ lastSentAt: new Date(fixedNow.getTime() - 61_000) });
    modelMocks.VerificationChallenge.findOne.mockReturnValue(queryResult(challenge));
    modelMocks.User.findById.mockReturnValue(queryResult(baseUser));
    modelMocks.VerificationChallenge.findOneAndUpdate.mockResolvedValue(challenge);

    await expect(makeService(mailer).resendOtp('test-challenge')).resolves.toMatchObject({
      deliveryStatus: 'failed',
      expiresAt: new Date(fixedNow.getTime() + 5 * 60_000),
    });
    expect(mailer.sendVerificationEmail).toHaveBeenCalledOnce();
  });
});

describe('session persistence and protected API access', () => {
  it('rotates refresh tokens once under concurrent requests and rejects replay', async () => {
    const sessionId = new Types.ObjectId();
    let current = new Date(fixedNow);
    const refreshToken = jwt.sign(
      { sid: String(sessionId), typ: 'refresh', jti: 'initial-token' },
      config.JWT_REFRESH_SECRET!,
      {
        subject: String(userId),
        issuer: 'worksync-ai',
        audience: 'worksync-ai-web',
        expiresIn: '7d',
      },
    );
    modelMocks.User.findById.mockReturnValue(queryResult({ ...baseUser, isEmailVerified: true }));
    modelMocks.AuthSession.findOneAndUpdate
      .mockResolvedValueOnce({ _id: sessionId })
      .mockResolvedValueOnce(null);
    modelMocks.AuthSession.updateOne.mockResolvedValue({ modifiedCount: 1 });
    modelMocks.AuthSession.findOne.mockReturnValue(
      queryResult({
        previousRefreshTokenHash: createHash('sha256').update(refreshToken).digest('hex'),
        previousRefreshAt: fixedNow,
      }),
    );
    const service = createAuthService({ config, mailer: makeMailer(), now: () => current });

    const concurrent = await Promise.allSettled([
      service.refresh(refreshToken),
      service.refresh(refreshToken),
    ]);
    const tokens = concurrent.find((result) => result.status === 'fulfilled');
    expect(concurrent.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(concurrent.filter((result) => result.status === 'rejected')).toHaveLength(1);
    if (!tokens || tokens.status !== 'fulfilled')
      throw new Error('Expected one successful rotation');
    expect(tokens.value.refreshToken).not.toBe(refreshToken);
    expect(modelMocks.AuthSession.updateOne).not.toHaveBeenCalled();
    expect(modelMocks.AuthSession.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: sessionId,
        userId,
        refreshTokenHash: createHash('sha256').update(refreshToken).digest('hex'),
        revokedAt: null,
      }),
      expect.objectContaining({
        $set: expect.objectContaining({
          refreshTokenHash: createHash('sha256').update(tokens.value.refreshToken).digest('hex'),
        }),
      }),
      { new: true },
    );

    await expect(service.refresh(refreshToken)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(modelMocks.AuthSession.updateOne).not.toHaveBeenCalled();
    current = new Date(fixedNow.getTime() + 11_000);
    await expect(service.refresh(refreshToken)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    expect(modelMocks.AuthSession.updateOne).toHaveBeenCalledWith(
      { _id: sessionId, revokedAt: null },
      { $set: { revokedAt: current } },
    );
  });

  it('revokes a session when an older rotated refresh token is replayed after the overlap window', async () => {
    const sessionId = new Types.ObjectId();
    const refreshToken = jwt.sign(
      { sid: String(sessionId), typ: 'refresh', jti: 'previous-token' },
      config.JWT_REFRESH_SECRET!,
      {
        subject: String(userId),
        issuer: 'worksync-ai',
        audience: 'worksync-ai-web',
        expiresIn: '7d',
      },
    );
    let current = new Date(fixedNow);
    modelMocks.User.findById.mockReturnValue(
      queryResult({ ...baseUser, isEmailVerified: true, authVersion: 0 }),
    );
    modelMocks.AuthSession.findOneAndUpdate
      .mockResolvedValueOnce({ _id: sessionId })
      .mockResolvedValueOnce(null);
    modelMocks.AuthSession.findOne.mockReturnValue(
      queryResult({
        previousRefreshTokenHash: createHash('sha256').update(refreshToken).digest('hex'),
        previousRefreshAt: fixedNow,
      }),
    );
    modelMocks.AuthSession.updateOne.mockResolvedValue({ modifiedCount: 1 });
    const service = createAuthService({ config, mailer: makeMailer(), now: () => current });

    await service.refresh(refreshToken);
    current = new Date(fixedNow.getTime() + 11_000);
    await expect(service.refresh(refreshToken)).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });

    expect(modelMocks.AuthSession.updateOne).toHaveBeenCalledWith(
      { _id: sessionId, revokedAt: null },
      { $set: { revokedAt: current } },
    );
  });

  it('rejects access and refresh tokens minted before an email identity change', async () => {
    const sessionId = new Types.ObjectId();
    const staleAccessToken = jwt.sign(
      { sid: String(sessionId), typ: 'access', ver: 0 },
      config.JWT_ACCESS_SECRET!,
      {
        subject: String(userId),
        issuer: 'worksync-ai',
        audience: 'worksync-ai-web',
        expiresIn: '15m',
      },
    );
    const staleRefreshToken = jwt.sign(
      { sid: String(sessionId), typ: 'refresh', jti: 'stale-email-version', ver: 0 },
      config.JWT_REFRESH_SECRET!,
      {
        subject: String(userId),
        issuer: 'worksync-ai',
        audience: 'worksync-ai-web',
        expiresIn: '7d',
      },
    );
    modelMocks.User.findById.mockReturnValue(
      queryResult({ ...baseUser, isEmailVerified: true, authVersion: 1 }),
    );
    modelMocks.AuthSession.findOne.mockReturnValue(queryResult({ _id: sessionId }));
    const service = makeService();

    await expect(service.authenticate(staleAccessToken)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    await expect(service.refresh(staleRefreshToken)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
    expect(modelMocks.AuthSession.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('revokes a session on logout and clears the browser session at the route', async () => {
    const sessionId = new Types.ObjectId();
    const refreshToken = jwt.sign(
      { sid: String(sessionId), typ: 'refresh', jti: 'logout-token' },
      config.JWT_REFRESH_SECRET!,
      {
        subject: String(userId),
        issuer: 'worksync-ai',
        audience: 'worksync-ai-web',
        expiresIn: '7d',
      },
    );
    modelMocks.AuthSession.updateOne.mockResolvedValue({ modifiedCount: 1 });
    await makeService().logout(refreshToken);
    expect(modelMocks.AuthSession.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({
        _id: String(sessionId),
        userId: String(userId),
        refreshTokenHash: createHash('sha256').update(refreshToken).digest('hex'),
        revokedAt: null,
      }),
      { $set: { revokedAt: fixedNow } },
    );

    const fakeService = {
      register: vi.fn(),
      login: vi.fn(),
      getChallenge: vi.fn(),
      resendOtp: vi.fn(),
      verifyEmail: vi.fn(),
      refresh: vi.fn(),
      logout: vi.fn(),
      authenticate: vi.fn().mockResolvedValue({
        id: String(userId),
        name: baseUser.name,
        email: baseUser.email,
        avatar: null,
        isEmailVerified: true,
        emailVerifiedAt: fixedNow,
      }),
    };
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use(
      '/api/auth',
      createAuthRouter({
        service: fakeService as never,
        readDatabaseStatus: () => 'connected',
        clientUrl: 'http://localhost:5173',
        nodeEnv: 'test',
      }),
    );
    app.use(errorHandler);

    const denied = await request(app).get('/api/auth/me');
    expect(denied.status).toBe(401);
    const accepted = await request(app)
      .get('/api/auth/me')
      .set('Cookie', 'worksync_access=opaque-session-token');
    expect(accepted.status).toBe(200);
    expect(accepted.body.user.email).toBe(baseUser.email);
    expect(fakeService.authenticate).toHaveBeenCalledWith('opaque-session-token');

    const loggedOut = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', ['worksync_refresh=refresh-token', 'worksync_access=access-token']);
    expect(loggedOut.status).toBe(200);
    expect(fakeService.logout).toHaveBeenCalledWith('refresh-token', 'access-token');
    expect(loggedOut.headers['set-cookie']).toEqual(
      expect.arrayContaining([
        expect.stringContaining('worksync_access=;'),
        expect.stringContaining('worksync_refresh=;'),
      ]),
    );
  });

  it('sets a server-only challenge cookie without returning its identifier or OTP', async () => {
    const fakeService = {
      register: vi.fn(),
      login: vi.fn().mockResolvedValue({
        requiresEmailVerification: true,
        maskedEmail: 't••••@example.com',
        challengeMaxAgeMs: 15 * 60_000,
        challengeIdentifier: 'server-only-random-challenge',
        deliveryStatus: 'accepted',
        expiresAt: fixedNow,
        resendAvailableAt: new Date(fixedNow.getTime() + 60_000),
        challengeExpiresAt: new Date(fixedNow.getTime() + 15 * 60_000),
        serverNow: fixedNow,
        message: 'A verification code has been sent to your email.',
      }),
      getChallenge: vi.fn(),
      resendOtp: vi.fn(),
      verifyEmail: vi.fn(),
      refresh: vi.fn(),
      logout: vi.fn(),
      authenticate: vi.fn(),
    };
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use(
      '/api/auth',
      createAuthRouter({
        service: fakeService as never,
        readDatabaseStatus: () => 'connected',
        nodeEnv: 'test',
      }),
    );
    app.use(errorHandler);

    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: 'taylor@example.com', password: 'correct-password' });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      success: true,
      requiresEmailVerification: true,
      maskedEmail: 't••••@example.com',
      message: 'A verification code has been sent to your email.',
    });
    expect(response.body.deliveryStatus).toBe('accepted');
    expect(response.body.expiresAt).toBe(fixedNow.toISOString());
    expect(response.body.serverNow).toBe(fixedNow.toISOString());
    expect(JSON.stringify(response.body)).not.toContain('server-only-random-challenge');
    expect(response.headers['set-cookie'][0]).toContain('HttpOnly');
  });

  it('creates a verification cookie during registration and omits the challenge handle from JSON', async () => {
    const fakeService = {
      register: vi.fn(),
      registerAndStartVerification: vi.fn().mockResolvedValue({
        user: { id: String(userId), name: baseUser.name, email: baseUser.email },
        requiresEmailVerification: true,
        maskedEmail: 't••••@example.com',
        challengeMaxAgeMs: 15 * 60_000,
        challengeIdentifier: 'server-only-registration-challenge',
        deliveryStatus: 'accepted',
        expiresAt: fixedNow,
        resendAvailableAt: new Date(fixedNow.getTime() + 60_000),
        challengeExpiresAt: new Date(fixedNow.getTime() + 15 * 60_000),
        serverNow: fixedNow,
        message:
          'Account created. The email provider accepted a verification message for delivery.',
      }),
    };
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use(
      '/api/auth',
      createAuthRouter({
        service: fakeService as never,
        readDatabaseStatus: () => 'connected',
        nodeEnv: 'test',
      }),
    );
    app.use(errorHandler);

    const response = await request(app).post('/api/auth/register').send({
      name: baseUser.name,
      email: baseUser.email,
      password: 'BetterPassword2026',
    });
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ success: true, requiresEmailVerification: true });
    expect(response.body).not.toHaveProperty('user');
    expect(response.body).not.toHaveProperty('challengeIdentifier');
    expect(JSON.stringify(response.body)).not.toContain('server-only-registration-challenge');
    expect(response.headers['set-cookie'][0]).toContain('HttpOnly');
    expect(fakeService.registerAndStartVerification).toHaveBeenCalledOnce();
  });

  it('preserves the verification cookie and recovery metadata when registration email fails', async () => {
    const fakeService = {
      registerAndStartVerification: vi.fn().mockResolvedValue({
        user: { id: String(userId), name: baseUser.name, email: baseUser.email },
        requiresEmailVerification: true,
        maskedEmail: 't••••@example.com',
        challengeMaxAgeMs: 15 * 60_000,
        challengeIdentifier: 'server-only-registration-challenge',
        deliveryStatus: 'failed',
        expiresAt: fixedNow,
        resendAvailableAt: new Date(fixedNow.getTime() + 60_000),
        challengeExpiresAt: new Date(fixedNow.getTime() + 15 * 60_000),
        serverNow: fixedNow,
        message: 'The email provider did not confirm the message.',
      }),
    };
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use(
      '/api/auth',
      createAuthRouter({
        service: fakeService as never,
        readDatabaseStatus: () => 'connected',
        nodeEnv: 'test',
      }),
    );
    app.use(errorHandler);

    const response = await request(app).post('/api/auth/register').send({
      name: baseUser.name,
      email: baseUser.email,
      password: 'BetterPassword2026',
    });
    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      success: false,
      accountCreated: true,
      requiresEmailVerification: true,
      deliveryStatus: 'failed',
      code: 'EMAIL_DELIVERY_FAILED',
    });
    expect(response.headers['set-cookie'][0]).toContain('HttpOnly');
    expect(JSON.stringify(response.body)).not.toContain('server-only-registration-challenge');
  });

  it('returns server timestamps for accepted resend and a structured SMTP failure', async () => {
    const acceptedMetadata = {
      expiresAt: fixedNow,
      resendAvailableAt: new Date(fixedNow.getTime() + 60_000),
      challengeExpiresAt: new Date(fixedNow.getTime() + 15 * 60_000),
      serverNow: fixedNow,
      deliveryStatus: 'accepted',
    };
    const failedMetadata = { ...acceptedMetadata, deliveryStatus: 'failed' };
    const fakeService = {
      resendOtp: vi
        .fn()
        .mockResolvedValueOnce(acceptedMetadata)
        .mockResolvedValueOnce(failedMetadata),
    };
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use(
      '/api/auth',
      createAuthRouter({
        service: fakeService as never,
        readDatabaseStatus: () => 'connected',
        nodeEnv: 'test',
      }),
    );
    app.use(errorHandler);
    const challengeCookie = `worksync_challenge=${'c'.repeat(43)}`;

    const accepted = await request(app)
      .post('/api/auth/resend-otp')
      .set('Cookie', challengeCookie)
      .send({});
    expect(accepted.status).toBe(200);
    expect(accepted.body).toMatchObject({ success: true, deliveryStatus: 'accepted' });
    expect(accepted.body.expiresAt).toBe(fixedNow.toISOString());

    const failed = await request(app)
      .post('/api/auth/resend-otp')
      .set('Cookie', challengeCookie)
      .send({});
    expect(failed.status).toBe(503);
    expect(failed.body).toMatchObject({
      success: false,
      deliveryStatus: 'failed',
      code: 'EMAIL_DELIVERY_FAILED',
    });
    expect(failed.body.expiresAt).toBe(fixedNow.toISOString());
    expect(JSON.stringify(failed.body)).not.toContain('otp');
  });
});

function createHmacForTest(id: Types.ObjectId, otp: string): string {
  return createHmac('sha256', 'o'.repeat(48))
    .update(`${String(id)}:${otp}`)
    .digest('hex');
}
