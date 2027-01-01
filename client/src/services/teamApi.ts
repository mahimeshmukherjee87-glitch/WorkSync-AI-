import axios from 'axios';
import { z } from 'zod';
import { api } from '@/services/api';
import { workspaceRoleSchema } from '@/services/workspaceApi';

export const assignableWorkspaceRoleSchema = z.enum(['ADMIN', 'MANAGER', 'MEMBER']);
export type AssignableWorkspaceRole = z.infer<typeof assignableWorkspaceRoleSchema>;
export type WorkspaceRole = z.infer<typeof workspaceRoleSchema>;

const paginationSchema = z.object({
  page: z.number().int().positive(),
  limit: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
});

export const teamMemberSchema = z.object({
  id: z.string().min(1),
  userId: z.string().min(1),
  name: z.string(),
  email: z.email(),
  avatar: z.string().nullable(),
  role: workspaceRoleSchema,
  joinedAt: z.string().datetime(),
});
export type TeamMember = z.infer<typeof teamMemberSchema>;

export const teamInvitationSchema = z.object({
  id: z.string().min(1),
  workspaceId: z.string().min(1),
  email: z.email(),
  invitedBy: z.object({ id: z.string().min(1), name: z.string() }),
  role: assignableWorkspaceRoleSchema,
  status: z.enum(['PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'REVOKED']),
  deliveryStatus: z.enum(['PENDING', 'SENT', 'FAILED']),
  deliveryErrorCode: z.enum(['EMAIL_DELIVERY_FAILED']).nullable(),
  expiresAt: z.string().datetime(),
  sentAt: z.string().datetime().nullable(),
  acceptedAt: z.string().datetime().nullable(),
  declinedAt: z.string().datetime().nullable(),
  revokedAt: z.string().datetime().nullable(),
  resendCount: z.number().int().nonnegative(),
  lastResentAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
});
export type TeamInvitation = z.infer<typeof teamInvitationSchema>;

export const invitationPreviewSchema = z.object({
  status: teamInvitationSchema.shape.status,
  workspaceId: z.string().min(1),
  workspaceName: z.string(),
  workspaceAvailable: z.boolean(),
  email: z.email(),
  emailHint: z.string(),
  role: assignableWorkspaceRoleSchema,
  inviterName: z.string(),
  expiresAt: z.string().datetime(),
});
export type InvitationPreview = z.infer<typeof invitationPreviewSchema>;

const membersResponseSchema = z.object({
  success: z.literal(true),
  members: z.array(teamMemberSchema),
  pagination: paginationSchema,
});
const invitationsResponseSchema = z.object({
  success: z.literal(true),
  invitations: z.array(teamInvitationSchema),
  pagination: paginationSchema,
});
const invitationResponseSchema = z.object({
  success: z.literal(true),
  invitation: teamInvitationSchema,
});
const memberResponseSchema = z.object({ success: z.literal(true), member: teamMemberSchema });
const previewResponseSchema = z.object({
  success: z.literal(true),
  invitation: invitationPreviewSchema,
});
const acceptedResponseSchema = z.object({
  success: z.literal(true),
  workspaceId: z.string().min(1),
  workspaceName: z.string(),
});
const successResponseSchema = z.object({ success: z.literal(true) });

export type TeamPage<T> = {
  items: T[];
  pagination: z.infer<typeof paginationSchema>;
};

export class TeamRequestError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly code?: string,
  ) {
    super(message);
    this.name = 'TeamRequestError';
  }
}

function requestError(error: unknown, fallback: string): TeamRequestError {
  if (axios.isAxiosError(error)) {
    const body = error.response?.data as { message?: unknown; code?: unknown } | undefined;
    return new TeamRequestError(
      typeof body?.message === 'string' ? body.message : fallback,
      error.response?.status,
      typeof body?.code === 'string' ? body.code : undefined,
    );
  }
  if (error instanceof z.ZodError) {
    return new TeamRequestError('The team service returned an unexpected response.');
  }
  return new TeamRequestError(fallback);
}

