import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { getServerConfig } from '../config/env.js';
import { getDatabaseStatus, type DatabaseStatus } from '../config/database.js';
import { createInvitationController } from '../controllers/invitationController.js';
import { createAuthenticatedUserMiddleware } from '../middlewares/authenticatedUser.js';
import { createDatabaseReadyMiddleware } from '../middlewares/databaseReady.js';
import { createOriginGuard } from '../middlewares/originGuard.js';
import {
  createInvitationIndexReadinessMiddleware,
  verifyInvitationIndexes,
} from '../services/invitationIndexReadiness.js';
import {
  workspaceTeamService,
  type WorkspaceTeamService,
} from '../services/workspaceTeamService.js';
import type { PublicUser } from '../services/authService.js';
import { getAuthCookieNames } from '../utils/authCookies.js';

interface InvitationRouterOptions {
  authenticate?: (accessToken: string) => Promise<PublicUser>;
  readDatabaseStatus?: () => DatabaseStatus;
  clientUrl?: string;
  nodeEnv?: string;
  ensureInvitationIndexes?: () => Promise<void>;
  teamService?: WorkspaceTeamService;
}

export function createInvitationRouter(options: InvitationRouterOptions = {}): Router {
  const router = Router();
  const config = getServerConfig();
  const production = (options.nodeEnv ?? config.NODE_ENV) === 'production';
  const names = getAuthCookieNames(production);
  const allowedOrigins = (options.clientUrl ?? config.CLIENT_URL)
    .split(',')
    .map((origin) => origin.trim());
  const authenticate = createAuthenticatedUserMiddleware({
    authenticate: options.authenticate,
    accessCookieName: names.access,
  });
  const controller = createInvitationController(options.teamService ?? workspaceTeamService);
  const limit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) =>
      res.status(429).json({
        success: false,
        message: 'Too many invitation requests. Please try again later.',
        code: 'TOO_MANY_REQUESTS',
      }),
  });

  router.use(createDatabaseReadyMiddleware(options.readDatabaseStatus ?? getDatabaseStatus));
  router.use(
    createInvitationIndexReadinessMiddleware(
      options.ensureInvitationIndexes ?? verifyInvitationIndexes,
    ),
  );
  router.post('/preview', limit, controller.preview);
  router.post('/accept', createOriginGuard(allowedOrigins), limit, authenticate, controller.accept);
  router.post(
    '/decline',
    createOriginGuard(allowedOrigins),
    limit,
    authenticate,
    controller.decline,
  );
  return router;
}
