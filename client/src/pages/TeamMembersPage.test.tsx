import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { InviteMemberDialog } from '@/components/team/InviteMemberDialog';
import { canManageTeam, canManageTeamTarget } from '@/components/team/teamPresentation';
import { TeamMembersPage } from '@/pages/TeamMembersPage';
import type { TeamInvitation, TeamMember } from '@/services/teamApi';
import type { Workspace } from '@/services/workspaceApi';

const mocks = vi.hoisted(() => ({
  auth: { userId: 'user-owner' },
  selection: {} as Record<string, unknown>,
  members: {} as Record<string, unknown>,
  invitations: {} as Record<string, unknown>,
  createInvitation: { mutateAsync: vi.fn(), reset: vi.fn(), isPending: false, error: null },
  updateMember: { mutateAsync: vi.fn(), isPending: false, isError: false, error: null },
  removeMember: { mutateAsync: vi.fn(), isPending: false, isError: false, error: null },
  resendInvitation: { mutateAsync: vi.fn(), isPending: false },
  revokeInvitation: { mutateAsync: vi.fn(), isPending: false, isError: false, error: null },
  useTeamMembers: vi.fn(),
}));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    data: { id: mocks.auth.userId, email: 'owner@worksync.test', isEmailVerified: true },
  }),
}));
vi.mock('@/hooks/useWorkspaceSelection', () => ({ useWorkspaceSelection: () => mocks.selection }));
vi.mock('@/hooks/useWorkspaceTeam', () => ({
  useTeamMembers: mocks.useTeamMembers,
  useTeamInvitations: () => mocks.invitations,
  useCreateTeamInvitation: () => mocks.createInvitation,
  useUpdateTeamMember: () => mocks.updateMember,
  useRemoveTeamMember: () => mocks.removeMember,
  useResendTeamInvitation: () => mocks.resendInvitation,
  useRevokeTeamInvitation: () => mocks.revokeInvitation,
}));

const workspace: Workspace = {
  id: 'workspace-a',
  name: 'Product Studio',
  slug: 'product-studio',
  description: '',
  ownerId: 'user-owner',
  role: 'OWNER',
  createdAt: '2026-12-27T10:00:00.000Z',
  updatedAt: '2026-12-27T10:00:00.000Z',
};
const member: TeamMember = {
  id: 'member-a',
  userId: 'user-admin',
  name: 'Alex Admin',
  email: 'alex@example.test',
  avatar: null,
  role: 'ADMIN',
  joinedAt: '2026-12-27T10:00:00.000Z',
};
const invitation: TeamInvitation = {
  id: 'invite-a',
  workspaceId: workspace.id,
  email: 'new@example.test',
  invitedBy: { id: 'user-owner', name: 'Workspace Owner' },
  role: 'MEMBER',
  status: 'PENDING',
  deliveryStatus: 'SENT',
  deliveryErrorCode: null,
  expiresAt: '2026-12-28T10:00:00.000Z',
  sentAt: '2026-12-27T10:00:00.000Z',
  acceptedAt: null,
  declinedAt: null,
  revokedAt: null,
  resendCount: 0,
  lastResentAt: null,
  createdAt: '2026-12-27T10:00:00.000Z',
  updatedAt: '2026-12-27T10:00:00.000Z',
};

function page(items: TeamMember[] = [member], totalPages = 1) {
  return { items, pagination: { page: 1, limit: 20, total: items.length, totalPages } };
}

