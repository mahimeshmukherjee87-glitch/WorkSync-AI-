import { createHash } from 'node:crypto';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { getServerConfig } from '../config/env.js';
import { getDatabaseStatus, type DatabaseStatus } from '../config/database.js';
import { createDatabaseReadyMiddleware } from '../middlewares/databaseReady.js';
import { createAuthenticatedUserMiddleware } from '../middlewares/authenticatedUser.js';
import { createOriginGuard } from '../middlewares/originGuard.js';
import { authService, normalizeEmail, type PublicUser } from '../services/authService.js';
import type { createAuthService } from '../services/authService.js';
import {
  BCRYPT_PASSWORD_LIMIT_MESSAGE,
  isWithinBcryptInputLimit,
} from '../utils/passwordPolicy.js';
import { ApiError } from '../utils/ApiError.js';
import { getAuthCookieNames } from '../utils/authCookies.js';

const emailSchema = z.email().max(254).transform(normalizeEmail);
const passwordSchema = z
  .string()
  .min(12, 'Password must contain at least 12 characters')
  .max(128, 'Password must contain at most 128 characters')
  .regex(/[a-z]/, 'Password must include a lowercase letter')
  .regex(/[A-Z]/, 'Password must include an uppercase letter')
  .regex(/[0-9]/, 'Password must include a number')
  .refine(isWithinBcryptInputLimit, BCRYPT_PASSWORD_LIMIT_MESSAGE);

export const registerSchema = z
  .object({
    name: z.string().trim().min(2).max(100),
    email: emailSchema,
    password: passwordSchema,
  })
  .strict();

export const loginSchema = z
  .object({ email: emailSchema, password: z.string().min(1).max(128) })
  .strict();

export const otpSchema = z
  .object({ otp: z.string().regex(/^\d{6}$/, 'Enter the six-digit code') })
  .strict();
const emptyBodySchema = z.object({}).strict();
const challengeCookieSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

type AuthServiceType = ReturnType<typeof createAuthService>;

interface AuthRouterOptions {
  service?: AuthServiceType;
  readDatabaseStatus?: () => DatabaseStatus;
  clientUrl?: string;
  nodeEnv?: string;
}

function responseRateLimit(limit: number, windowMs: number, message: string) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({ success: false, message, code: 'TOO_MANY_REQUESTS' });
    },
  });
}

function cookieOptions(production: boolean, maxAge?: number, sameSite: 'lax' | 'strict' = 'lax') {
  return {
    httpOnly: true,
    secure: production,
    sameSite,
    path: '/',
    ...(maxAge === undefined ? {} : { maxAge }),
  } as const;
}

function clearAuthCookies(res: Response, production: boolean): void {
  const names = getAuthCookieNames(production);
  const options = cookieOptions(production);
  res.clearCookie(names.access, options);
  res.clearCookie(names.refresh, options);
  res.clearCookie(names.challenge, { ...options, sameSite: 'strict' });
}

function setAuthCookies(
  res: Response,
  tokens: {
    accessToken: string;
    refreshToken: string;
    accessMaxAgeMs: number;
    refreshMaxAgeMs: number;
  },
  production: boolean,
): void {
  const names = getAuthCookieNames(production);
  res.cookie(names.access, tokens.accessToken, cookieOptions(production, tokens.accessMaxAgeMs));
  res.cookie(names.refresh, tokens.refreshToken, cookieOptions(production, tokens.refreshMaxAgeMs));
}

function deliveryErrorCode(
  status: 'pending' | 'accepted' | 'rejected' | 'unknown' | 'failed',
): string {
  if (status === 'rejected') return 'EMAIL_DELIVERY_REJECTED';
  if (status === 'unknown') return 'EMAIL_DELIVERY_UNKNOWN';
  return 'EMAIL_DELIVERY_FAILED';
}

function publicError(next: NextFunction, error: unknown): void {
  next(error);
}

