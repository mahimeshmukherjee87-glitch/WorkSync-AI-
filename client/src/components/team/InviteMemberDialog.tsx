import { useEffect, useMemo } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { zodResolver } from '@hookform/resolvers/zod';
import { LoaderCircle, UserPlus, X } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { useCreateTeamInvitation } from '@/hooks/useWorkspaceTeam';
import type { AssignableWorkspaceRole, WorkspaceRole } from '@/services/teamApi';
import { teamErrorMessage } from '@/components/team/teamPresentation';

const inviteSchema = z.object({
  email: z
    .email('Enter a valid email address.')
    .max(254)
    .transform((value) => value.trim().toLowerCase()),
  role: z.enum(['ADMIN', 'MANAGER', 'MEMBER']),
});
type InviteValues = z.infer<typeof inviteSchema>;

interface InviteMemberDialogProps {
  userId: string;
  workspaceId: string;
  workspaceName: string;
  actorRole: WorkspaceRole;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (message: string) => void;
}

export function InviteMemberDialog({
  userId,
  workspaceId,
  workspaceName,
  actorRole,
  open,
  onOpenChange,
  onCreated,
}: InviteMemberDialogProps) {
  const mutation = useCreateTeamInvitation(userId, workspaceId);
  const roleOptions = useMemo<AssignableWorkspaceRole[]>(
    () => (actorRole === 'OWNER' ? ['ADMIN', 'MANAGER', 'MEMBER'] : ['MANAGER', 'MEMBER']),
    [actorRole],
  );
  const form = useForm<InviteValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: '', role: roleOptions[0] },
  });

  const resetMutation = mutation.reset;
  useEffect(() => {
    if (open) {
      resetMutation();
      form.reset({ email: '', role: roleOptions[0] });
    }
  }, [form, open, resetMutation, roleOptions]);

  async function submit(values: InviteValues) {
    try {
      const invitation = await mutation.mutateAsync(values);
      onCreated(
        invitation.deliveryStatus === 'SENT'
          ? `Invitation sent to ${invitation.email}.`
          : `Invitation created for ${invitation.email}.`,
      );
      onOpenChange(false);
      form.reset();
    } catch {
      // A safe status-specific message is rendered in the open dialog.
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => !mutation.isPending && onOpenChange(nextOpen)}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="workspace-dialog-overlay fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px]" />
        <Dialog.Content className="workspace-dialog-content fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[min(calc(100vw-2rem),32rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-2xl border border-border bg-surface p-5 shadow-2xl outline-none sm:p-6">
          <div className="mb-5 flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="text-lg font-semibold text-foreground">
                Invite a member
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-muted-foreground">
                Invite someone to {workspaceName}. They must verify this email before joining.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close dialog"
                disabled={mutation.isPending}
              >
                <X className="size-4" />
              </Button>
            </Dialog.Close>
          </div>
          <form className="space-y-4" onSubmit={form.handleSubmit(submit)} noValidate>
            <div>
              <label
                htmlFor="invite-email"
                className="mb-1.5 block text-xs font-semibold text-foreground"
              >
                Email address
              </label>
              <input
                id="invite-email"
                type="email"
                autoComplete="email"
                maxLength={254}
                aria-invalid={Boolean(form.formState.errors.email)}
                aria-describedby={form.formState.errors.email ? 'invite-email-error' : undefined}
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none transition focus:border-primary/50 focus:ring-2 focus:ring-primary/15 aria-[invalid=true]:border-rose-500"
                {...form.register('email')}
              />
              {form.formState.errors.email && (
                <p id="invite-email-error" className="mt-1 text-xs text-rose-600" role="alert">
                  {form.formState.errors.email.message}
                </p>
              )}
            </div>
            <div>
              <label
                htmlFor="invite-role"
                className="mb-1.5 block text-xs font-semibold text-foreground"
              >
                Workspace role
              </label>
              <select
                id="invite-role"
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary/50 focus:ring-2 focus:ring-primary/15"
                {...form.register('role')}
              >
                {roleOptions.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
              <p className="mt-1 text-[11px] text-muted-foreground">
                Invitations expire in 24 hours unless your administrator configured another
                duration.
              </p>
            </div>
            {mutation.error && (
              <p
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200"
                role="alert"
              >
                {teamErrorMessage(mutation.error, 'The invitation could not be sent.')}
              </p>
            )}
            <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={mutation.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={mutation.isPending}>
                {mutation.isPending ? (
                  <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                ) : (
                  <UserPlus className="size-4" aria-hidden="true" />
                )}
                {mutation.isPending ? 'Sending invitation…' : 'Send invitation'}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
