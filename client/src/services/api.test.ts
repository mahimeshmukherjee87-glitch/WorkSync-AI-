import { AxiosHeaders, type AxiosResponse } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, fetchHealth } from './api';

const healthyResponse = {
  success: true,
  message: 'WorkSync AI API is running',
  database: 'connected',
};

function response(data: unknown, status: number): AxiosResponse<unknown> {
  return {
    data,
    status,
    statusText: 'OK',
    headers: new AxiosHeaders(),
    config: { headers: new AxiosHeaders() },
  };
}

function axiosFailure(status?: number, data?: unknown, code?: string): Error {
  return Object.assign(new Error('request failed'), {
    isAxiosError: true,
    code,
    ...(status === undefined
      ? {}
      : { response: { ...response(data, status), config: { headers: new AxiosHeaders() } } }),
  });
}

afterEach(() => vi.restoreAllMocks());

describe('fetchHealth', () => {
  it('accepts a valid successful HTTP 200 response', async () => {
    vi.spyOn(api, 'get').mockResolvedValueOnce(response(healthyResponse, 200));
    await expect(fetchHealth()).resolves.toEqual(healthyResponse);
  });

  it('accepts a valid HTTP 503 response that reports database unavailability', async () => {
    const unavailable = {
      success: false,
      message: 'Database is currently unavailable',
      database: 'connecting',
    };
    vi.spyOn(api, 'get').mockRejectedValueOnce(axiosFailure(503, unavailable));
    await expect(fetchHealth()).resolves.toEqual(unavailable);
  });

  it('classifies a network failure separately from database failure', async () => {
    vi.spyOn(api, 'get').mockRejectedValueOnce(axiosFailure());
    await expect(fetchHealth()).rejects.toMatchObject({ kind: 'network' });
  });

  it('classifies request timeouts', async () => {
    vi.spyOn(api, 'get').mockRejectedValueOnce(axiosFailure(undefined, undefined, 'ECONNABORTED'));
    await expect(fetchHealth()).rejects.toMatchObject({ kind: 'timeout' });
  });

  it('classifies HTTP 429 regardless of the response body', async () => {
    vi.spyOn(api, 'get').mockRejectedValueOnce(axiosFailure(429, healthyResponse));
    await expect(fetchHealth()).rejects.toMatchObject({ kind: 'rate_limited', status: 429 });
  });

  it('classifies HTTP 500 as a server error instead of accepting its body', async () => {
    vi.spyOn(api, 'get').mockRejectedValueOnce(axiosFailure(500, healthyResponse));
    await expect(fetchHealth()).rejects.toMatchObject({ kind: 'server_error', status: 500 });
  });

  it('rejects malformed and status-inconsistent API responses', async () => {
    vi.spyOn(api, 'get').mockResolvedValueOnce(response({ database: 'connected' }, 200));
    await expect(fetchHealth()).rejects.toMatchObject({ kind: 'invalid_response' });

    vi.spyOn(api, 'get').mockResolvedValueOnce(response(healthyResponse, 503));
    await expect(fetchHealth()).rejects.toMatchObject({ kind: 'invalid_response' });
  });
});
