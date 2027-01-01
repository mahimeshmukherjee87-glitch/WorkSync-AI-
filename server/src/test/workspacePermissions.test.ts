import { describe, expect, it } from 'vitest';
import {
  canAssignInvitationRole,
  canAssignMemberRole,
  canManageInvitations,
  canManageMemberRole,
  canViewWorkspaceTeam,
} from '../services/workspacePermissions.js';

describe('workspace team role permissions', () => {
  it.each(['OWNER', 'ADMIN', 'MANAGER', 'MEMBER'] as const)(
    '%s can view active workspace team members',
    (role) => expect(canViewWorkspaceTeam(role)).toBe(true),
  );

  it('limits invitation visibility and assignment to the server role contract', () => {
    expect(canManageInvitations('OWNER')).toBe(true);
    expect(canManageInvitations('ADMIN')).toBe(true);
    expect(canManageInvitations('MANAGER')).toBe(false);
    expect(canManageInvitations('MEMBER')).toBe(false);
    expect(canAssignInvitationRole('OWNER', 'ADMIN')).toBe(true);
    expect(canAssignInvitationRole('OWNER', 'MANAGER')).toBe(true);
    expect(canAssignInvitationRole('ADMIN', 'MANAGER')).toBe(true);
    expect(canAssignInvitationRole('ADMIN', 'MEMBER')).toBe(true);
    expect(canAssignInvitationRole('ADMIN', 'ADMIN')).toBe(false);
    expect(canAssignInvitationRole('MANAGER', 'MEMBER')).toBe(false);
  });

  it('protects owners and limits administrator member management', () => {
    expect(canManageMemberRole('OWNER', 'ADMIN')).toBe(true);
    expect(canManageMemberRole('OWNER', 'OWNER')).toBe(false);
    expect(canManageMemberRole('ADMIN', 'MANAGER')).toBe(true);
    expect(canManageMemberRole('ADMIN', 'MEMBER')).toBe(true);
    expect(canManageMemberRole('ADMIN', 'ADMIN')).toBe(false);
    expect(canManageMemberRole('MANAGER', 'MEMBER')).toBe(false);

    expect(canAssignMemberRole('OWNER', 'ADMIN', 'MANAGER')).toBe(true);
    expect(canAssignMemberRole('OWNER', 'MEMBER', 'ADMIN')).toBe(true);
    expect(canAssignMemberRole('OWNER', 'MEMBER', 'OWNER')).toBe(false);
    expect(canAssignMemberRole('ADMIN', 'MANAGER', 'MEMBER')).toBe(true);
    expect(canAssignMemberRole('ADMIN', 'MEMBER', 'ADMIN')).toBe(false);
    expect(canAssignMemberRole('ADMIN', 'ADMIN', 'MEMBER')).toBe(false);
  });
});
