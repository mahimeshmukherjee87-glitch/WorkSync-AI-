import type { WorkspaceRole } from '../models/WorkspaceMember.js';
import { ApiError } from '../utils/ApiError.js';

export type AssignableWorkspaceRole = Exclude<WorkspaceRole, 'OWNER'>;

export function canViewWorkspaceTeam(actorRole: WorkspaceRole): boolean {
  return (
    actorRole === 'OWNER' ||
    actorRole === 'ADMIN' ||
    actorRole === 'MANAGER' ||
    actorRole === 'MEMBER'
  );
}

export function canManageInvitations(actorRole: WorkspaceRole): boolean {
  return actorRole === 'OWNER' || actorRole === 'ADMIN';
}

export function canAssignInvitationRole(
  actorRole: WorkspaceRole,
  targetRole: AssignableWorkspaceRole,
): boolean {
  if (actorRole === 'OWNER') return true;
  return actorRole === 'ADMIN' && (targetRole === 'MANAGER' || targetRole === 'MEMBER');
}

export function canManageMemberRole(actorRole: WorkspaceRole, currentRole: WorkspaceRole): boolean {
  if (currentRole === 'OWNER') return false;
  if (actorRole === 'OWNER') return true;
  return actorRole === 'ADMIN' && (currentRole === 'MANAGER' || currentRole === 'MEMBER');
}

export function canAssignMemberRole(
  actorRole: WorkspaceRole,
  currentRole: WorkspaceRole,
  targetRole: WorkspaceRole,
): boolean {
  if (targetRole === 'OWNER' || !canManageMemberRole(actorRole, currentRole)) return false;
  if (actorRole === 'ADMIN') return targetRole === 'MANAGER' || targetRole === 'MEMBER';
  return actorRole === 'OWNER';
}

export function requireTeamManager(role: WorkspaceRole): void {
  if (!canManageInvitations(role)) {
    throw new ApiError(403, 'You do not have permission to manage this workspace team.');
  }
}