function getChallengeIdentifier(req: Request, name: string): string {
  const parsed = challengeCookieSchema.safeParse(req.cookies?.[name]);
  if (!parsed.success) {
    throw new ApiError(
      401,
      'Verification challenge is unavailable. Please sign in again.',
      undefined,
      'CHALLENGE_INVALID',
    );
  }
  return parsed.data;
}

export function createAuthRouter(options: AuthRouterOptions = {}): Router {
  const router = Router();
  const service = options.service ?? authService;
  const config = getServerConfig();
  const production = (options.nodeEnv ?? config.NODE_ENV) === 'production';
  const allowedOrigins = (options.clientUrl ?? config.CLIENT_URL)
    .split(',')
    .map((origin) => origin.trim());
  const checkOrigin = createOriginGuard(allowedOrigins);
  const databaseReady = createDatabaseReadyMiddleware(
    options.readDatabaseStatus ?? getDatabaseStatus,
  );
  const names = getAuthCookieNames(production);
  const requireAuthenticatedUser = createAuthenticatedUserMiddleware({
    authenticate: (token) => service.authenticate(token),
    accessCookieName: names.access,
  });

  const loginAccountLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => {
      const parsed = loginSchema.shape.email.safeParse(req.body?.email);
      return parsed.success
        ? createHash('sha256').update(parsed.data).digest('hex')
        : createHash('sha256').update('invalid-email').digest('hex');
    },
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        message: 'Too many sign-in attempts. Please try again later.',
        code: 'TOO_MANY_REQUESTS',
      });
    },
  });

  router.use(databaseReady);
  router.post(
    '/register',
    checkOrigin,
    responseRateLimit(
      10,
      60 * 60 * 1000,
      'Too many registration attempts. Please try again later.',
    ),
    async (req, res, next) => {
      try {
        const input = registerSchema.parse(req.body);
        const result = await service.registerAndStartVerification(input);
        res.cookie(
          names.challenge,
          result.challengeIdentifier,
          cookieOptions(production, result.challengeMaxAgeMs, 'strict'),
        );
        const challengeDetails = {
          requiresEmailVerification: true,
          maskedEmail: result.maskedEmail,
          expiresAt: result.expiresAt,
          resendAvailableAt: result.resendAvailableAt,
          challengeExpiresAt: result.challengeExpiresAt,
          serverNow: result.serverNow,
          deliveryStatus: result.deliveryStatus,
        };
        if (result.deliveryStatus !== 'accepted') {
          res.status(503).json({
            success: false,
            accountCreated: true,
            ...challengeDetails,
            message:
              'Your account was created, but the email provider did not confirm the verification message. You can retry from this verification page after the cooldown.',
            code: deliveryErrorCode(result.deliveryStatus),
          });
          return;
        }
        res.status(201).json({
          success: true,
          ...challengeDetails,
          message:
            'Account created. The email provider accepted a verification message for delivery.',
        });
      } catch (error) {
        publicError(next, error);
      }
    },
  );

  router.post(
    '/login',
    checkOrigin,
    responseRateLimit(30, 15 * 60 * 1000, 'Too many sign-in attempts. Please try again later.'),
    loginAccountLimiter,
    async (req, res, next) => {
      try {
        const input = loginSchema.parse(req.body);
        const result = await service.login(input, req.cookies?.[names.challenge]);
        if (result.requiresEmailVerification) {
          res.cookie(
            names.challenge,
            result.challengeIdentifier,
            cookieOptions(production, result.challengeMaxAgeMs, 'strict'),
          );
          const challengeDetails = {
            requiresEmailVerification: true,
            maskedEmail: result.maskedEmail,
            expiresAt: result.expiresAt,
            resendAvailableAt: result.resendAvailableAt,
            challengeExpiresAt: result.challengeExpiresAt,
            serverNow: result.serverNow,
            deliveryStatus: result.deliveryStatus,
          };
          if (result.deliveryStatus !== 'accepted') {
            res.status(503).json({
              success: false,
              ...challengeDetails,
              message: result.message,
              code: deliveryErrorCode(result.deliveryStatus),
            });
            return;
          }
          res.status(200).json({ success: true, ...challengeDetails, message: result.message });
          return;
        }
        setAuthCookies(res, result.tokens, production);
        res.clearCookie(names.challenge, cookieOptions(production, undefined, 'strict'));
        res
          .status(200)
          .json({ success: true, requiresEmailVerification: false, user: result.user });
      } catch (error) {
        publicError(next, error);
      }
    },
  );

  router.get('/challenge', async (req, res, next) => {
    try {
      const identifier = getChallengeIdentifier(req, names.challenge);
      const challenge = await service.getChallenge(identifier);
      res.status(200).json({ success: true, ...challenge });
    } catch (error) {
      publicError(next, error);
    }
  });

  router.post(
    '/verify-email',
    checkOrigin,
    responseRateLimit(
      20,
      15 * 60 * 1000,
      'Too many verification attempts. Please try again later.',
    ),
    async (req, res, next) => {
      try {
        const identifier = getChallengeIdentifier(req, names.challenge);
        const { otp } = otpSchema.parse(req.body);
        const result = await service.verifyEmail(identifier, otp);
        setAuthCookies(res, result.tokens, production);
        res.clearCookie(names.challenge, cookieOptions(production, undefined, 'strict'));
        res
          .status(200)
          .json({ success: true, user: result.user, message: 'Your email is verified.' });
      } catch (error) {
        publicError(next, error);
      }
    },
  );

  router.post(
    '/resend-otp',
    checkOrigin,
    responseRateLimit(10, 15 * 60 * 1000, 'Too many code requests. Please try again later.'),
    async (req, res, next) => {
      try {
        const identifier = getChallengeIdentifier(req, names.challenge);
        emptyBodySchema.parse(req.body ?? {});
        const result = await service.resendOtp(identifier);
        const challengeDetails = {
          ...result,
        };
        if (result.deliveryStatus !== 'accepted') {
          res.status(503).json({
            success: false,
            ...challengeDetails,
            message:
              'The email provider did not confirm the new verification message. The previous code is no longer valid. Please retry after the cooldown.',
            code: deliveryErrorCode(result.deliveryStatus),
          });
          return;
        }
        res.status(200).json({
          success: true,
          message: 'The email provider accepted a new verification message for delivery.',
          ...challengeDetails,
        });
      } catch (error) {
        publicError(next, error);
      }
    },
  );

  router.post(
    '/refresh',
    checkOrigin,
    responseRateLimit(
      30,
      15 * 60 * 1000,
      'Too many session refresh attempts. Please try again later.',
    ),
    async (req, res, next) => {
      try {
        emptyBodySchema.parse(req.body ?? {});
        const refreshToken = req.cookies?.[names.refresh];
        if (!refreshToken)
          throw new ApiError(401, 'Authentication required', undefined, 'UNAUTHENTICATED');
        const tokens = await service.refresh(refreshToken);
        setAuthCookies(res, tokens, production);
        res.status(200).json({ success: true });
      } catch (error) {
        clearAuthCookies(res, production);
        publicError(next, error);
      }
    },
  );

  router.post('/logout', checkOrigin, async (req, res, next) => {
    try {
      emptyBodySchema.parse(req.body ?? {});
      await service.logout(req.cookies?.[names.refresh], req.cookies?.[names.access]);
      clearAuthCookies(res, production);
      res.status(200).json({ success: true, message: 'You have been signed out.' });
    } catch (error) {
      publicError(next, error);
    }
  });

  router.get('/me', requireAuthenticatedUser, (req, res) => {
    const user: PublicUser = req.authenticatedUser!;
    res.status(200).json({ success: true, user });
  });

  return router;
}
