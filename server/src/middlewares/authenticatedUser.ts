import type { NextFunction, Request, Response } from 'express';
import { authService, type PublicUser } from '../services/authService.js';
import { ApiError } from '../utils/ApiError.js';
import { getAuthCookieNames } from '../utils/authCookies.js';

declare module 'express-serve-static-core' {
  interface Request {
    authenticatedUser?: PublicUser;
  }
}

interface AuthenticationMiddlewareOptions {
  authenticate?: (accessToken: string) => Promise<PublicUser>;
  accessCookieName?: string;
}

export function createAuthenticatedUserMiddleware(options: AuthenticationMiddlewareOptions = {}) {
  const authenticate = options.authenticate ?? ((token: string) => authService.authenticate(token));
  const accessCookieName =
    options.accessCookieName ?? getAuthCookieNames(process.env.NODE_ENV === 'production').access;

  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const accessToken = req.cookies?.[accessCookieName];
      if (typeof accessToken !== 'string' || accessToken.length === 0) {
        throw new ApiError(401, 'Authentication required', undefined, 'UNAUTHENTICATED');
      }
      const user = await authenticate(accessToken);
      if (!user.isEmailVerified) {
        throw new ApiError(401, 'Authentication required', undefined, 'UNAUTHENTICATED');
      }
      req.authenticatedUser = user;
      next();
    } catch (error) {
      next(error);
    }
  };
}
