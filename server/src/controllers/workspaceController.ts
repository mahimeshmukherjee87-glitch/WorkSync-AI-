import type { NextFunction, Request, Response } from 'express';
import type { WorkspaceService } from '../services/workspaceService.js';
import { ApiError } from '../utils/ApiError.js';
import {
  createWorkspaceSchema,
  updateWorkspaceSchema,
  workspacePaginationSchema,
} from '../validation/workspaceSchemas.js';

export function createWorkspaceController(service: WorkspaceService) {
  return {
    create: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const user = req.authenticatedUser;
        if (!user) throw new ApiError(401, 'Authentication required', undefined, 'UNAUTHENTICATED');
        const input = createWorkspaceSchema.parse(req.body);
        const workspace = await service.createWorkspace(input, user.id);
        res.status(201).json({ success: true, workspace });
      } catch (error) {
        next(error);
      }
    },

    list: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const user = req.authenticatedUser;
        if (!user) throw new ApiError(401, 'Authentication required', undefined, 'UNAUTHENTICATED');
        const { page, limit } = workspacePaginationSchema.parse(req.query);
        const result = await service.listWorkspaces(user.id, page, limit);
        res.status(200).json({ success: true, ...result });
      } catch (error) {
        next(error);
      }
    },

    get: (req: Request, res: Response): void => {
      const workspace = req.workspaceAccess;
      if (!workspace) {
        res.status(404).json({
          success: false,
          message: 'Workspace not found',
          code: 'WORKSPACE_NOT_FOUND',
        });
        return;
      }
      res.status(200).json({ success: true, workspace });
    },

    update: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const context = req.workspaceAccess;
        const user = req.authenticatedUser;
        if (!context || !user)
          throw new ApiError(404, 'Workspace not found', undefined, 'WORKSPACE_NOT_FOUND');
        const input = updateWorkspaceSchema.parse(req.body);
        const workspace = await service.updateWorkspace(context.id, input, user.id);
        res.status(200).json({ success: true, workspace });
      } catch (error) {
        next(error);
      }
    },

    remove: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const context = req.workspaceAccess;
        const user = req.authenticatedUser;
        if (!context || !user) {
          throw new ApiError(404, 'Workspace not found', undefined, 'WORKSPACE_NOT_FOUND');
        }
        await service.softDeleteWorkspace(context.id, user.id);
        res.status(200).json({ success: true, message: 'Workspace deleted.' });
      } catch (error) {
        next(error);
      }
    },
  };
}
