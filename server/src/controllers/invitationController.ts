import type { NextFunction, Request, Response } from 'express';
import type { WorkspaceTeamService } from '../services/workspaceTeamService.js';
import { ApiError } from '../utils/ApiError.js';
import { invitationTokenSchema } from '../validation/workspaceSchemas.js';

export function createInvitationController(service: WorkspaceTeamService) {
  return {
    preview: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const { token } = invitationTokenSchema.parse(req.body);
        const invitation = await service.previewInvitation(token);
        res.status(200).json({ success: true, invitation });
      } catch (error) {
        next(error);
      }
    },

    accept: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const user = req.authenticatedUser;
        if (!user)
          throw new ApiError(401, 'Authentication required.', undefined, 'UNAUTHENTICATED');
        const { token } = invitationTokenSchema.parse(req.body);
        const result = await service.acceptInvitation(token, user);
        res.status(200).json({ success: true, ...result });
      } catch (error) {
        next(error);
      }
    },

    decline: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const user = req.authenticatedUser;
        if (!user)
          throw new ApiError(401, 'Authentication required.', undefined, 'UNAUTHENTICATED');
        const { token } = invitationTokenSchema.parse(req.body);
        await service.declineInvitation(token, user);
        res.status(200).json({ success: true, message: 'Invitation declined.' });
      } catch (error) {
        next(error);
      }
    },
  };
}
