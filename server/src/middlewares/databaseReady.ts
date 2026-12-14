import type { NextFunction, Request, Response } from 'express';
import { getDatabaseStatus, type DatabaseStatus } from '../config/database.js';

export function createDatabaseReadyMiddleware(
  readStatus: () => DatabaseStatus = getDatabaseStatus,
) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    if (readStatus() === 'connected') {
      next();
      return;
    }

    res.status(503).json({
      success: false,
      message: 'Database is currently unavailable',
      code: 'DATABASE_UNAVAILABLE',
    });
  };
}

export const databaseReady = createDatabaseReadyMiddleware();
