import express, { type Request, type Response } from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createApp } from '../app.js';
import { createDatabaseReadyMiddleware } from '../middlewares/databaseReady.js';
import { errorHandler } from '../middlewares/errorHandler.js';
import { ApiError } from '../utils/ApiError.js';

afterEach(() => vi.unstubAllEnvs());

describe('database readiness middleware', () => {
  it('allows requests when the database is connected', async () => {
    const app = express();
    app.get(
      '/database',
      createDatabaseReadyMiddleware(() => 'connected'),
      (_req, res) => {
        res.status(200).json({ success: true });
      },
    );

    const response = await request(app).get('/database');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true });
  });

  it('blocks database-dependent requests with a consistent 503 response', async () => {
    const app = express();
    app.get(
      '/database',
      createDatabaseReadyMiddleware(() => 'connecting'),
      (_req, res) => {
        res.status(200).json({ success: true });
      },
    );

    const response = await request(app).get('/database');
    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      success: false,
      message: 'Database is currently unavailable',
      code: 'DATABASE_UNAVAILABLE',
    });
  });
});

describe('central API errors', () => {
  it('returns a sanitized 404 for unknown routes without echoing query strings', async () => {
    const log = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const response = await request(createApp()).get('/api/missing?token=private-marker');
    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      success: false,
      message: 'Route not found',
      code: 'NOT_FOUND',
    });
    expect(JSON.stringify(response.body)).not.toContain('private-marker');
    expect(log.mock.calls.flat().join(' ')).not.toContain('private-marker');
  });

  it('returns 400 for malformed JSON', async () => {
    const response = await request(createApp())
      .post('/api/example')
      .set('Content-Type', 'application/json')
      .send('{invalid');
    expect(response.status).toBe(400);
    expect(response.body.code).toBe('MALFORMED_JSON');
  });

  it('returns 413 for an oversized request body', async () => {
    const response = await request(createApp())
      .post('/api/example')
      .send({ payload: 'x'.repeat(1_050_000) });
    expect(response.status).toBe(413);
    expect(response.body.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('returns 400 for Zod validation errors without returning submitted values', async () => {
    const app = express();
    app.get('/validation', (_req, res) => {
      z.object({ password: z.string() }).parse({ password: 42 });
      res.sendStatus(204);
    });
    app.use(errorHandler);

    const response = await request(app).get('/validation');
    expect(response.status).toBe(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(JSON.stringify(response.body)).not.toContain('42');
  });

  it('preserves custom API error status, message, code, and development details', async () => {
    const app = express();
    app.get('/custom', () => {
      throw new ApiError(418, 'Custom error', { field: 'name' }, 'CUSTOM_ERROR');
    });
    app.use(errorHandler);

    const response = await request(app).get('/custom');
    expect(response.status).toBe(418);
    expect(response.body).toEqual({
      success: false,
      message: 'Custom error',
      code: 'CUSTOM_ERROR',
      details: { field: 'name' },
    });
  });

  it('maps unexpected errors to a sanitized production 500', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const app = express();
    app.get('/failure', async () => {
      throw new Error('Database failed password=private-marker');
    });
    app.use(errorHandler);

    const response = await request(app).get('/failure');
    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      success: false,
      message: 'Internal server error',
      code: 'INTERNAL_SERVER_ERROR',
    });
    expect(log.mock.calls.flat().join(' ')).not.toContain('private-marker');
  });

  it('passes errors onward if the response headers were already sent', () => {
    const error = new Error('late failure');
    const next = vi.fn();
    errorHandler(error, {} as Request, { headersSent: true } as Response, next);
    expect(next).toHaveBeenCalledWith(error);
  });
});

describe('API rate limiting', () => {
  it('returns a consistent 429 response and exempts the public health endpoint', async () => {
    const app = createApp({ apiRateLimit: 1, readDatabaseStatus: () => 'connected' });
    const firstHealth = await request(app).get('/api/health');
    const secondHealth = await request(app).get('/api/health');
    const firstOther = await request(app).get('/api/missing');
    const limited = await request(app).get('/api/missing');

    expect(firstHealth.status).toBe(200);
    expect(secondHealth.status).toBe(200);
    expect(firstOther.status).toBe(404);
    expect(limited.status).toBe(429);
    expect(limited.body).toEqual({
      success: false,
      message: 'Too many requests. Please try again later.',
      code: 'TOO_MANY_REQUESTS',
    });
  });
});

describe('security headers and CORS', () => {
  it('keeps Helmet headers and allows only configured frontend origins', async () => {
    const app = createApp({
      clientUrl: 'https://allowed.example',
      readDatabaseStatus: () => 'connected',
    });
    const allowed = await request(app).get('/api/health').set('Origin', 'https://allowed.example');
    const rejected = await request(app)
      .get('/api/health')
      .set('Origin', 'https://unlisted.example');

    expect(allowed.header['access-control-allow-origin']).toBe('https://allowed.example');
    expect(rejected.header['access-control-allow-origin']).toBeUndefined();
    expect(allowed.header['content-security-policy']).toBeDefined();
    expect(allowed.header['x-content-type-options']).toBe('nosniff');
  });
});
