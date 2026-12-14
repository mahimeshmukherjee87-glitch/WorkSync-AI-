import {
  randomInt,
  randomBytes,
  createHash,
  createHmac,
  timingSafeEqual,
  randomUUID,
} from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import mongoose, { Types } from 'mongoose';
import { getServerConfig, type ServerConfig } from '../config/env.js';
import { AuthSession } from '../models/AuthSession.js';
import { User } from '../models/User.js';
import { VerificationChallenge } from '../models/VerificationChallenge.js';
import type { VerificationEmailService, VerificationEmailStatus } from './emailService.js';
import { emailService } from './emailService.js';
import {
  BCRYPT_PASSWORD_LIMIT_MESSAGE,
  isWithinBcryptInputLimit,
} from '../utils/passwordPolicy.js';
import { ApiError } from '../utils/ApiError.js';

const ISSUER = 'worksync-ai';
const AUDIENCE = 'worksync-ai-web';
const CHALLENGE_LIFETIME_MS = 15 * 60 * 1000;
const OTP_SEND_WINDOW_MS = 60 * 60 * 1000;
const REFRESH_REPLAY_GRACE_MS = 10_000;
const BCRYPT_ROUNDS = 12;
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(randomBytes(32).toString('base64url'), BCRYPT_ROUNDS);

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  avatar: string | null;
  isEmailVerified: boolean;
  emailVerifiedAt: Date | null;
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  accessMaxAgeMs: number;
  refreshMaxAgeMs: number;
}

export interface AuthenticatedResponse {
  user: PublicUser;
  tokens: IssuedTokens;
}

export interface LoginResponse {
  requiresEmailVerification: true;
  maskedEmail: string;
  challengeMaxAgeMs: number;
  challengeIdentifier: string;
  deliveryStatus: VerificationEmailStatus;
  expiresAt: Date;
  resendAvailableAt: Date;
  challengeExpiresAt: Date;
  serverNow: Date;
  message: string;
}

export interface RegistrationVerificationResponse {
  user: PublicUser;
  requiresEmailVerification: true;
  maskedEmail: string;
  challengeMaxAgeMs: number;
  challengeIdentifier: string;
  deliveryStatus: VerificationEmailStatus;
  expiresAt: Date;
  resendAvailableAt: Date;
  challengeExpiresAt: Date;
  serverNow: Date;
  message: string;
}

interface AuthServiceOptions {
  config?: ServerConfig;
  mailer?: VerificationEmailService;
  now?: () => Date;
}

function durationSeconds(value: string): number {
  const match = /^(\d+)([smhd])$/.exec(value);
  if (!match)
    throw new ApiError(
      503,
      'Authentication is temporarily unavailable',
      undefined,
      'AUTH_UNAVAILABLE',
    );
  const amount = Number(match[1]);
  const unit = match[2];
  return amount * (unit === 's' ? 1 : unit === 'm' ? 60 : unit === 'h' ? 3_600 : 86_400);
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function publicUser(user: {
  _id: Types.ObjectId | string;
  name: string;
  email: string;
  avatar?: string | null;
  isEmailVerified: boolean;
  emailVerifiedAt?: Date | null;
}): PublicUser {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    avatar: user.avatar ?? null,
    isEmailVerified: user.isEmailVerified,
    emailVerifiedAt: user.emailVerifiedAt ?? null,
  };
}

export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  const visible = local.length > 1 ? local.slice(0, 1) : '';
  return `${visible}${'•'.repeat(Math.max(3, Math.min(local.length - 1, 8)))}@${domain}`;
}

export function digestChallenge(identifier: string): string {
  return createHash('sha256').update(identifier).digest('hex');
}

