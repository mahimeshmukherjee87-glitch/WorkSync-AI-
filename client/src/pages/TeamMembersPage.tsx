import { useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  ChevronLeft,
  ChevronRight,
  LoaderCircle,
  MoreHorizontal,
  RefreshCw,
  ShieldCheck,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { InviteMemberDialog } from '@/components/team/InviteMemberDialog';
import {
  canManageTeam,
  canManageTeamTarget,
  formatTeamDate,
  memberInitials,
  teamErrorMessage,
} from '@/components/team/teamPresentation';
import { Button } from '@/components/ui/button';
import {
  useRemoveTeamMember,
  useResendTeamInvitation,
  useRevokeTeamInvitation,
  useTeamInvitations,
  useTeamMembers,
  useUpdateTeamMember,
} from '@/hooks/useWorkspaceTeam';
import { useAuth } from '@/hooks/useAuth';
import { useWorkspaceSelection } from '@/hooks/useWorkspaceSelection';
import type { TeamInvitation, TeamMember, WorkspaceRole } from '@/services/teamApi';

const PAGE_SIZE = 20;

function Pager({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (page: number) => void;
}) {
  if (totalPages <= 1) return null;
  return (
    <nav className="mt-5 flex items-center justify-between gap-3" aria-label="Team pagination">
      <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        <ChevronLeft className="size-4" /> Previous
      </Button>
      <span className="text-xs text-muted-foreground" aria-live="polite">
        Page {page} of {totalPages}
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={page >= totalPages}
        onClick={() => onChange(page + 1)}
      >
        Next <ChevronRight className="size-4" />
      </Button>
    </nav>
  );
}

function MemberActions({
  member,
  actorRole,
  actorId,
  busy,
  onRoleChange,
  onRemove,
}: {
  member: TeamMember;
  actorRole: WorkspaceRole;
  actorId: string;
  busy: boolean;
  onRoleChange: (member: TeamMember, role: WorkspaceRole) => void;
  onRemove: (member: TeamMember) => void;
}) {
  const mayManage = canManageTeamTarget(actorRole, member.role) && member.userId !== actorId;
  if (!mayManage) return null;
  const assignableRoles: WorkspaceRole[] =
    actorRole === 'OWNER' ? ['ADMIN', 'MANAGER', 'MEMBER'] : ['MANAGER', 'MEMBER'];
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Actions for ${member.name}`}
          disabled={busy}
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          className="z-50 min-w-44 rounded-xl border border-border bg-surface p-1.5 shadow-xl"
        >
          {assignableRoles
            .filter((role) => role !== member.role)
            .map((role) => (
              <DropdownMenu.Item
                key={role}
                onSelect={() => onRoleChange(member, role)}
                className="cursor-pointer rounded-lg px-2.5 py-2 text-xs outline-none hover:bg-muted focus:bg-muted"
              >
                Change role to {role}
              </DropdownMenu.Item>
            ))}
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item
            onSelect={() => onRemove(member)}
            className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-rose-700 outline-none hover:bg-rose-50 focus:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/40"
          >
            <UserMinus className="size-3.5" /> Remove from workspace
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function InvitationActions({
  invitation,
  busy,
  onResend,
  onRevoke,
}: {
  invitation: TeamInvitation;
  busy: boolean;
  onResend: (invitation: TeamInvitation) => void;
  onRevoke: (invitation: TeamInvitation) => void;
}) {
  if (invitation.status !== 'PENDING') return null;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Actions for invitation to ${invitation.email}`}
          disabled={busy}
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          className="z-50 min-w-36 rounded-xl border border-border bg-surface p-1.5 shadow-xl"
        >
          <DropdownMenu.Item
            onSelect={() => onResend(invitation)}
            className="cursor-pointer rounded-lg px-2.5 py-2 text-xs outline-none hover:bg-muted focus:bg-muted"
          >
            Resend invitation
          </DropdownMenu.Item>
          <DropdownMenu.Item
            onSelect={() => onRevoke(invitation)}
            className="cursor-pointer rounded-lg px-2.5 py-2 text-xs text-rose-700 outline-none hover:bg-rose-50 focus:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/40"
          >
            Revoke invitation
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function TeamMembersPage() {
  const auth = useAuth();
  const userId = auth.data?.id;
  const selection = useWorkspaceSelection(userId);
  const workspace = selection.activeWorkspace;
  const [memberPage, setMemberPage] = useState(1);
  const [invitationPage, setInvitationPage] = useState(1);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [memberToRemove, setMemberToRemove] = useState<TeamMember | null>(null);
  const [invitationToRevoke, setInvitationToRevoke] = useState<TeamInvitation | null>(null);
  const members = useTeamMembers(userId, workspace?.id, memberPage, PAGE_SIZE);
  const manager = Boolean(workspace && canManageTeam(workspace.role));
  const invitations = useTeamInvitations(userId, workspace?.id, manager, invitationPage, PAGE_SIZE);
  const updateRole = useUpdateTeamMember(userId ?? 'anonymous', workspace?.id ?? 'none');
  const removeMember = useRemoveTeamMember(userId ?? 'anonymous', workspace?.id ?? 'none');
  const resendInvitation = useResendTeamInvitation(userId ?? 'anonymous', workspace?.id ?? 'none');
  const revokeInvitation = useRevokeTeamInvitation(userId ?? 'anonymous', workspace?.id ?? 'none');
  const [search, setSearch] = useState('');
  const visibleMembers = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return members.data?.items ?? [];
    return (members.data?.items ?? []).filter((member) =>
      `${member.name} ${member.email} ${member.role}`.toLowerCase().includes(term),
    );
  }, [members.data?.items, search]);

  async function changeRole(member: TeamMember, role: WorkspaceRole) {
    try {
      await updateRole.mutateAsync({ memberId: member.id, role });
      setNotice(`${member.name} is now a ${role.toLowerCase()}.`);
    } catch (error) {
      setNotice(teamErrorMessage(error, 'The member role could not be updated.'));
    }
  }

  async function confirmRemove() {
    if (!memberToRemove) return;
    try {
      await removeMember.mutateAsync(memberToRemove.id);
      setNotice(`${memberToRemove.name} was removed from this workspace.`);
      setMemberToRemove(null);
      if (members.data?.items.length === 1 && memberPage > 1) setMemberPage((page) => page - 1);
    } catch (error) {
      setNotice(teamErrorMessage(error, 'The member could not be removed.'));
    }
  }

  async function resend(invitation: TeamInvitation) {
    try {
      const updated = await resendInvitation.mutateAsync(invitation.id);
      setNotice(
        updated.deliveryStatus === 'SENT'
          ? `Invitation resent to ${updated.email}.`
          : 'Invitation resend requested.',
      );
    } catch (error) {
      setNotice(teamErrorMessage(error, 'The invitation could not be resent.'));
    }
  }

  async function confirmRevoke() {
    if (!invitationToRevoke) return;
    try {
      await revokeInvitation.mutateAsync(invitationToRevoke.id);
      setNotice(`Invitation to ${invitationToRevoke.email} was revoked.`);
      setInvitationToRevoke(null);
    } catch (error) {
      setNotice(teamErrorMessage(error, 'The invitation could not be revoked.'));
    }
  }

  if (selection.isPending) {
    return (
      <div className="grid min-h-64 place-items-center" role="status">
        <span className="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle className="size-4 animate-spin" /> Loading your workspaces
        </span>
      </div>
    );
  }

  if (selection.isError) {
    return (
      <section className="mx-auto max-w-2xl rounded-2xl border border-border bg-surface p-6 text-center shadow-card">
        <h1 className="font-display text-2xl font-semibold">Team members</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {teamErrorMessage(selection.error, 'Your workspaces could not be loaded.')}
        </p>
        <Button className="mt-5" onClick={() => void selection.refetch()}>
          <RefreshCw className="size-4" /> Retry
        </Button>
      </section>
    );
  }

  if (!workspace) {
    return (
      <section className="mx-auto max-w-2xl rounded-2xl border border-border bg-surface p-8 text-center shadow-card">
        <span className="mx-auto grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
          <Users className="size-5" />
        </span>
        <h1 className="mt-4 font-display text-2xl font-semibold">No workspace selected</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Create a workspace or accept an invitation to see its team here.
        </p>
        <Button asChild className="mt-5">
          <Link to="/workspaces">Manage workspaces</Link>
        </Button>
      </section>
    );
  }

  const actionBusy = updateRole.isPending || removeMember.isPending;
  const inviteBusy = resendInvitation.isPending || revokeInvitation.isPending;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">
            Workspace team
          </p>
          <h1 className="mt-1 truncate font-display text-3xl font-semibold tracking-tight text-foreground">
            Team members
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {workspace.name} · Your role:{' '}
            <span className="font-medium text-foreground">{workspace.role}</span>
          </p>
        </div>
        {manager && (
          <Button onClick={() => setInviteOpen(true)}>
            <UserPlus className="size-4" /> Invite member
          </Button>
        )}
      </header>

      {notice && (
        <p
          className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-foreground"
          role="status"
          aria-live="polite"
        >
          {notice}
        </p>
      )}

      <section
        className="overflow-hidden rounded-2xl border border-border bg-surface shadow-card"
        aria-labelledby="members-heading"
      >
        <div className="flex flex-col gap-3 border-b border-border px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex items-center gap-2">
            <Users className="size-4 text-primary" />
            <h2 id="members-heading" className="font-semibold text-foreground">
              Members
            </h2>
            {members.data && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                {members.data.pagination.total}
              </span>
            )}
          </div>
          {members.data && members.data.pagination.total > 0 && (
            <label className="sr-only" htmlFor="team-search">
              Search this page of members
            </label>
          )}
          {members.data && members.data.pagination.total > 0 && (
            <input
              id="team-search"
              value={search}
              onChange={(event) => setSearch(event.currentTarget.value)}
              placeholder="Search this page"
              className="h-9 w-full rounded-lg border border-border bg-background px-3 text-xs text-foreground outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/10 sm:max-w-56"
            />
          )}
        </div>
        {members.isPending ? (
          <div className="space-y-3 p-5" role="status" aria-label="Loading workspace members">
            {[0, 1, 2].map((row) => (
              <div
                key={row}
                className="h-16 animate-pulse rounded-xl bg-muted/70 motion-reduce:animate-none"
              />
            ))}
          </div>
        ) : members.isError ? (
          <div className="p-6 text-center">
            <p className="text-sm text-muted-foreground">
              {teamErrorMessage(members.error, 'Members could not be loaded.')}
            </p>
            <Button variant="outline" className="mt-4" onClick={() => void members.refetch()}>
              <RefreshCw className="size-4" /> Retry
            </Button>
          </div>
        ) : members.data.items.length === 0 ? (
          <div className="p-8 text-center">
            <ShieldCheck className="mx-auto size-6 text-muted-foreground" />
            <p className="mt-3 text-sm font-medium text-foreground">No active team members</p>
            {manager && (
              <p className="mt-1 text-xs text-muted-foreground">
                Invite a teammate to share this workspace.
              </p>
            )}
          </div>
        ) : visibleMembers.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">
            No members on this page match your search.
          </p>
        ) : (
          <div role="table" aria-label="Active workspace members">
            <div
              role="row"
              className="hidden grid-cols-[minmax(0,1fr)_8rem_10rem_2.25rem] items-center gap-3 border-b border-border bg-muted/30 px-5 py-2.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground sm:grid"
            >
              <span role="columnheader">Member</span>
              <span role="columnheader">Role</span>
              <span role="columnheader">Joined</span>
              <span role="columnheader" className="sr-only">
                Actions
              </span>
            </div>
            <ul role="rowgroup" className="space-y-2 px-3 py-3 sm:space-y-0 sm:px-0 sm:py-0">
              {visibleMembers.map((member) => (
                <li
                  key={member.id}
                  role="row"
                  className="workspace-card-enter flex min-w-0 flex-wrap items-center gap-3 rounded-xl border border-border bg-background p-3 transition-colors hover:bg-muted/30 sm:grid sm:grid-cols-[minmax(0,1fr)_8rem_10rem_2.25rem] sm:rounded-none sm:border-0 sm:border-b sm:bg-transparent sm:px-5 sm:py-3"
                >
                  <div
                    role="cell"
                    className="flex min-w-0 flex-1 basis-full items-center gap-3 sm:basis-auto"
                  >
                    <span
                      className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-xs font-bold text-primary"
                      aria-hidden="true"
                    >
                      {memberInitials(member.name, member.email)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {member.name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">{member.email}</p>
                      <p className="mt-1 text-[10px] text-muted-foreground sm:hidden">
                        Joined {formatTeamDate(member.joinedAt)}
                      </p>
                    </div>
                  </div>
                  <span
                    role="cell"
                    className="shrink-0 rounded-full border border-border px-2 py-1 text-[9px] font-semibold text-foreground sm:justify-self-center sm:px-2.5 sm:text-[10px]"
                  >
                    {member.role}
                  </span>
                  <span role="cell" className="hidden text-xs text-muted-foreground sm:block">
                    {formatTeamDate(member.joinedAt)}
                  </span>
                  <span role="cell" className="ml-auto sm:ml-0 sm:justify-self-end">
                    {manager && (
                      <MemberActions
                        member={member}
                        actorRole={workspace.role}
                        actorId={userId ?? ''}
                        busy={actionBusy}
                        onRoleChange={(target, role) => void changeRole(target, role)}
                        onRemove={setMemberToRemove}
                      />
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {members.data && (
          <div className="px-4 pb-4 sm:px-5">
            <Pager
              page={memberPage}
              totalPages={members.data.pagination.totalPages}
              onChange={setMemberPage}
            />
          </div>
        )}
      </section>

      {manager && (
        <section
          className="overflow-hidden rounded-2xl border border-border bg-surface shadow-card"
          aria-labelledby="invitations-heading"
        >
          <div className="flex items-center gap-2 border-b border-border px-4 py-4 sm:px-5">
            <UserPlus className="size-4 text-primary" />
            <h2 id="invitations-heading" className="font-semibold text-foreground">
              Invitations
            </h2>
            {invitations.data && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                {invitations.data.pagination.total}
              </span>
            )}
          </div>
          {invitations.isPending ? (
            <div className="space-y-3 p-5" role="status" aria-label="Loading invitations">
              {[0, 1].map((row) => (
                <div
                  key={row}
                  className="h-14 animate-pulse rounded-xl bg-muted/70 motion-reduce:animate-none"
                />
              ))}
            </div>
          ) : invitations.isError ? (
            <div className="p-6 text-center">
              <p className="text-sm text-muted-foreground">
                {teamErrorMessage(invitations.error, 'Invitations could not be loaded.')}
              </p>
              <Button variant="outline" className="mt-4" onClick={() => void invitations.refetch()}>
                <RefreshCw className="size-4" /> Retry
              </Button>
            </div>
          ) : invitations.data.items.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-muted-foreground">
              No invitations have been sent for this workspace.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {invitations.data.items.map((invitation) => (
                <li
                  key={invitation.id}
                  className="flex min-w-0 items-center gap-3 px-4 py-3 sm:px-5"
                >
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                    <UserPlus className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">
                      {invitation.email}
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">
                      {invitation.role} · {invitation.status.toLowerCase()} · Expires{' '}
                      {formatTeamDate(invitation.expiresAt)}
                    </p>
                    {invitation.deliveryStatus === 'FAILED' && (
                      <p className="mt-1 text-[11px] text-rose-700 dark:text-rose-300">
                        Email delivery failed. You can retry after the cooldown.
                      </p>
                    )}
                  </div>
                  <span className="hidden shrink-0 text-[10px] text-muted-foreground sm:block">
                    {invitation.deliveryStatus === 'SENT'
                      ? 'Email sent'
                      : invitation.deliveryStatus === 'FAILED'
                        ? 'Delivery failed'
                        : 'Delivery pending'}
                  </span>
                  <InvitationActions
                    invitation={invitation}
                    busy={inviteBusy}
                    onResend={(target) => void resend(target)}
                    onRevoke={setInvitationToRevoke}
                  />
                </li>
              ))}
            </ul>
          )}
          {invitations.data && (
            <div className="px-4 pb-4 sm:px-5">
              <Pager
                page={invitationPage}
                totalPages={invitations.data.pagination.totalPages}
                onChange={setInvitationPage}
              />
            </div>
          )}
        </section>
      )}

      <p className="text-xs text-muted-foreground">
        Project and task collaboration are separate modules and are not managed here.
      </p>

      <InviteMemberDialog
        userId={userId ?? 'anonymous'}
        workspaceId={workspace.id}
        workspaceName={workspace.name}
        actorRole={workspace.role}
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        onCreated={setNotice}
      />

      <Dialog.Root
        open={Boolean(memberToRemove)}
        onOpenChange={(open: boolean) => !open && setMemberToRemove(null)}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px]" />
          <Dialog.Content
            role="alertdialog"
            className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[min(calc(100vw-2rem),27rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-border bg-surface p-5 shadow-2xl outline-none sm:p-6"
          >
            <Dialog.Title className="text-lg font-semibold">Remove team member?</Dialog.Title>
            <Dialog.Description className="mt-2 text-sm leading-6 text-muted-foreground">
              {memberToRemove?.name} will lose active access to {workspace.name}. Membership history
              is retained by the service.
            </Dialog.Description>
            {removeMember.isError && (
              <p className="mt-3 text-sm text-rose-700" role="alert">
                {teamErrorMessage(removeMember.error, 'The member could not be removed.')}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <Dialog.Close asChild>
                <Button variant="outline" disabled={removeMember.isPending}>
                  Cancel
                </Button>
              </Dialog.Close>
              <Button
                className="bg-rose-700 text-white hover:bg-rose-800"
                disabled={removeMember.isPending}
                onClick={() => void confirmRemove()}
              >
                {removeMember.isPending && <LoaderCircle className="size-4 animate-spin" />} Remove
                member
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root
        open={Boolean(invitationToRevoke)}
        onOpenChange={(open: boolean) => !open && setInvitationToRevoke(null)}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px]" />
          <Dialog.Content
            role="alertdialog"
            className="fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[min(calc(100vw-2rem),27rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-2xl border border-border bg-surface p-5 shadow-2xl outline-none sm:p-6"
          >
            <Dialog.Title className="text-lg font-semibold">Revoke invitation?</Dialog.Title>
            <Dialog.Description className="mt-2 text-sm leading-6 text-muted-foreground">
              The invite link for {invitationToRevoke?.email} will stop working.
            </Dialog.Description>
            {revokeInvitation.isError && (
              <p className="mt-3 text-sm text-rose-700" role="alert">
                {teamErrorMessage(revokeInvitation.error, 'The invitation could not be revoked.')}
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <Dialog.Close asChild>
                <Button variant="outline" disabled={revokeInvitation.isPending}>
                  Cancel
                </Button>
              </Dialog.Close>
              <Button
                className="bg-rose-700 text-white hover:bg-rose-800"
                disabled={revokeInvitation.isPending}
                onClick={() => void confirmRevoke()}
              >
                {revokeInvitation.isPending && <LoaderCircle className="size-4 animate-spin" />}{' '}
                Revoke invitation
              </Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
