import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { getServerConfig } from '../config/env.js';
import { getDatabaseStatus, type DatabaseStatus } from '../config/database.js';
import { createWorkspaceController } from '../controllers/workspaceController.js';
import { createAuthenticatedUserMiddleware } from '../middlewares/authenticatedUser.js';
import { createDatabaseReadyMiddleware } from '../middlewares/databaseReady.js';
import { createOriginGuard } from '../middlewares/originGuard.js';
import {
  requireWorkspaceMembership,
  requireWorkspacePermission,
} from '../middlewares/workspaceAuthorization.js';
import { workspaceService, type WorkspaceService } from '../services/workspaceService.js';
import {
  createWorkspaceIndexReadinessMiddleware,
  verifyWorkspaceIndexes,
} from '../services/workspaceIndexReadiness.js';
import type { PublicUser } from '../services/authService.js';
import { getAuthCookieNames } from '../utils/authCookies.js';

interface WorkspaceRouterOptions {
  service?: WorkspaceService;
  authenticate?: (accessToken: string) => Promise<PublicUser>;
  readDatabaseStatus?: () => DatabaseStatus;
  clientUrl?: string;
  nodeEnv?: string;
  ensureWorkspaceIndexes?: () => Promise<void>;
}

export function createWorkspaceRouter(options: WorkspaceRouterOptions = {}): Router {
  const router = Router();
  const config = getServerConfig();
  const production = (options.nodeEnv ?? config.NODE_ENV) === 'production';
  const names = getAuthCookieNames(production);
  const allowedOrigins = (options.clientUrl ?? config.CLIENT_URL)
    .split(',')
    .map((origin) => origin.trim());
  const requireAuthenticatedUser = createAuthenticatedUserMiddleware({
    authenticate: options.authenticate,
    accessCookieName: names.access,
  });
  const controller = createWorkspaceController(options.service ?? workspaceService);

  router.use(createDatabaseReadyMiddleware(options.readDatabaseStatus ?? getDatabaseStatus));
  router.use(requireAuthenticatedUser);
  router.use(
    createWorkspaceIndexReadinessMiddleware(
      options.ensureWorkspaceIndexes ?? verifyWorkspaceIndexes,
    ),
  );

  router.post(
    '/',
    createOriginGuard(allowedOrigins),
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 20,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      handler: (_req, res) =>
        res.status(429).json({
          success: false,
          message: 'Too many workspace creation requests. Please try again later.',
          code: 'TOO_MANY_REQUESTS',
        }),
    }),
    controller.create,
  );
  router.get('/', controller.list);
  router.get(
    '/:workspaceId',
    requireWorkspaceMembership,
    requireWorkspacePermission('VIEW'),
    controller.get,
  );
  router.patch(
    '/:workspaceId',
    createOriginGuard(allowedOrigins),
    requireWorkspaceMembership,
    requireWorkspacePermission('UPDATE'),
    controller.update,
  );
  router.delete(
    '/:workspaceId',
    createOriginGuard(allowedOrigins),
    requireWorkspaceMembership,
    requireWorkspacePermission('DELETE'),
    controller.remove,
  );

  return router;
}
