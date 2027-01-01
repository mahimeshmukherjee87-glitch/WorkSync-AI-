import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { getServerConfig } from '../config/env.js';
import { getDatabaseStatus, type DatabaseStatus } from '../config/database.js';
import { createWorkspaceController } from '../controllers/workspaceController.js';
import { createWorkspaceTeamController } from '../controllers/workspaceTeamController.js';
import { createAuthenticatedUserMiddleware } from '../middlewares/authenticatedUser.js';
import { createDatabaseReadyMiddleware } from '../middlewares/databaseReady.js';
import { createOriginGuard } from '../middlewares/originGuard.js';
import {
  requireWorkspaceMembership,
  requireWorkspacePermission,
} from '../middlewares/workspaceAuthorization.js';
import { workspaceService, type WorkspaceService } from '../services/workspaceService.js';
import {
  workspaceTeamService,
  type WorkspaceTeamService,
} from '../services/workspaceTeamService.js';
import {
  createInvitationIndexReadinessMiddleware,
  verifyInvitationIndexes,
} from '../services/invitationIndexReadiness.js';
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
  ensureInvitationIndexes?: () => Promise<void>;
  teamService?: WorkspaceTeamService;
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
  const teamController = createWorkspaceTeamController(options.teamService ?? workspaceTeamService);
  const invitationIndexes = createInvitationIndexReadinessMiddleware(
    options.ensureInvitationIndexes ?? verifyInvitationIndexes,
  );
  const teamLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 12,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) =>
      res.status(429).json({
        success: false,
        message: 'Too many team management requests. Please try again later.',
        code: 'TOO_MANY_REQUESTS',
      }),
  });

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

  router.get(
    '/:workspaceId/members',
    requireWorkspaceMembership,
    requireWorkspacePermission('VIEW_TEAM'),
    teamController.listMembers,
  );
  router.get(
    '/:workspaceId/invitations',
    requireWorkspaceMembership,
    requireWorkspacePermission('MANAGE_TEAM'),
    invitationIndexes,
    teamController.listInvitations,
  );
  router.post(
    '/:workspaceId/invitations',
    createOriginGuard(allowedOrigins),
    teamLimit,
    requireWorkspaceMembership,
    requireWorkspacePermission('MANAGE_TEAM'),
    invitationIndexes,
    teamController.createInvitation,
  );
  router.post(
    '/:workspaceId/invitations/:invitationId/resend',
    createOriginGuard(allowedOrigins),
    teamLimit,
    requireWorkspaceMembership,
    requireWorkspacePermission('MANAGE_TEAM'),
    invitationIndexes,
    teamController.resendInvitation,
  );
  router.delete(
    '/:workspaceId/invitations/:invitationId',
    createOriginGuard(allowedOrigins),
    teamLimit,
    requireWorkspaceMembership,
    requireWorkspacePermission('MANAGE_TEAM'),
    invitationIndexes,
    teamController.revokeInvitation,
  );
  router.patch(
    '/:workspaceId/members/:memberId',
    createOriginGuard(allowedOrigins),
    teamLimit,
    requireWorkspaceMembership,
    requireWorkspacePermission('MANAGE_TEAM'),
    teamController.updateMemberRole,
  );
  router.delete(
    '/:workspaceId/members/:memberId',
    createOriginGuard(allowedOrigins),
    teamLimit,
    requireWorkspaceMembership,
    requireWorkspacePermission('MANAGE_TEAM'),
    teamController.removeMember,
  );

  return router;
}
