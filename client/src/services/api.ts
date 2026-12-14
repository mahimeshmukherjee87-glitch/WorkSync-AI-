import axios from 'axios';
import { z } from 'zod';
import { withAuthRefreshLock } from '@/services/refreshCoordinator';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || '/api',
  timeout: 8_000,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

let refreshRequest: Promise<void> | undefined;

api.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    if (!axios.isAxiosError(error) || error.response?.status !== 401 || !error.config) {
      return Promise.reject(error);
    }

    const config = error.config as typeof error.config & { worksyncRetriedAfterRefresh?: boolean };
    const url = config.url ?? '';
    if (
      config.worksyncRetriedAfterRefresh ||
      /\/auth\/(?:login|register|verify-email|resend-otp|refresh|logout|challenge)(?:\?|$)/.test(
        url,
      )
    ) {
      return Promise.reject(error);
    }

    config.worksyncRetriedAfterRefresh = true;
    try {
      refreshRequest ??= withAuthRefreshLock(() =>
        api.post('/auth/refresh').then(() => undefined),
      ).finally(() => {
        refreshRequest = undefined;
      });
      await refreshRequest;
      return await api.request(config);
    } catch {
      return Promise.reject(error);
    }
  },
);

export const healthResponseSchema = z.object({
  success: z.boolean(),
  message: z.string().min(1),
  database: z.enum(['connected', 'connecting', 'disconnected', 'disconnecting', 'unknown']),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
export type HealthFailureKind =
  | 'network'
  | 'timeout'
  | 'rate_limited'
  | 'server_error'
  | 'invalid_response'
  | 'http_error'
  | 'unexpected';

export class HealthRequestError extends Error {
  constructor(
    public readonly kind: HealthFailureKind,
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'HealthRequestError';
  }
}

function validateHealthResponse(data: unknown, status: number): HealthResponse {
  const result = healthResponseSchema.safeParse(data);
  if (!result.success) {
    throw new HealthRequestError(
      'invalid_response',
      'The health API returned an invalid response.',
    );
  }

  const health = result.data;
  if (
    (status === 200 && health.success && health.database === 'connected') ||
    (status === 503 && !health.success && health.database !== 'connected')
  ) {
    return health;
  }

  throw new HealthRequestError('invalid_response', 'The health API returned an invalid response.');
}

export async function fetchHealth(): Promise<HealthResponse> {
  try {
    const response = await api.get<unknown>('/health');
    return validateHealthResponse(response.data, response.status);
  } catch (error) {
    if (error instanceof HealthRequestError) throw error;

    if (!axios.isAxiosError(error)) {
      throw new HealthRequestError('unexpected', 'The health request could not be completed.');
    }

    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
      throw new HealthRequestError('timeout', 'The health request timed out.');
    }

    const status = error.response?.status;
    if (status === 503) return validateHealthResponse(error.response?.data, status);
    if (status === 429) {
      throw new HealthRequestError(
        'rate_limited',
        'The health API is temporarily rate-limited.',
        status,
      );
    }
    if (status !== undefined && status >= 500) {
      throw new HealthRequestError(
        'server_error',
        'The health API returned a server error.',
        status,
      );
    }
    if (status !== undefined) {
      throw new HealthRequestError('http_error', 'The health API request failed.', status);
    }

    throw new HealthRequestError('network', 'The API could not be reached.');
  }
}
