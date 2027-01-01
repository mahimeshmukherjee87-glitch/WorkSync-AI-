import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { InvitationAcceptancePage } from '@/pages/InvitationAcceptancePage';
import {
  clearInvitationContinuation,
  getInvitationContinuationToken,
  setInvitationContinuation,
} from '@/services/invitationContinuation';
import type { Workspace } from '@/services/workspaceApi';

const mocks = vi.hoisted(() => ({
  user: { id: 'user-a', email: 'invitee@example.test', isEmailVerified: true } as Record<
    string,
    unknown
  > | null,
  preview: {} as Record<string, unknown>,
  selection: { selectWorkspace: vi.fn() },
  accept: { mutateAsync: vi.fn() },
  decline: { mutateAsync: vi.fn() },
  logout: { mutateAsync: vi.fn() },
  listAllWorkspaces: vi.fn(),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ data: mocks.user, isPending: false }),
  useLogout: () => mocks.logout,
}));
vi.mock('@/hooks/useWorkspaceSelection', () => ({ useWorkspaceSelection: () => mocks.selection }));
vi.mock('@/hooks/useWorkspaceTeam', () => ({
  useInvitationPreview: () => mocks.preview,
  useAcceptInvitation: () => mocks.accept,
  useDeclineInvitation: () => mocks.decline,
}));
vi.mock('@/services/workspaceApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/workspaceApi')>();
  return { ...actual, listAllWorkspaces: mocks.listAllWorkspaces };
});

const workspace: Workspace = {
  id: 'workspace-invited',
  name: 'Invited Workspace',
  slug: 'invited-workspace',
  description: '',
  ownerId: 'owner-a',
  role: 'MEMBER',
  createdAt: '2026-12-27T10:00:00.000Z',
  updatedAt: '2026-12-27T10:00:00.000Z',
};
const invitation = {
  status: 'PENDING',
  workspaceId: workspace.id,
  workspaceName: workspace.name,
  workspaceAvailable: true,
  email: 'invitee@example.test',
  emailHint: 'i*****@example.test',
  role: 'MEMBER',
  inviterName: 'Workspace Owner',
  expiresAt: '2026-12-28T10:00:00.000Z',
};

function LocationDisplay() {
  return <p>Current route: {useLocation().pathname}</p>;
}

function renderPage(routeState: unknown = null) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[{ pathname: '/invitations/accept', state: routeState }]}>
        <Routes>
          <Route path="/invitations/accept" element={<InvitationAcceptancePage />} />
          <Route path="/login" element={<LocationDisplay />} />
          <Route path="/workspaces/:workspaceId" element={<LocationDisplay />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  clearInvitationContinuation();
  setInvitationContinuation('safe-test-token');
  mocks.user = { id: 'user-a', email: 'invitee@example.test', isEmailVerified: true };
  mocks.preview = { data: invitation, isPending: false, isError: false };
  mocks.selection.selectWorkspace.mockReset();
  mocks.accept.mutateAsync
    .mockReset()
    .mockResolvedValue({ workspaceId: workspace.id, workspaceName: workspace.name });
  mocks.decline.mutateAsync.mockReset().mockResolvedValue(undefined);
  mocks.logout.mutateAsync.mockReset().mockResolvedValue(undefined);
  mocks.listAllWorkspaces.mockReset().mockResolvedValue([workspace]);
});

afterEach(() => {
  cleanup();
  clearInvitationContinuation();
});

describe('invitation acceptance', () => {
  it('accepts only for the matching verified email and selects the newly authorized workspace', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(screen.getByText(/invited you to join/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Accept invitation' }));
    await waitFor(() => expect(mocks.accept.mutateAsync).toHaveBeenCalledWith());
    expect(mocks.selection.selectWorkspace).toHaveBeenCalledWith(workspace);
    expect(
      await screen.findByText(`Current route: /workspaces/${workspace.id}`),
    ).toBeInTheDocument();
    expect(getInvitationContinuationToken()).toBeNull();
  });

  it('requires the invited email and does not expose acceptance to another signed-in account', () => {
    mocks.user = { id: 'user-b', email: 'other@example.test', isEmailVerified: true };
    renderPage();
    expect(screen.getByRole('alert')).toHaveTextContent('verified email address');
    expect(screen.queryByRole('button', { name: 'Accept invitation' })).not.toBeInTheDocument();
    expect(mocks.accept.mutateAsync).not.toHaveBeenCalled();
    expect(getInvitationContinuationToken()).toBe('safe-test-token');
  });

  it('supports declining and prevents actions on unavailable invitations', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Decline' }));
    await waitFor(() => expect(mocks.decline.mutateAsync).toHaveBeenCalledWith());
    expect(await screen.findByText('You declined this invitation.')).toBeInTheDocument();
    expect(getInvitationContinuationToken()).toBeNull();

    cleanup();
    mocks.preview = {
      data: { ...invitation, workspaceAvailable: false },
      isPending: false,
      isError: false,
    };
    setInvitationContinuation('safe-test-token');
    renderPage();
    expect(screen.getByText('This workspace is not currently available.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept invitation' })).not.toBeInTheDocument();
  });

  it('strips bearer tokens from legacy browser history while retaining the memory continuation', async () => {
    window.history.replaceState(
      {
        usr: { invitationToken: 'legacy-history-token', invitationEmail: 'invitee@example.test' },
        key: 'legacy-entry',
        idx: 2,
      },
      '',
      '/invitations/accept#legacy-history-token',
    );
    renderPage({
      invitationToken: 'legacy-history-token',
      invitationEmail: 'invitee@example.test',
    });

    await waitFor(() => {
      expect(window.location.hash).toBe('');
      expect(window.history.state.usr).toEqual({ invitationEmail: 'invitee@example.test' });
    });
    expect(getInvitationContinuationToken()).toBe('legacy-history-token');
    expect(JSON.stringify(window.history.state)).not.toContain('legacy-history-token');
  });

  it('clears the continuation when the user explicitly leaves the invitation flow', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole('button', { name: 'Leave invitation flow' }));
    expect(await screen.findByText('Current route: /login')).toBeInTheDocument();
    expect(getInvitationContinuationToken()).toBeNull();
  });
});
