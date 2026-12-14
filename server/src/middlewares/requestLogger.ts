import type { NextFunction, Request, Response } from 'express';

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const startedAt = performance.now();
  res.on('finish', () => {
    const elapsed = Math.round(performance.now() - startedAt);
    console.info(`${req.method} ${req.path} ${res.statusCode} ${elapsed}ms`);
  });
  next();
}
