import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { createHealthRouter } from './routes/healthRoutes.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createWorkspaceRouter } from './routes/workspaceRoutes.js';
import { createInvitationRouter } from './routes/invitationRoutes.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { notFound } from './middlewares/notFound.js';
import { requestLogger } from './middlewares/requestLogger.js';
import type { DatabaseStatus } from './config/database.js';
import type { PublicUser } from './services/authService.js';
import type { WorkspaceTeamService } from './services/workspaceTeamService.js';

interface AppOptions {
  clientUrl?: string;
  nodeEnv?: string;
  apiRateLimit?: number;
  readDatabaseStatus?: () => DatabaseStatus;
  ensureWorkspaceIndexes?: () => Promise<void>;
  ensureInvitationIndexes?: () => Promise<void>;
  authenticate?: (accessToken: string) => Promise<PublicUser>;
  teamService?: WorkspaceTeamService;
}

export function createApp(options: AppOptions = {}): Express {
  const app = express();
  const allowedOrigins = (options.clientUrl ?? process.env.CLIENT_URL ?? 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: allowedOrigins, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(requestLogger);

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: options.apiRateLimit ?? 120,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: (req) => req.path === '/health',
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        message: 'Too many requests. Please try again later.',
        code: 'TOO_MANY_REQUESTS',
      });
    },
  });

  app.use('/api', apiLimiter);
  app.use('/api/health', createHealthRouter(options.readDatabaseStatus));
  app.use(
    '/api/auth',
    createAuthRouter({
      clientUrl: options.clientUrl,
      nodeEnv: options.nodeEnv,
      readDatabaseStatus: options.readDatabaseStatus,
    }),
  );
  app.use(
    '/api/workspaces',
    createWorkspaceRouter({
      clientUrl: options.clientUrl,
      nodeEnv: options.nodeEnv,
      readDatabaseStatus: options.readDatabaseStatus,
      ensureWorkspaceIndexes: options.ensureWorkspaceIndexes,
      ensureInvitationIndexes: options.ensureInvitationIndexes,
      authenticate: options.authenticate,
      teamService: options.teamService,
    }),
  );
  app.use(
    '/api/invitations',
    createInvitationRouter({
      clientUrl: options.clientUrl,
      nodeEnv: options.nodeEnv,
      readDatabaseStatus: options.readDatabaseStatus,
      ensureInvitationIndexes: options.ensureInvitationIndexes,
      authenticate: options.authenticate,
      teamService: options.teamService,
    }),
  );
  app.use(notFound);
  app.use(errorHandler);

  return app;
}
