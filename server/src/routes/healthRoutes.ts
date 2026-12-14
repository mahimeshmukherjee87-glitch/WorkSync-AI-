import { Router } from 'express';
import { getDatabaseStatus, type DatabaseStatus } from '../config/database.js';
import { createHealthController } from '../controllers/healthController.js';

export function createHealthRouter(readStatus: () => DatabaseStatus = getDatabaseStatus): Router {
  const router = Router();
  router.get('/', createHealthController(readStatus));
  return router;
}