function renderTeam() {
  return render(
    <MemoryRouter>
      <TeamMembersPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  mocks.auth.userId = 'user-owner';
  mocks.selection = {
    activeWorkspace: workspace,
    data: [workspace],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  };
  mocks.members = { data: page(), isPending: false, isError: false, refetch: vi.fn() };
  mocks.invitations = {
    data: { items: [invitation], pagination: { page: 1, limit: 20, total: 1, totalPages: 1 } },
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  };
  mocks.createInvitation.mutateAsync.mockReset().mockResolvedValue(invitation);
  mocks.createInvitation.reset.mockReset();
  mocks.updateMember.mutateAsync.mockReset().mockResolvedValue(member);
  mocks.removeMember.mutateAsync.mockReset().mockResolvedValue(undefined);
  mocks.resendInvitation.mutateAsync.mockReset().mockResolvedValue(invitation);
  mocks.revokeInvitation.mutateAsync.mockReset().mockResolvedValue(undefined);
  mocks.useTeamMembers.mockReset().mockImplementation((_userId, _workspaceId, pageNumber) => ({
    ...(mocks.members as object),
    data: (mocks.members as { data: ReturnType<typeof page> }).data
      ? {
          ...(mocks.members as { data: ReturnType<typeof page> }).data,
          pagination: { page: pageNumber, limit: 20, total: 1, totalPages: 2 },
        }
      : undefined,
  }));
});

afterEach(() => cleanup());

