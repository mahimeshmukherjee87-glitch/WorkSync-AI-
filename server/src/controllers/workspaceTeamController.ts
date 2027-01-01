import type { NextFunction, Request, Response } from 'express';
import type { WorkspaceTeamService } from '../services/workspaceTeamService.js';
import { ApiError } from '../utils/ApiError.js';
import {
  invitationCreateSchema,
  invitationIdSchema,
  updateWorkspaceMemberSchema,
  workspaceMemberIdSchema,
  workspacePaginationSchema,
  workspaceIdSchema,
} from '../validation/workspaceSchemas.js';

export function createWorkspaceTeamController(service: WorkspaceTeamService) {
  return {
    listMembers: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const user = req.authenticatedUser;
        const workspaceId = workspaceIdSchema.parse(req.params.workspaceId);
        if (!user)
          throw new ApiError(401, 'Authentication required.', undefined, 'UNAUTHENTICATED');
        const { page, limit } = workspacePaginationSchema.parse(req.query);
        const result = await service.listMembers(workspaceId, user.id, page, limit);
        res
          .status(200)
          .json({ success: true, members: result.items, pagination: result.pagination });
      } catch (error) {
        next(error);
      }
    },

    listInvitations: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const user = req.authenticatedUser;
        const workspaceId = workspaceIdSchema.parse(req.params.workspaceId);
        if (!user)
          throw new ApiError(401, 'Authentication required.', undefined, 'UNAUTHENTICATED');
        const { page, limit } = workspacePaginationSchema.parse(req.query);
        const result = await service.listInvitations(workspaceId, user.id, page, limit);
        res
          .status(200)
          .json({ success: true, invitations: result.items, pagination: result.pagination });
      } catch (error) {
        next(error);
      }
    },

    createInvitation: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const user = req.authenticatedUser;
        const workspaceId = workspaceIdSchema.parse(req.params.workspaceId);
        if (!user)
          throw new ApiError(401, 'Authentication required.', undefined, 'UNAUTHENTICATED');
        const input = invitationCreateSchema.parse(req.body);
        const invitation = await service.createInvitation(
          workspaceId,
          user.id,
          input.email,
          input.role,
        );
        res.status(201).json({ success: true, invitation });
      } catch (error) {
        next(error);
      }
    },

    resendInvitation: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const user = req.authenticatedUser;
        const workspaceId = workspaceIdSchema.parse(req.params.workspaceId);
        const invitationId = invitationIdSchema.parse(req.params.invitationId);
        if (!user)
          throw new ApiError(401, 'Authentication required.', undefined, 'UNAUTHENTICATED');
        const invitation = await service.resendInvitation(workspaceId, user.id, invitationId);
        res.status(200).json({ success: true, invitation });
      } catch (error) {
        next(error);
      }
    },

    revokeInvitation: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const user = req.authenticatedUser;
        const workspaceId = workspaceIdSchema.parse(req.params.workspaceId);
        const invitationId = invitationIdSchema.parse(req.params.invitationId);
        if (!user)
          throw new ApiError(401, 'Authentication required.', undefined, 'UNAUTHENTICATED');
        await service.revokeInvitation(workspaceId, user.id, invitationId);
        res.status(200).json({ success: true, message: 'Invitation revoked.' });
      } catch (error) {
        next(error);
      }
    },

    updateMemberRole: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const user = req.authenticatedUser;
        const workspaceId = workspaceIdSchema.parse(req.params.workspaceId);
        const memberId = workspaceMemberIdSchema.parse(req.params.memberId);
        if (!user)
          throw new ApiError(401, 'Authentication required.', undefined, 'UNAUTHENTICATED');
        const input = updateWorkspaceMemberSchema.parse(req.body);
        const member = await service.updateMemberRole(workspaceId, user.id, memberId, input.role);
        res.status(200).json({ success: true, member });
      } catch (error) {
        next(error);
      }
    },

    removeMember: async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const user = req.authenticatedUser;
        const workspaceId = workspaceIdSchema.parse(req.params.workspaceId);
        const memberId = workspaceMemberIdSchema.parse(req.params.memberId);
        if (!user)
          throw new ApiError(401, 'Authentication required.', undefined, 'UNAUTHENTICATED');
        await service.removeMember(workspaceId, user.id, memberId);
        res.status(200).json({ success: true, message: 'Workspace member removed.' });
      } catch (error) {
        next(error);
      }
    },
  };
}
