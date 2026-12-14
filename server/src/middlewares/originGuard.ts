import type { NextFunction, Request, Response } from 'express';

export function createOriginGuard(allowedOrigins: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const origin = req.get('origin');
    const fetchSite = req.get('sec-fetch-site');
    if ((origin && !allowedOrigins.includes(origin)) || fetchSite === 'cross-site') {
      res.status(403).json({
        success: false,
        message: 'This request origin is not allowed.',
        code: 'ORIGIN_NOT_ALLOWED',
      });
      return;
    }
    next();
  };
}
