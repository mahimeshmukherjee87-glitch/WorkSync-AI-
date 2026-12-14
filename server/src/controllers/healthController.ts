import type { RequestHandler } from 'express';
import type { DatabaseStatus } from '../config/database.js';

export function createHealthController(readStatus: () => DatabaseStatus): RequestHandler {
  return (_req, res) => {
    const database = readStatus();
    const isHealthy = database === 'connected';
    res.status(isHealthy ? 200 : 503).json({
      success: isHealthy,
      message: isHealthy ? 'WorkSync AI API is running' : 'Database is currently unavailable',
      database,
    });
  };
}
