import { Types } from 'mongoose';
import type { NextFunction, Request, Response } from 'express';
import { Workspace } from '../models/Workspace.js';
import { WORKSPACE_ROLES, WorkspaceMember, type WorkspaceRole } from '../models/WorkspaceMember.js';
import { ApiError } from '../utils/ApiError.js';
import { workspaceIdSchema } from '../validation/workspaceSchemas.js';

export interface WorkspaceAccessContext {
  id: string;
  name: string;
  slug: string;
  description: string;
  ownerId: string;
  createdAt: Date;
  updatedAt: Date;
  role: WorkspaceRole;
}

declare module 'express-serve-static-core' {
  interface Request {
    workspaceAccess?: WorkspaceAccessContext;
  }
}

export const WORKSPACE_ROLE_PERMISSIONS = {
  VIEW: ['OWNER', 'ADMIN', 'MANAGER', 'MEMBER'],
  UPDATE: ['OWNER', 'ADMIN'],
  DELETE: ['OWNER'],
  VIEW_TEAM: ['OWNER', 'ADMIN', 'MANAGER', 'MEMBER'],
  MANAGE_TEAM: ['OWNER', 'ADMIN'],
} as const satisfies Record<string, readonly WorkspaceRole[]>;

export function requireWorkspaceMembership(req: Request, res: Response, next: NextFunction): void {
  void resolveMembership(req, res, next);
}

async function resolveMembership(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.authenticatedUser;
    if (!user) throw new ApiError(401, 'Authentication required', undefined, 'UNAUTHENTICATED');

    const workspaceId = workspaceIdSchema.parse(req.params.workspaceId);
    const workspaceObjectId = new Types.ObjectId(workspaceId);
    const userObjectId = new Types.ObjectId(user.id);
    const workspace = await Workspace.findOne({ _id: workspaceObjectId, status: 'ACTIVE' })
      .select('name slug description ownerId createdAt updatedAt')
      .lean();
    if (!workspace) {
      throw new ApiError(404, 'Workspace not found', undefined, 'WORKSPACE_NOT_FOUND');
    }

    const activeOwnerMembership = await WorkspaceMember.findOne({
      workspaceId: workspaceObjectId,
      userId: workspace.ownerId,
      role: 'OWNER',
      status: 'ACTIVE',
    })
      .select('_id')
      .lean();
    if (!activeOwnerMembership) {
      console.warn('Workspace ownership invariant failed; access was denied.');
      throw new ApiError(
        503,
        'Workspace ownership information is inconsistent.',
        undefined,
        'WORKSPACE_OWNERSHIP_INCONSISTENT',
      );
    }

    const membership = await WorkspaceMember.findOne({
      workspaceId: workspaceObjectId,
      userId: userObjectId,
      status: 'ACTIVE',
    })
      .select('role')
      .lean();
    if (!membership) {
      throw new ApiError(404, 'Workspace not found', undefined, 'WORKSPACE_NOT_FOUND');
    }

    const roleValue = membership.role;
    if (!WORKSPACE_ROLES.includes(roleValue as WorkspaceRole)) {
      throw new ApiError(403, 'Workspace access is unavailable', undefined, 'WORKSPACE_FORBIDDEN');
    }
    const role = roleValue as WorkspaceRole;
    if (role === 'OWNER' && String(workspace.ownerId) !== user.id) {
      throw new ApiError(403, 'Workspace access is unavailable', undefined, 'WORKSPACE_FORBIDDEN');
    }
    req.workspaceAccess = {
      id: String(workspace._id),
      name: workspace.name,
      slug: workspace.slug,
      description: workspace.description,
      ownerId: String(workspace.ownerId),
      createdAt: workspace.createdAt,
      updatedAt: workspace.updatedAt,
      role,
    };
    next();
  } catch (error) {
    next(error);
  }
}

export function requireWorkspacePermission(permission: keyof typeof WORKSPACE_ROLE_PERMISSIONS) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const context = req.workspaceAccess;
    if (!context) {
      next(new ApiError(404, 'Workspace not found', undefined, 'WORKSPACE_NOT_FOUND'));
      return;
    }
    if (!WORKSPACE_ROLE_PERMISSIONS[permission].some((role) => role === context.role)) {
      next(
        new ApiError(
          403,
          'You do not have permission to perform this action.',
          undefined,
          'WORKSPACE_FORBIDDEN',
        ),
      );
      return;
    }
    next();
  };
}
