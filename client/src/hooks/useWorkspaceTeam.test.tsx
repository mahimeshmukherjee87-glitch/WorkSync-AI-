import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useAcceptInvitation, useInvitationPreview } from '@/hooks/useWorkspaceTeam';
import {
  clearInvitationContinuation,
  setInvitationContinuation,
} from '@/services/invitationContinuation';

const mocks = vi.hoisted(() => ({ preview: vi.fn(), accept: vi.fn() }));

vi.mock('@/services/teamApi', () => ({
  acceptInvitation: mocks.accept,
  createTeamInvitation: vi.fn(),
  declineInvitation: vi.fn(),
  listTeamInvitations: vi.fn(),
  listTeamMembers: vi.fn(),
  previewInvitation: mocks.preview,
  removeTeamMember: vi.fn(),
  resendTeamInvitation: vi.fn(),
  revokeTeamInvitation: vi.fn(),
  updateTeamMemberRole: vi.fn(),
}));

function createWrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

beforeEach(() => {
  clearInvitationContinuation();
  mocks.preview.mockReset().mockResolvedValue({ workspaceName: 'Secure workspace' });
  mocks.accept.mockReset().mockResolvedValue({ workspaceId: 'workspace-a' });
});

afterEach(() => {
  cleanup();
  clearInvitationContinuation();
});

describe('invitation preview query security', () => {
  it('reacts to the in-memory continuation without putting the bearer token in the query key', async () => {
    const token = 'private-invitation-bearer-token';
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    const { result } = renderHook(() => useInvitationPreview(), {
      wrapper: createWrapper(queryClient),
    });

    expect(mocks.preview).not.toHaveBeenCalled();
    setInvitationContinuation(token);
    await waitFor(() => expect(mocks.preview).toHaveBeenCalledWith(token));
    await waitFor(() => expect(result.current.data).toEqual({ workspaceName: 'Secure workspace' }));

    const queryKeys = queryClient
      .getQueryCache()
      .getAll()
      .map((query) => query.queryKey);
    expect(JSON.stringify(queryKeys)).not.toContain(token);
    expect(queryKeys.some((key) => key[0] === 'invitation-preview')).toBe(true);

    clearInvitationContinuation();
    await waitFor(() => expect(result.current.data).toBeUndefined());
    queryClient.clear();
  });

  it('reads acceptance tokens from memory instead of retaining them in mutation variables', async () => {
    const token = 'private-invitation-bearer-token';
    const queryClient = new QueryClient({
      defaultOptions: { mutations: { gcTime: 0 }, queries: { retry: false, gcTime: 0 } },
    });
    setInvitationContinuation(token);
    const { result } = renderHook(() => useAcceptInvitation(undefined), {
      wrapper: createWrapper(queryClient),
    });

    await act(async () => {
      await result.current.mutateAsync();
    });

    expect(mocks.accept).toHaveBeenCalledWith(token);
    const variables = queryClient
      .getMutationCache()
      .getAll()
      .map((mutation) => mutation.state.variables);
    expect(JSON.stringify(variables)).not.toContain(token);
  });
});
