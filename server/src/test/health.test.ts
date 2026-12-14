import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';

describe('GET /api/health', () => {
  it('reports a healthy API and connected database', async () => {
    const app = createApp({ readDatabaseStatus: () => 'connected' });
    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      success: true,
      message: 'WorkSync AI API is running',
      database: 'connected',
    });
  });

  it.each(['disconnected', 'connecting', 'disconnecting', 'unknown'] as const)(
    'returns 503 with the actual %s state',
    async (database) => {
      const app = createApp({ readDatabaseStatus: () => database });
      const response = await request(app).get('/api/health');

      expect(response.status).toBe(503);
      expect(response.body).toEqual({
        success: false,
        message: 'Database is currently unavailable',
        database,
      });
    },
  );
});