export async function listTeamMembers(
  workspaceId: string,
  page = 1,
  limit = 20,
): Promise<TeamPage<TeamMember>> {
  try {
    const response = await api.get<unknown>(
      `/workspaces/${encodeURIComponent(workspaceId)}/members`,
      { params: { page, limit } },
    );
    const result = membersResponseSchema.parse(response.data);
    return { items: result.members, pagination: result.pagination };
  } catch (error) {
    throw requestError(error, 'Workspace members could not be loaded.');
  }
}

export async function listTeamInvitations(
  workspaceId: string,
  page = 1,
  limit = 20,
): Promise<TeamPage<TeamInvitation>> {
  try {
    const response = await api.get<unknown>(
      `/workspaces/${encodeURIComponent(workspaceId)}/invitations`,
      { params: { page, limit } },
    );
    const result = invitationsResponseSchema.parse(response.data);
    return { items: result.invitations, pagination: result.pagination };
  } catch (error) {
    throw requestError(error, 'Workspace invitations could not be loaded.');
  }
}

export async function createTeamInvitation(
  workspaceId: string,
  input: { email: string; role: AssignableWorkspaceRole },
): Promise<TeamInvitation> {
  try {
    const response = await api.post<unknown>(
      `/workspaces/${encodeURIComponent(workspaceId)}/invitations`,
      input,
    );
    return invitationResponseSchema.parse(response.data).invitation;
  } catch (error) {
    throw requestError(error, 'The invitation could not be created.');
  }
}

export async function resendTeamInvitation(
  workspaceId: string,
  invitationId: string,
): Promise<TeamInvitation> {
  try {
    const response = await api.post<unknown>(
      `/workspaces/${encodeURIComponent(workspaceId)}/invitations/${encodeURIComponent(invitationId)}/resend`,
    );
    return invitationResponseSchema.parse(response.data).invitation;
  } catch (error) {
    throw requestError(error, 'The invitation could not be resent.');
  }
}

export async function revokeTeamInvitation(
  workspaceId: string,
  invitationId: string,
): Promise<void> {
  try {
    successResponseSchema.parse(
      (
        await api.delete<unknown>(
          `/workspaces/${encodeURIComponent(workspaceId)}/invitations/${encodeURIComponent(invitationId)}`,
        )
      ).data,
    );
  } catch (error) {
    throw requestError(error, 'The invitation could not be revoked.');
  }
}

export async function updateTeamMemberRole(
  workspaceId: string,
  memberId: string,
  role: WorkspaceRole,
): Promise<TeamMember> {
  try {
    const response = await api.patch<unknown>(
      `/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(memberId)}`,
      { role },
    );
    return memberResponseSchema.parse(response.data).member;
  } catch (error) {
    throw requestError(error, 'The member role could not be updated.');
  }
}

export async function removeTeamMember(workspaceId: string, memberId: string): Promise<void> {
  try {
    successResponseSchema.parse(
      (
        await api.delete<unknown>(
          `/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(memberId)}`,
        )
      ).data,
    );
  } catch (error) {
    throw requestError(error, 'The member could not be removed.');
  }
}

export async function previewInvitation(token: string): Promise<InvitationPreview> {
  try {
    const response = await api.post<unknown>('/invitations/preview', { token });
    return previewResponseSchema.parse(response.data).invitation;
  } catch (error) {
    throw requestError(error, 'This invitation link could not be verified.');
  }
}

export async function acceptInvitation(
  token: string,
): Promise<{ workspaceId: string; workspaceName: string }> {
  try {
    return acceptedResponseSchema.parse(
      (await api.post<unknown>('/invitations/accept', { token })).data,
    );
  } catch (error) {
    throw requestError(error, 'This invitation could not be accepted.');
  }
}

export async function declineInvitation(token: string): Promise<void> {
  try {
    successResponseSchema.parse((await api.post<unknown>('/invitations/decline', { token })).data);
  } catch (error) {
    throw requestError(error, 'This invitation could not be declined.');
  }
}