export function createAuthService(options: AuthServiceOptions = {}) {
  const config = options.config ?? getServerConfig();
  const mailer = options.mailer ?? emailService;
  const now = options.now ?? (() => new Date());

  function getSecrets(): { access: string; refresh: string; otp: string } {
    if (!config.JWT_ACCESS_SECRET || !config.JWT_REFRESH_SECRET || !config.OTP_HASH_SECRET) {
      throw new ApiError(
        503,
        'Authentication is not configured on this server',
        undefined,
        'AUTH_UNAVAILABLE',
      );
    }
    return {
      access: config.JWT_ACCESS_SECRET,
      refresh: config.JWT_REFRESH_SECRET,
      otp: config.OTP_HASH_SECRET,
    };
  }

  function hashOtp(userId: Types.ObjectId | string, otp: string): string {
    const secrets = getSecrets();
    return createHmac('sha256', secrets.otp)
      .update(`${String(userId)}:${otp}`)
      .digest('hex');
  }

  function deriveChallengeIdentifier(userId: Types.ObjectId | string, nonce: string): string {
    return createHmac('sha256', getSecrets().otp)
      .update(`challenge:${String(userId)}:${nonce}`)
      .digest('base64url');
  }

  function tokenHash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  function tokenPair(
    userId: string,
    sessionId: string,
    refreshExpiresAt: Date,
    authVersion = 0,
  ): IssuedTokens {
    const secrets = getSecrets();
    const accessSeconds = durationSeconds(config.JWT_ACCESS_EXPIRES_IN);
    const refreshSeconds = durationSeconds(config.JWT_REFRESH_EXPIRES_IN);
    const accessToken = jwt.sign(
      { sid: sessionId, typ: 'access', ver: authVersion },
      secrets.access,
      {
        subject: userId,
        issuer: ISSUER,
        audience: AUDIENCE,
        expiresIn: accessSeconds,
      },
    );
    const refreshToken = jwt.sign(
      { sid: sessionId, typ: 'refresh', jti: randomUUID(), ver: authVersion },
      secrets.refresh,
      {
        subject: userId,
        issuer: ISSUER,
        audience: AUDIENCE,
        expiresIn: refreshSeconds,
      },
    );
    return {
      accessToken,
      refreshToken,
      accessMaxAgeMs: accessSeconds * 1000,
      refreshMaxAgeMs: Math.max(0, refreshExpiresAt.getTime() - now().getTime()),
    };
  }

  function verifyToken(
    token: string,
    kind: 'access' | 'refresh',
    ignoreExpiration = false,
  ): JwtPayload {
    const secrets = getSecrets();
    try {
      const decoded = jwt.verify(token, kind === 'access' ? secrets.access : secrets.refresh, {
        issuer: ISSUER,
        audience: AUDIENCE,
        ignoreExpiration,
      });
      if (typeof decoded === 'string' || decoded.typ !== kind || !decoded.sub || !decoded.sid) {
        throw new Error('Invalid token claims');
      }
      return decoded;
    } catch {
      throw new ApiError(401, 'Authentication required', undefined, 'UNAUTHENTICATED');
    }
  }

  async function reserveOtpSend(
    userId: Types.ObjectId,
    current: Date,
    activeChallengeHash: string,
    expectedActiveChallengeHash?: string,
    expectedEmail?: string,
  ): Promise<void> {
    const cutoff = new Date(current.getTime() - config.OTP_RESEND_COOLDOWN_SECONDS * 1000);
    const windowCutoff = new Date(current.getTime() - OTP_SEND_WINDOW_MS);
    const user = await User.findById(userId).select(
      '+otpWindowStartedAt +otpSendCount +otpLastSentAt +otpFailedAttempts',
    );
    if (!user)
      throw new ApiError(401, 'Invalid email or password', undefined, 'INVALID_CREDENTIALS');

    if (user.otpLastSentAt && user.otpLastSentAt > cutoff) {
      throw new ApiError(
        429,
        'Please wait before requesting another verification code.',
        undefined,
        'OTP_COOLDOWN',
      );
    }

    const startsNewWindow = !user.otpWindowStartedAt || user.otpWindowStartedAt <= windowCutoff;
    if (!startsNewWindow && user.otpSendCount >= 1 + config.OTP_MAX_RESENDS) {
      throw new ApiError(
        429,
        'The verification email limit was reached. Please try again later.',
        undefined,
        'OTP_SEND_LIMIT',
      );
    }

    const query: Record<string, unknown> = {
      _id: userId,
      isEmailVerified: false,
      ...(expectedEmail ? { email: expectedEmail } : {}),
      $or: [{ otpLastSentAt: null }, { otpLastSentAt: { $lte: cutoff } }],
    };
    if (expectedActiveChallengeHash) {
      query.otpActiveChallengeIdHash = expectedActiveChallengeHash;
    }
    const update: Record<string, unknown> = {
      $set: {
        otpLastSentAt: current,
        otpFailedAttempts: 0,
        otpActiveChallengeIdHash: activeChallengeHash,
      },
    };
    if (startsNewWindow) {
      query.$and = [
        { $or: [{ otpWindowStartedAt: null }, { otpWindowStartedAt: { $lte: windowCutoff } }] },
      ];
      update.$set = {
        otpLastSentAt: current,
        otpWindowStartedAt: current,
        otpSendCount: 1,
        otpFailedAttempts: 0,
        otpActiveChallengeIdHash: activeChallengeHash,
      };
    } else {
      query.otpWindowStartedAt = user.otpWindowStartedAt;
      query.otpSendCount = { $lt: 1 + config.OTP_MAX_RESENDS };
      update.$inc = { otpSendCount: 1 };
    }
    const result = await User.updateOne(query, update);
    if (result.modifiedCount !== 1) {
      throw new ApiError(
        429,
        'Please wait before requesting another verification code.',
        undefined,
        'OTP_COOLDOWN',
      );
    }
  }

  async function deliverVerificationEmail(
    to: string,
    name: string,
    otp: string,
  ): Promise<'accepted'> {
    try {
      return await mailer.sendVerificationEmail(to, name, otp);
    } catch (error) {
      if (
        error instanceof ApiError &&
        [
          'EMAIL_DELIVERY_FAILED',
          'EMAIL_DELIVERY_UNAVAILABLE',
          'EMAIL_DELIVERY_REJECTED',
          'EMAIL_DELIVERY_UNKNOWN',
        ].includes(error.code)
      ) {
        throw error;
      }
      throw new ApiError(
        503,
        'Email delivery is temporarily unavailable. Please try again later.',
        undefined,
        'EMAIL_DELIVERY_FAILED',
      );
    }
  }

  function deliveryStatusFromError(error: unknown): VerificationEmailStatus {
    if (error instanceof ApiError) {
      if (error.code === 'EMAIL_DELIVERY_REJECTED') return 'rejected';
      if (error.code === 'EMAIL_DELIVERY_UNKNOWN') return 'unknown';
    }
    return 'failed';
  }

  async function issueVerificationChallenge(user: {
    _id: Types.ObjectId;
    email: string;
    name: string;
  }): Promise<Omit<LoginResponse, 'requiresEmailVerification'>> {
    const current = now();
    const challengeNonce = randomBytes(32).toString('base64url');
    const challengeIdentifier = deriveChallengeIdentifier(user._id, challengeNonce);
    const challengeDigest = digestChallenge(challengeIdentifier);
    await reserveOtpSend(user._id, current, challengeDigest, undefined, user.email);
    // Move the account pointer before invalidating other records, so stale cookies
    // can never verify while a replacement challenge is being created.
    await VerificationChallenge.updateMany(
      { userId: user._id, consumedAt: null },
      { $set: { consumedAt: current } },
    );
    const otp = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const expiresAt = new Date(current.getTime() + config.OTP_EXPIRY_MINUTES * 60_000);
    const challengeExpiresAt = new Date(current.getTime() + CHALLENGE_LIFETIME_MS);
    const challenge = await VerificationChallenge.create({
      userId: user._id,
      challengeIdHash: challengeDigest,
      challengeNonce,
      otpHash: hashOtp(user._id, otp),
      emailSnapshot: user.email,
      expiresAt,
      challengeExpiresAt,
      failedAttempts: 0,
      resendCount: 0,
      lastSentAt: current,
      deliveryStatus: 'pending',
    });

    let deliveryStatus: VerificationEmailStatus;
    try {
      await deliverVerificationEmail(user.email, user.name, otp);
      deliveryStatus = 'accepted';
    } catch (error) {
      deliveryStatus = deliveryStatusFromError(error);
    }
    await VerificationChallenge.updateOne(
      { _id: challenge._id, challengeIdHash: challengeDigest, consumedAt: null },
      { $set: { deliveryStatus } },
    );

    return {
      maskedEmail: maskEmail(user.email),
      challengeMaxAgeMs: CHALLENGE_LIFETIME_MS,
      challengeIdentifier,
      deliveryStatus,
      expiresAt,
      resendAvailableAt: new Date(current.getTime() + config.OTP_RESEND_COOLDOWN_SECONDS * 1000),
      challengeExpiresAt,
      serverNow: now(),
      message:
        deliveryStatus === 'accepted'
          ? 'A verification code was accepted by the email provider for delivery.'
          : 'Your account was created, but the email provider did not confirm the verification message. You can retry from this verification page after the cooldown.',
    };
  }

  async function createUser(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<{ _id: Types.ObjectId; name: string; email: string; isEmailVerified: boolean }> {
    getSecrets();
    if (!isWithinBcryptInputLimit(input.password)) {
      throw new ApiError(400, BCRYPT_PASSWORD_LIMIT_MESSAGE, undefined, 'VALIDATION_ERROR');
    }
    const email = normalizeEmail(input.email);
    const existing = await User.findOne({ email }).select('_id');
    if (existing) {
      throw new ApiError(
        409,
        'An account with this email already exists. Sign in to continue email verification.',
        undefined,
        'EMAIL_ALREADY_REGISTERED',
      );
    }

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
    try {
      const user = await User.create({
        name: input.name.trim(),
        email,
        passwordHash,
        isEmailVerified: false,
        emailVerifiedAt: null,
        lastLoginAt: null,
      });
      return {
        _id: user._id,
        name: user.name,
        email: user.email,
        isEmailVerified: user.isEmailVerified,
      };
    } catch (error) {
      if (typeof error === 'object' && error !== null && Reflect.get(error, 'code') === 11000) {
        throw new ApiError(
          409,
          'An account with this email already exists. Sign in to continue email verification.',
          undefined,
          'EMAIL_ALREADY_REGISTERED',
        );
      }
      throw error;
    }
  }

  async function createLoginSession(
    userId: Types.ObjectId,
    authVersion = 0,
  ): Promise<IssuedTokens> {
    const current = now();
    const refreshExpiresAt = new Date(
      current.getTime() + durationSeconds(config.JWT_REFRESH_EXPIRES_IN) * 1000,
    );
    const session = await mongoose.startSession();
    let tokens: IssuedTokens | undefined;
    try {
      await session.withTransaction(async () => {
        const sessionId = new Types.ObjectId();
        tokens = tokenPair(String(userId), String(sessionId), refreshExpiresAt, authVersion);
        await AuthSession.create(
          [
            {
              _id: sessionId,
              userId,
              refreshTokenHash: tokenHash(tokens.refreshToken),
              expiresAt: refreshExpiresAt,
              revokedAt: null,
            },
          ],
          { session },
        );
        await User.updateOne({ _id: userId }, { $set: { lastLoginAt: current } }, { session });
      });
      if (!tokens) throw new ApiError(500, 'Unable to create an authentication session');
      return tokens;
    } finally {
      await session.endSession();
    }
  }

  return {
    async register(input: { name: string; email: string; password: string }): Promise<PublicUser> {
      const user = await createUser(input);
      return publicUser(user);
    },

    async registerAndStartVerification(input: {
      name: string;
      email: string;
      password: string;
    }): Promise<RegistrationVerificationResponse> {
      const user = await createUser(input);
      const challenge = await issueVerificationChallenge(user);
      return { user: publicUser(user), requiresEmailVerification: true, ...challenge };
    },

    async login(
      input: { email: string; password: string },
      currentChallenge?: string,
    ): Promise<LoginResponse | (AuthenticatedResponse & { requiresEmailVerification: false })> {
      getSecrets();
      const user = await User.findOne({ email: normalizeEmail(input.email) }).select(
        '+passwordHash +otpFailedAttempts +otpActiveChallengeIdHash +authVersion',
      );
      const validPassword = await bcrypt.compare(
        input.password,
        user?.passwordHash ?? DUMMY_PASSWORD_HASH,
      );
      if (!user || !validPassword) {
        throw new ApiError(401, 'Invalid email or password', undefined, 'INVALID_CREDENTIALS');
      }

      if (user.isEmailVerified) {
        const tokens = await createLoginSession(user._id, user.authVersion ?? 0);
        return { requiresEmailVerification: false, tokens, user: publicUser(user) };
      }

      const current = now();
      let activeHash = user.otpActiveChallengeIdHash as string | null | undefined;
      let activeChallenge = activeHash
        ? await VerificationChallenge.findOne({
            userId: user._id,
            challengeIdHash: activeHash,
            consumedAt: null,
            challengeExpiresAt: { $gt: current },
          })
            .select('+challengeNonce +challengeIdHash')
            .sort({ createdAt: -1 })
        : await VerificationChallenge.findOne({
            userId: user._id,
            consumedAt: null,
            challengeExpiresAt: { $gt: current },
          })
            .select('+challengeNonce +challengeIdHash')
            .sort({ createdAt: -1 });

      // Claim one canonical challenge for users with Phase 1.2 challenge rows.
      if (activeChallenge && !activeHash) {
        const claim = await User.updateOne(
          {
            _id: user._id,
            isEmailVerified: false,
            $or: [
              { otpActiveChallengeIdHash: null },
              { otpActiveChallengeIdHash: { $exists: false } },
            ],
          },
          { $set: { otpActiveChallengeIdHash: activeChallenge.challengeIdHash } },
        );
        if (claim.modifiedCount === 1) {
          activeHash = activeChallenge.challengeIdHash;
        } else {
          const refreshed = await User.findById(user._id).select('+otpActiveChallengeIdHash');
          activeHash = refreshed?.otpActiveChallengeIdHash;
          activeChallenge = activeHash
            ? await VerificationChallenge.findOne({
                userId: user._id,
                challengeIdHash: activeHash,
                consumedAt: null,
                challengeExpiresAt: { $gt: current },
              })
                .select('+challengeNonce +challengeIdHash')
                .sort({ createdAt: -1 })
            : null;
        }
      }

      if (activeChallenge && activeHash) {
        await VerificationChallenge.updateMany(
          {
            userId: user._id,
            challengeIdHash: { $ne: activeHash },
            consumedAt: null,
          },
          { $set: { consumedAt: current } },
        );
      }

      const currentChallengeDigest = currentChallenge
        ? digestChallenge(currentChallenge)
        : undefined;
      const challengeCookieMatches = Boolean(
        activeChallenge &&
        activeHash &&
        activeChallenge.challengeIdHash === activeHash &&
        activeHash === currentChallengeDigest &&
        activeChallenge.emailSnapshot === user.email,
      );

      const reusableChallengeIdentifier =
        activeChallenge &&
        activeHash &&
        typeof activeChallenge.challengeNonce === 'string' &&
        activeChallenge.emailSnapshot === user.email
          ? deriveChallengeIdentifier(user._id, activeChallenge.challengeNonce)
          : undefined;
      const canRestoreChallengeCookie = Boolean(
        reusableChallengeIdentifier && digestChallenge(reusableChallengeIdentifier) === activeHash,
      );

      if (challengeCookieMatches && activeChallenge && currentChallenge) {
        const deliveryStatus = activeChallenge.deliveryStatus ?? 'unknown';
        return {
          requiresEmailVerification: true,
          maskedEmail: maskEmail(user.email),
          challengeMaxAgeMs: Math.max(
            0,
            activeChallenge.challengeExpiresAt.getTime() - current.getTime(),
          ),
          challengeIdentifier: currentChallenge,
          deliveryStatus,
          expiresAt: activeChallenge.expiresAt,
          resendAvailableAt: new Date(
            activeChallenge.lastSentAt.getTime() + config.OTP_RESEND_COOLDOWN_SECONDS * 1000,
          ),
          challengeExpiresAt: activeChallenge.challengeExpiresAt,
          serverNow: current,
          message:
            deliveryStatus === 'accepted'
              ? 'Your email verification is still in progress. Check your email or request a new code when available.'
              : 'Your email verification is still in progress, but the email provider did not confirm the last message. Request a new code when available.',
        };
      }

      if (canRestoreChallengeCookie && activeChallenge && reusableChallengeIdentifier) {
        const deliveryStatus = activeChallenge.deliveryStatus ?? 'unknown';
        return {
          requiresEmailVerification: true,
          maskedEmail: maskEmail(user.email),
          challengeMaxAgeMs: Math.max(
            0,
            activeChallenge.challengeExpiresAt.getTime() - current.getTime(),
          ),
          challengeIdentifier: reusableChallengeIdentifier,
          deliveryStatus,
          expiresAt: activeChallenge.expiresAt,
          resendAvailableAt: new Date(
            activeChallenge.lastSentAt.getTime() + config.OTP_RESEND_COOLDOWN_SECONDS * 1000,
          ),
          challengeExpiresAt: activeChallenge.challengeExpiresAt,
          serverNow: current,
          message:
            deliveryStatus === 'accepted'
              ? 'Your email verification is still in progress. Check your email or request a new code when available.'
              : 'Your email verification is still in progress, but the email provider did not confirm the last message. Request a new code when available.',
        };
      }

      return {
        requiresEmailVerification: true,
        ...(await issueVerificationChallenge(user)),
      };
    },

    async getChallenge(identifier: string): Promise<{
      maskedEmail: string;
      expiresAt: Date;
      resendAvailableAt: Date;
      challengeExpiresAt: Date;
      deliveryStatus: VerificationEmailStatus;
      serverNow: Date;
    }> {
      const current = now();
      const challenge = await VerificationChallenge.findOne({
        challengeIdHash: digestChallenge(identifier),
        consumedAt: null,
      });
      if (!challenge)
        throw new ApiError(
          401,
          'Verification challenge is unavailable. Please sign in again.',
          undefined,
          'CHALLENGE_INVALID',
        );
      if (challenge.challengeExpiresAt <= current) {
        throw new ApiError(
          401,
          'This verification session has expired. Sign in again to continue.',
          undefined,
          'CHALLENGE_EXPIRED',
        );
      }
      const user = await User.findById(challenge.userId).select(
        'email isEmailVerified +otpActiveChallengeIdHash',
      );
      if (
        !user ||
        user.isEmailVerified ||
        user.otpActiveChallengeIdHash !== digestChallenge(identifier) ||
        challenge.emailSnapshot !== user.email
      ) {
        throw new ApiError(
          401,
          'Verification challenge is unavailable. Please sign in again.',
          undefined,
          'CHALLENGE_INVALID',
        );
      }
      return {
        maskedEmail: maskEmail(user.email),
        expiresAt: challenge.expiresAt,
        resendAvailableAt: new Date(
          challenge.lastSentAt.getTime() + config.OTP_RESEND_COOLDOWN_SECONDS * 1000,
        ),
        challengeExpiresAt: challenge.challengeExpiresAt,
        deliveryStatus: challenge.deliveryStatus ?? 'unknown',
        serverNow: now(),
      };
    },

    async resendOtp(identifier: string): Promise<{
      expiresAt: Date;
      resendAvailableAt: Date;
      challengeExpiresAt: Date;
      deliveryStatus: VerificationEmailStatus;
      serverNow: Date;
    }> {
      const current = now();
      const identifierHash = digestChallenge(identifier);
      const challenge = await VerificationChallenge.findOne({
        challengeIdHash: identifierHash,
        consumedAt: null,
      }).select('+otpHash');
      if (!challenge)
        throw new ApiError(
          401,
          'Verification challenge is unavailable. Please sign in again.',
          undefined,
          'CHALLENGE_INVALID',
        );
      if (challenge.challengeExpiresAt <= current) {
        throw new ApiError(
          401,
          'This verification session has expired. Sign in again to continue.',
          undefined,
          'CHALLENGE_EXPIRED',
        );
      }

      const user = await User.findById(challenge.userId).select(
        'email name isEmailVerified +otpActiveChallengeIdHash',
      );
      if (
        !user ||
        user.isEmailVerified ||
        user.otpActiveChallengeIdHash !== identifierHash ||
        challenge.emailSnapshot !== user.email
      ) {
        throw new ApiError(
          401,
          'Verification challenge is unavailable. Please sign in again.',
          undefined,
          'CHALLENGE_INVALID',
        );
      }
      if (challenge.resendCount >= config.OTP_MAX_RESENDS) {
        throw new ApiError(
          429,
          'The verification email limit was reached. Please sign in again later.',
          undefined,
          'OTP_SEND_LIMIT',
        );
      }
      const nextAllowed = new Date(
        challenge.lastSentAt.getTime() + config.OTP_RESEND_COOLDOWN_SECONDS * 1000,
      );
      if (nextAllowed > current) {
        throw new ApiError(
          429,
          'Please wait before requesting another verification code.',
          { retryAfterSeconds: Math.ceil((nextAllowed.getTime() - current.getTime()) / 1000) },
          'OTP_COOLDOWN',
        );
      }

      await reserveOtpSend(user._id, current, identifierHash, identifierHash, user.email);
      const otp = String(randomInt(0, 1_000_000)).padStart(6, '0');
      const otpHash = hashOtp(user._id, otp);
      const expiresAt = new Date(current.getTime() + config.OTP_EXPIRY_MINUTES * 60_000);
      const rotated = await VerificationChallenge.findOneAndUpdate(
        {
          _id: challenge._id,
          userId: user._id,
          challengeIdHash: identifierHash,
          consumedAt: null,
          challengeExpiresAt: { $gt: current },
          resendCount: { $lt: config.OTP_MAX_RESENDS },
        },
        {
          $set: { otpHash, expiresAt, lastSentAt: current, failedAttempts: 0 },
          $inc: { resendCount: 1 },
        },
        { new: true },
      );
      if (!rotated) {
        throw new ApiError(
          401,
          'Verification challenge is unavailable. Please sign in again.',
          undefined,
          'CHALLENGE_INVALID',
        );
      }
      await VerificationChallenge.updateMany(
        { userId: user._id, _id: { $ne: challenge._id }, consumedAt: null },
        { $set: { consumedAt: current } },
      );

      let deliveryStatus: VerificationEmailStatus;
      try {
        await deliverVerificationEmail(user.email, user.name, otp);
        deliveryStatus = 'accepted';
      } catch (error) {
        deliveryStatus = deliveryStatusFromError(error);
      }
      await VerificationChallenge.updateOne(
        { _id: challenge._id, challengeIdHash: identifierHash, consumedAt: null },
        { $set: { deliveryStatus } },
      );
      return {
        expiresAt,
        resendAvailableAt: new Date(current.getTime() + config.OTP_RESEND_COOLDOWN_SECONDS * 1000),
        challengeExpiresAt: challenge.challengeExpiresAt,
        deliveryStatus,
        serverNow: now(),
      };
    },

    async verifyEmail(identifier: string, otp: string): Promise<AuthenticatedResponse> {
      const current = now();
      const identifierHash = digestChallenge(identifier);
      const challenge = await VerificationChallenge.findOne({
        challengeIdHash: identifierHash,
        consumedAt: null,
        challengeExpiresAt: { $gt: current },
      }).select('+otpHash');
      if (!challenge)
        throw new ApiError(
          400,
          'This verification challenge is invalid or has expired.',
          undefined,
          'CHALLENGE_INVALID',
        );
      if (challenge.expiresAt <= current) {
        throw new ApiError(
          410,
          'This verification code has expired. Request a new code to continue.',
          undefined,
          'OTP_EXPIRED',
        );
      }
      const user = await User.findById(challenge.userId).select(
        'email isEmailVerified +otpFailedAttempts +otpActiveChallengeIdHash',
      );
      if (
        !user ||
        user.isEmailVerified ||
        user.otpActiveChallengeIdHash !== identifierHash ||
        challenge.emailSnapshot !== user.email
      ) {
        throw new ApiError(
          400,
          'This verification challenge is invalid or has expired.',
          undefined,
          'CHALLENGE_INVALID',
        );
      }
      if (
        challenge.failedAttempts >= config.OTP_MAX_ATTEMPTS ||
        (user.otpFailedAttempts ?? 0) >= config.OTP_MAX_ATTEMPTS
      ) {
        throw new ApiError(
          429,
          'Too many incorrect codes. Request a new code to continue.',
          undefined,
          'OTP_ATTEMPTS_EXCEEDED',
        );
      }

      const submittedHash = hashOtp(challenge.userId, otp);
      const expected = Buffer.from(challenge.otpHash, 'hex');
      const received = Buffer.from(submittedHash, 'hex');
      const matches = expected.length === received.length && timingSafeEqual(expected, received);
      if (!matches) {
        const accountAttempt = await User.updateOne(
          {
            _id: challenge.userId,
            isEmailVerified: false,
            email: challenge.emailSnapshot,
            otpActiveChallengeIdHash: identifierHash,
            otpFailedAttempts: { $lt: config.OTP_MAX_ATTEMPTS },
          },
          { $inc: { otpFailedAttempts: 1 } },
        );
        if (accountAttempt.modifiedCount !== 1) {
          throw new ApiError(
            429,
            'Too many incorrect codes. Request a new code to continue.',
            undefined,
            'OTP_ATTEMPTS_EXCEEDED',
          );
        }
        const update = await VerificationChallenge.findOneAndUpdate(
          {
            _id: challenge._id,
            challengeIdHash: identifierHash,
            otpHash: challenge.otpHash,
            consumedAt: null,
            expiresAt: { $gt: current },
            challengeExpiresAt: { $gt: current },
            failedAttempts: { $lt: config.OTP_MAX_ATTEMPTS },
          },
          { $inc: { failedAttempts: 1 } },
          { new: true },
        );
        if (!update) {
          throw new ApiError(
            429,
            'Too many incorrect codes. Request a new code to continue.',
            undefined,
            'OTP_ATTEMPTS_EXCEEDED',
          );
        }
        throw new ApiError(
          400,
          'That code is incorrect. Check it and try again.',
          undefined,
          'OTP_INVALID',
        );
      }

      const secrets = getSecrets();
      const refreshExpiresAt = new Date(
        current.getTime() + durationSeconds(config.JWT_REFRESH_EXPIRES_IN) * 1000,
      );
      const session = await mongoose.startSession();
      let result: AuthenticatedResponse | undefined;
      try {
        await session.withTransaction(async () => {
          const user = await User.findOneAndUpdate(
            {
              _id: challenge.userId,
              email: challenge.emailSnapshot,
              isEmailVerified: false,
              otpActiveChallengeIdHash: identifierHash,
              otpFailedAttempts: { $lt: config.OTP_MAX_ATTEMPTS },
            },
            {
              $set: {
                isEmailVerified: true,
                emailVerifiedAt: current,
                lastLoginAt: current,
                otpFailedAttempts: 0,
                otpActiveChallengeIdHash: null,
              },
            },
            { new: true, session },
          );
          if (!user) {
            throw new ApiError(
              400,
              'This verification code has already been used, expired, or belongs to an older email address.',
              undefined,
              'OTP_INVALID',
            );
          }

          const consumed = await VerificationChallenge.findOneAndUpdate(
            {
              _id: challenge._id,
              userId: challenge.userId,
              challengeIdHash: identifierHash,
              otpHash: submittedHash,
              emailSnapshot: user.email,
              consumedAt: null,
              expiresAt: { $gt: current },
              challengeExpiresAt: { $gt: current },
              failedAttempts: { $lt: config.OTP_MAX_ATTEMPTS },
            },
            { $set: { consumedAt: current } },
            { new: true, session },
          );
          if (!consumed) {
            throw new ApiError(
              400,
              'This verification code has already been used or has expired.',
              undefined,
              'OTP_INVALID',
            );
          }

          await VerificationChallenge.updateMany(
            { userId: user._id, _id: { $ne: consumed._id }, consumedAt: null },
            { $set: { consumedAt: current } },
            { session },
          );

          const sessionId = new Types.ObjectId();
          const accessSeconds = durationSeconds(config.JWT_ACCESS_EXPIRES_IN);
          const refreshSeconds = durationSeconds(config.JWT_REFRESH_EXPIRES_IN);
          const accessToken = jwt.sign(
            { sid: String(sessionId), typ: 'access', ver: user.authVersion ?? 0 },
            secrets.access,
            {
              subject: String(user._id),
              issuer: ISSUER,
              audience: AUDIENCE,
              expiresIn: accessSeconds,
            },
          );
          const refreshToken = jwt.sign(
            {
              sid: String(sessionId),
              typ: 'refresh',
              jti: randomUUID(),
              ver: user.authVersion ?? 0,
            },
            secrets.refresh,
            {
              subject: String(user._id),
              issuer: ISSUER,
              audience: AUDIENCE,
              expiresIn: refreshSeconds,
            },
          );
          await AuthSession.create(
            [
              {
                _id: sessionId,
                userId: user._id,
                refreshTokenHash: tokenHash(refreshToken),
                expiresAt: refreshExpiresAt,
              },
            ],
            { session },
          );
          result = {
            user: publicUser(user),
            tokens: {
              accessToken,
              refreshToken,
              accessMaxAgeMs: accessSeconds * 1000,
              refreshMaxAgeMs: refreshSeconds * 1000,
            },
          };
        });
      } finally {
        await session.endSession();
      }
      if (!result) throw new ApiError(500, 'Unable to complete email verification');
      return result;
    },

    async refresh(refreshToken: string): Promise<IssuedTokens> {
      const claims = verifyToken(refreshToken, 'refresh');
      const userId = new Types.ObjectId(claims.sub);
      const sessionId = new Types.ObjectId(String(claims.sid));
      const user = await User.findById(userId).select('isEmailVerified authVersion');
      if (!user || !user.isEmailVerified || (claims.ver ?? 0) !== (user.authVersion ?? 0)) {
        throw new ApiError(401, 'Authentication required', undefined, 'UNAUTHENTICATED');
      }

      const current = now();
      const refreshExpiresAt = new Date(
        current.getTime() + durationSeconds(config.JWT_REFRESH_EXPIRES_IN) * 1000,
      );
      const tokens = tokenPair(
        String(userId),
        String(sessionId),
        refreshExpiresAt,
        user.authVersion ?? 0,
      );
      const session = await AuthSession.findOneAndUpdate(
        {
          _id: sessionId,
          userId,
          refreshTokenHash: tokenHash(refreshToken),
          revokedAt: null,
          expiresAt: { $gt: current },
        },
        {
          $set: {
            refreshTokenHash: tokenHash(tokens.refreshToken),
            previousRefreshTokenHash: tokenHash(refreshToken),
            previousRefreshAt: current,
            expiresAt: refreshExpiresAt,
          },
        },
        { new: true },
      );
      if (!session) {
        const rotated = await AuthSession.findOne({
          _id: sessionId,
          userId,
          revokedAt: null,
          expiresAt: { $gt: current },
        }).select('+previousRefreshTokenHash +previousRefreshAt');
        const recentConcurrentDuplicate = Boolean(
          rotated &&
          rotated.previousRefreshTokenHash === tokenHash(refreshToken) &&
          rotated.previousRefreshAt &&
          current.getTime() - rotated.previousRefreshAt.getTime() <= REFRESH_REPLAY_GRACE_MS,
        );
        if (!recentConcurrentDuplicate) {
          await AuthSession.updateOne(
            { _id: sessionId, revokedAt: null },
            { $set: { revokedAt: current } },
          );
        }
        throw new ApiError(401, 'Authentication required', undefined, 'UNAUTHENTICATED');
      }
      return tokens;
    },

    async authenticate(accessToken: string): Promise<PublicUser> {
      const claims = verifyToken(accessToken, 'access');
      const userId = new Types.ObjectId(claims.sub);
      const sessionId = new Types.ObjectId(String(claims.sid));
      const current = now();
      const [session, user] = await Promise.all([
        AuthSession.findOne({
          _id: sessionId,
          userId,
          revokedAt: null,
          expiresAt: { $gt: current },
        }).select('_id'),
        User.findById(userId).select('+authVersion'),
      ]);
      if (
        !session ||
        !user ||
        !user.isEmailVerified ||
        (claims.ver ?? 0) !== (user.authVersion ?? 0)
      ) {
        throw new ApiError(401, 'Authentication required', undefined, 'UNAUTHENTICATED');
      }
      return publicUser(user);
    },

    async logout(refreshToken?: string, accessToken?: string): Promise<void> {
      const current = now();
      if (refreshToken) {
        try {
          const claims = verifyToken(refreshToken, 'refresh', true);
          await AuthSession.updateOne(
            {
              _id: claims.sid,
              userId: claims.sub,
              refreshTokenHash: tokenHash(refreshToken),
              revokedAt: null,
            },
            { $set: { revokedAt: current } },
          );
        } catch {
          // The response still clears all browser cookies when a token is invalid.
        }
      }
      if (accessToken) {
        try {
          const claims = verifyToken(accessToken, 'access', true);
          await AuthSession.updateOne(
            { _id: claims.sid, userId: claims.sub, revokedAt: null },
            { $set: { revokedAt: current } },
          );
        } catch {
          // The response still clears all browser cookies when a token is invalid.
        }
      }
    },
  };
}

export const authService = createAuthService();
