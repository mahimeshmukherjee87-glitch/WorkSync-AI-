import axios from 'axios';
import { z } from 'zod';
import { api } from '@/services/api';

export const publicUserSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  email: z.email(),
  avatar: z.string().nullable(),
  isEmailVerified: z.boolean(),
  emailVerifiedAt: z.string().datetime().nullable(),
});

export type PublicUser = z.infer<typeof publicUserSchema>;

const currentUserResponseSchema = z.object({ success: z.literal(true), user: publicUserSchema });
const deliveryStatusSchema = z.enum(['pending', 'accepted', 'rejected', 'unknown', 'failed']);
const challengeDetailsSchema = z.object({
  maskedEmail: z.string(),
  expiresAt: z.string().datetime(),
  resendAvailableAt: z.string().datetime(),
  challengeExpiresAt: z.string().datetime(),
  serverNow: z.string().datetime(),
  deliveryStatus: deliveryStatusSchema,
});
const loginResponseSchema = z.discriminatedUnion('requiresEmailVerification', [
  z.object({
    success: z.literal(true),
    requiresEmailVerification: z.literal(true),
    ...challengeDetailsSchema.shape,
    message: z.string(),
  }),
  z.object({
    success: z.literal(true),
    requiresEmailVerification: z.literal(false),
    user: publicUserSchema,
  }),
]);
const verificationChallengeSchema = z.object({
  success: z.literal(true),
  ...challengeDetailsSchema.shape,
});

const registrationResponseSchema = z.object({
  success: z.literal(true),
  requiresEmailVerification: z.literal(true),
  ...challengeDetailsSchema.shape,
  message: z.string(),
});
const resendResponseSchema = z.object({
  success: z.literal(true),
  expiresAt: z.string().datetime(),
  resendAvailableAt: z.string().datetime(),
  challengeExpiresAt: z.string().datetime(),
  serverNow: z.string().datetime(),
  deliveryStatus: z.literal('accepted'),
  message: z.string(),
});
const errorChallengeSchema = z.object({
  expiresAt: z.string().datetime(),
  resendAvailableAt: z.string().datetime(),
  challengeExpiresAt: z.string().datetime(),
  serverNow: z.string().datetime(),
  deliveryStatus: deliveryStatusSchema,
});

export type LoginResult = z.infer<typeof loginResponseSchema>;
export type VerificationChallenge = z.infer<typeof verificationChallengeSchema> & {
  clockOffsetMs: number;
};

export interface AuthApiError extends Error {
  code?: string;
  status?: number;
  accountCreated?: boolean;
  requiresEmailVerification?: boolean;
  maskedEmail?: string;
  challenge?: z.infer<typeof errorChallengeSchema>;
}

function apiMessage(error: unknown, fallback: string): AuthApiError {
  if (axios.isAxiosError(error)) {
    const response = error.response;
    if (!response) {
      const timedOut = error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT';
      return Object.assign(
        new Error(
          timedOut
            ? 'The request timed out. Check your connection and try again.'
            : 'The network could not reach WorkSync AI. Check your connection and try again.',
        ),
        { code: timedOut ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR', status: undefined },
      );
    }
    const data = response?.data;
    const message =
      typeof data === 'object' &&
      data !== null &&
      'message' in data &&
      typeof data.message === 'string'
        ? data.message
        : fallback;
    const code =
      typeof data === 'object' && data !== null && 'code' in data && typeof data.code === 'string'
        ? data.code
        : undefined;
    const registrationFailure =
      typeof data === 'object' && data !== null
        ? z
            .object({
              accountCreated: z.boolean().optional(),
              requiresEmailVerification: z.boolean().optional(),
              maskedEmail: z.string().optional(),
            })
            .safeParse(data)
        : null;
    const challenge =
      typeof data === 'object' && data !== null ? errorChallengeSchema.safeParse(data) : null;
    return Object.assign(new Error(message), {
      code,
      status: response?.status,
      ...(registrationFailure?.success ? registrationFailure.data : {}),
      ...(challenge?.success
        ? {
            challenge: {
              ...challenge.data,
              clockOffsetMs: Date.parse(challenge.data.serverNow) - Date.now(),
            },
          }
        : {}),
    });
  }
  return Object.assign(new Error(fallback), {
    code: undefined,
    status: undefined,
    accountCreated: false,
    requiresEmailVerification: false,
    maskedEmail: undefined,
    challenge: undefined,
  });
}

export function getAuthError(error: unknown, fallback: string): AuthApiError {
  return apiMessage(error, fallback);
}

export async function fetchCurrentUser(): Promise<PublicUser | null> {
  try {
    const response = await api.get<unknown>('/auth/me');
    return currentUserResponseSchema.parse(response.data).user;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 401) return null;
    throw apiMessage(error, 'Unable to check your sign-in session.');
  }
}

export async function registerAccount(input: { name: string; email: string; password: string }) {
  try {
    const response = await api.post<unknown>('/auth/register', input);
    return registrationResponseSchema.parse(response.data);
  } catch (error) {
    throw apiMessage(error, 'We could not create your account. Please try again.');
  }
}

export async function loginAccount(input: {
  email: string;
  password: string;
}): Promise<LoginResult> {
  try {
    const response = await api.post<unknown>('/auth/login', input);
    return loginResponseSchema.parse(response.data);
  } catch (error) {
    if (axios.isAxiosError(error)) {
      throw apiMessage(error, 'We could not sign you in. Please try again.');
    }
    throw error;
  }
}

export async function fetchVerificationChallenge(): Promise<VerificationChallenge> {
  try {
    const response = await api.get<unknown>('/auth/challenge');
    const challenge = verificationChallengeSchema.parse(response.data);
    return {
      ...challenge,
      clockOffsetMs: Date.parse(challenge.serverNow) - Date.now(),
    };
  } catch (error) {
    throw apiMessage(error, 'This verification session is unavailable. Please sign in again.');
  }
}

export async function verifyEmailCode(otp: string): Promise<PublicUser> {
  try {
    const response = await api.post<unknown>('/auth/verify-email', { otp });
    return z.object({ success: z.literal(true), user: publicUserSchema }).parse(response.data).user;
  } catch (error) {
    throw apiMessage(error, 'We could not verify that code. Please try again.');
  }
}

export async function resendEmailCode() {
  try {
    const response = await api.post<unknown>('/auth/resend-otp');
    const challenge = resendResponseSchema.parse(response.data);
    return {
      ...challenge,
      clockOffsetMs: Date.parse(challenge.serverNow) - Date.now(),
    };
  } catch (error) {
    throw apiMessage(
      error,
      'We could not confirm whether the email provider accepted the message. Check your inbox or refresh the verification page before trying again.',
    );
  }
}

export async function logoutAccount(): Promise<void> {
  try {
    await api.post('/auth/logout');
  } catch (error) {
    if (!axios.isAxiosError(error) || error.response?.status !== 401) {
      throw apiMessage(error, 'We could not end your session. Please try again.');
    }
  }
}
