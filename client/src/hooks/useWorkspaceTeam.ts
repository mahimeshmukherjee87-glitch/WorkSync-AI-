import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  acceptInvitation,
  createTeamInvitation,
  declineInvitation,
  listTeamInvitations,
  listTeamMembers,
  previewInvitation,
  removeTeamMember,
  resendTeamInvitation,
  revokeTeamInvitation,
  updateTeamMemberRole,
  type AssignableWorkspaceRole,
  type WorkspaceRole,
} from '@/services/teamApi';
import { workspaceKeys } from '@/hooks/useWorkspaces';

export const teamKeys = {
  root: ['workspace-team'] as const,
  members: (userId: string, workspaceId: string, page: number, limit: number) =>
    [...teamKeys.root, userId, workspaceId, 'members', page, limit] as const,
  invitations: (userId: string, workspaceId: string, page: number, limit: number) =>
    [...teamKeys.root, userId, workspaceId, 'invitations', page, limit] as const,
};

export function useTeamMembers(
  userId: string | undefined,
  workspaceId: string | undefined,
  page: number,
  limit = 20,
) {
  return useQuery({
    queryKey: teamKeys.members(userId ?? 'anonymous', workspaceId ?? 'none', page, limit),
    queryFn: () => listTeamMembers(workspaceId!, page, limit),
    enabled: Boolean(userId && workspaceId),
    retry: false,
  });
}

export function useTeamInvitations(
  userId: string | undefined,
  workspaceId: string | undefined,
  enabled: boolean,
  page = 1,
  limit = 20,
) {
  return useQuery({
    queryKey: teamKeys.invitations(userId ?? 'anonymous', workspaceId ?? 'none', page, limit),
    queryFn: () => listTeamInvitations(workspaceId!, page, limit),
    enabled: Boolean(userId && workspaceId && enabled),
    retry: false,
  });
}

function invalidateTeam(
  queryClient: ReturnType<typeof useQueryClient>,
  userId: string,
  workspaceId: string,
) {
  void queryClient.invalidateQueries({
    predicate: (query) =>
      query.queryKey[0] === teamKeys.root[0] &&
      query.queryKey[1] === userId &&
      query.queryKey[2] === workspaceId,
  });
}

export function useCreateTeamInvitation(userId: string, workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { email: string; role: AssignableWorkspaceRole }) =>
      createTeamInvitation(workspaceId, input),
    onSuccess: () => invalidateTeam(queryClient, userId, workspaceId),
    onError: (error) => {
      if (error instanceof Error) invalidateTeam(queryClient, userId, workspaceId);
    },
  });
}

export function useResendTeamInvitation(userId: string, workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: string) => resendTeamInvitation(workspaceId, invitationId),
    onSettled: () => invalidateTeam(queryClient, userId, workspaceId),
  });
}

export function useRevokeTeamInvitation(userId: string, workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (invitationId: string) => revokeTeamInvitation(workspaceId, invitationId),
    onSettled: () => invalidateTeam(queryClient, userId, workspaceId),
  });
}

export function useUpdateTeamMember(userId: string, workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ memberId, role }: { memberId: string; role: WorkspaceRole }) =>
      updateTeamMemberRole(workspaceId, memberId, role),
    onSettled: () => invalidateTeam(queryClient, userId, workspaceId),
  });
}

export function useRemoveTeamMember(userId: string, workspaceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (memberId: string) => removeTeamMember(workspaceId, memberId),
    onSettled: () => invalidateTeam(queryClient, userId, workspaceId),
  });
}

export function useInvitationPreview(token: string | null) {
  return useQuery({
    queryKey: ['invitation-preview', token ?? 'none'],
    queryFn: () => previewInvitation(token!),
    enabled: Boolean(token),
    retry: false,
    staleTime: 0,
  });
}

export function useAcceptInvitation(userId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: acceptInvitation,
    onSuccess: () => {
      if (userId) {
        void queryClient.invalidateQueries({ queryKey: workspaceKeys.lists(userId) });
        void queryClient.invalidateQueries({ queryKey: workspaceKeys.all(userId) });
        void queryClient.invalidateQueries({
          predicate: (query) =>
            query.queryKey[0] === teamKeys.root[0] && query.queryKey[1] === userId,
        });
      }
    },
  });
}

export function useDeclineInvitation() {
  return useMutation({ mutationFn: declineInvitation });
}