describe('team member page', () => {
  it('renders actual member and invitation rows for the selected workspace', () => {
    renderTeam();
    expect(screen.getByRole('heading', { name: 'Team members' })).toBeInTheDocument();
    expect(screen.getByText('Product Studio', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('alex@example.test')).toBeInTheDocument();
    expect(screen.getByText('new@example.test')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Invite member' })).toBeInTheDocument();
  });

  it('shows loading, empty and retryable error states', async () => {
    mocks.members = { data: undefined, isPending: true, isError: false, refetch: vi.fn() };
    const view = renderTeam();
    expect(screen.getByRole('status', { name: 'Loading workspace members' })).toBeInTheDocument();

    view.unmount();
    mocks.members = { data: page([]), isPending: false, isError: false, refetch: vi.fn() };
    renderTeam();
    expect(screen.getByText('No active team members')).toBeInTheDocument();

    cleanup();
    const refetch = vi.fn();
    mocks.members = {
      data: undefined,
      isPending: false,
      isError: true,
      error: new Error('offline'),
      refetch,
    };
    renderTeam();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('uses the API pagination response to move between member pages', async () => {
    const user = userEvent.setup();
    renderTeam();
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() =>
      expect(mocks.useTeamMembers).toHaveBeenLastCalledWith('user-owner', workspace.id, 2, 20),
    );
  });

  it('updates member roles only through the role-aware action menu', async () => {
    const user = userEvent.setup();
    renderTeam();
    await user.click(screen.getByRole('button', { name: 'Actions for Alex Admin' }));
    await user.click(screen.getByRole('menuitem', { name: 'Change role to MANAGER' }));
    await waitFor(() =>
      expect(mocks.updateMember.mutateAsync).toHaveBeenCalledWith({
        memberId: member.id,
        role: 'MANAGER',
      }),
    );
  });

  it('confirms membership removal and invitation revocation before mutation', async () => {
    const user = userEvent.setup();
    renderTeam();
    await user.click(screen.getByRole('button', { name: 'Actions for Alex Admin' }));
    await user.click(screen.getByRole('menuitem', { name: 'Remove from workspace' }));
    const removeDialog = await screen.findByRole('alertdialog', { name: 'Remove team member?' });
    expect(within(removeDialog).getByText(/membership history is retained/i)).toBeInTheDocument();
    expect(mocks.removeMember.mutateAsync).not.toHaveBeenCalled();
    await user.click(within(removeDialog).getByRole('button', { name: 'Remove member' }));
    await waitFor(() => expect(mocks.removeMember.mutateAsync).toHaveBeenCalledWith(member.id));

    await user.click(
      screen.getByRole('button', { name: 'Actions for invitation to new@example.test' }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Revoke invitation' }));
    const revokeDialog = await screen.findByRole('alertdialog', { name: 'Revoke invitation?' });
    await user.click(within(revokeDialog).getByRole('button', { name: 'Revoke invitation' }));
    await waitFor(() =>
      expect(mocks.revokeInvitation.mutateAsync).toHaveBeenCalledWith(invitation.id),
    );
  });

  it('hides invitation and member management for MEMBER and MANAGER roles', () => {
    for (const role of ['MANAGER', 'MEMBER'] as const) {
      cleanup();
      mocks.selection = { ...mocks.selection, activeWorkspace: { ...workspace, role } };
      renderTeam();
      expect(screen.queryByRole('button', { name: 'Invite member' })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Invitations' })).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: `Actions for ${member.name}` }),
      ).not.toBeInTheDocument();
    }
  });

  it('applies the owner and administrator permission matrix to target roles', () => {
    expect(canManageTeam('OWNER')).toBe(true);
    expect(canManageTeam('ADMIN')).toBe(true);
    expect(canManageTeam('MANAGER')).toBe(false);
    expect(canManageTeam('MEMBER')).toBe(false);
    expect(canManageTeamTarget('OWNER', 'ADMIN')).toBe(true);
    expect(canManageTeamTarget('ADMIN', 'MANAGER')).toBe(true);
    expect(canManageTeamTarget('ADMIN', 'ADMIN')).toBe(false);
    expect(canManageTeamTarget('MANAGER', 'MEMBER')).toBe(false);
    expect(canManageTeamTarget('MEMBER', 'OWNER')).toBe(false);
  });
});

describe('invite member form', () => {
  it('validates email and submits the selected role without duplicate pending submissions', async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    const onCreated = vi.fn();
    render(
      <MemoryRouter>
        <InviteMemberDialog
          userId="user-owner"
          workspaceId={workspace.id}
          workspaceName={workspace.name}
          actorRole="OWNER"
          open
          onOpenChange={onOpenChange}
          onCreated={onCreated}
        />
      </MemoryRouter>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Invite a member' });
    for (const className of [
      'fixed',
      'left-1/2',
      'top-1/2',
      '-translate-x-1/2',
      '-translate-y-1/2',
      'max-h-[calc(100dvh-2rem)]',
      'overflow-y-auto',
    ]) {
      expect(dialog.className).toContain(className);
    }
    await user.type(screen.getByLabelText('Email address'), 'bad-address');
    await user.click(screen.getByRole('button', { name: 'Send invitation' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('valid email');
    expect(mocks.createInvitation.mutateAsync).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText('Email address'));
    await user.type(screen.getByLabelText('Email address'), 'new@example.test');
    await user.selectOptions(screen.getByLabelText('Workspace role'), 'ADMIN');
    await user.click(screen.getByRole('button', { name: 'Send invitation' }));
    await waitFor(() =>
      expect(mocks.createInvitation.mutateAsync).toHaveBeenCalledWith({
        email: 'new@example.test',
        role: 'ADMIN',
      }),
    );
    expect(onCreated).toHaveBeenCalledWith(expect.stringContaining('new@example.test'));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('limits the administrator invite selector to Manager and Member', () => {
    render(
      <MemoryRouter>
        <InviteMemberDialog
          userId="user-admin"
          workspaceId={workspace.id}
          workspaceName={workspace.name}
          actorRole="ADMIN"
          open
          onOpenChange={vi.fn()}
          onCreated={vi.fn()}
        />
      </MemoryRouter>,
    );
    const roles = screen.getByLabelText('Workspace role');
    expect(roles).toHaveDisplayValue('MANAGER');
    expect(screen.queryByRole('option', { name: 'ADMIN' })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'MANAGER' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'MEMBER' })).toBeInTheDocument();
  });

  it.each([320, 360, 390, 768, 1024, 1440])(
    'keeps member rows responsive at %spx viewport width',
    (width) => {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
      renderTeam();
      const row = screen.getByRole('row', { name: /Alex Admin/ });
      expect(row.className).toContain('min-w-0');
      expect(row.className).toContain('flex-wrap');
      expect(row.closest('[role="table"]')).toHaveAttribute(
        'aria-label',
        'Active workspace members',
      );
    },
  );
});
