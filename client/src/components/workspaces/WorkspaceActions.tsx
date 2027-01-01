import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { LoaderCircle, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useDeleteWorkspace } from '@/hooks/useWorkspaces';
import { workspaceErrorMessage } from '@/components/workspaces/workspacePresentation';
import { WorkspaceFormDialog } from '@/components/workspaces/WorkspaceFormDialog';
import type { Workspace } from '@/services/workspaceApi';

interface WorkspaceActionsProps {
  userId: string;
  workspace: Workspace;
  onDeleted?: () => void;
  onUpdated?: (workspace: Workspace) => void;
  onNotice?: (message: string) => void;
}

export function WorkspaceActions({
  userId,
  workspace,
  onDeleted,
  onUpdated,
  onNotice,
}: WorkspaceActionsProps) {
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const remove = useDeleteWorkspace(userId);
  const canEdit = workspace.role === 'OWNER' || workspace.role === 'ADMIN';
  const canDelete = workspace.role === 'OWNER';
  if (!canEdit && !canDelete) return null;

  async function confirmDelete() {
    try {
      await remove.mutateAsync(workspace.id);
      setDeleteOpen(false);
      onNotice?.('Workspace removed from your active workspaces.');
      onDeleted?.();
    } catch {
      // The confirmation dialog displays a safe status-specific message.
    }
  }

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Actions for ${workspace.name}`}>
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={6}
            className="z-50 min-w-40 rounded-xl border border-border bg-surface p-1.5 shadow-xl outline-none"
          >
            {canEdit && (
              <DropdownMenu.Item
                onSelect={() => setEditOpen(true)}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-foreground outline-none hover:bg-muted focus:bg-muted"
              >
                <Pencil className="size-3.5" /> Edit workspace
              </DropdownMenu.Item>
            )}
            {canDelete && (
              <DropdownMenu.Item
                onSelect={() => setDeleteOpen(true)}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs text-rose-700 outline-none hover:bg-rose-50 focus:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/40 dark:focus:bg-rose-950/40"
              >
                <Trash2 className="size-3.5" /> Delete workspace
              </DropdownMenu.Item>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {canEdit && (
        <WorkspaceFormDialog
          userId={userId}
          workspace={workspace}
          open={editOpen}
          onOpenChange={setEditOpen}
          onSaved={(saved) => {
            onUpdated?.(saved);
            onNotice?.('Workspace updated.');
          }}
        />
      )}
      {canDelete && (
        <Dialog.Root
          open={deleteOpen}
          onOpenChange={(open) => !remove.isPending && setDeleteOpen(open)}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="workspace-dialog-overlay fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px]" />
            <Dialog.Content
              role="alertdialog"
              aria-describedby="delete-workspace-description"
              className="workspace-dialog-content fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[min(calc(100vw-2rem),27rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-2xl border border-border bg-surface p-5 shadow-2xl outline-none sm:p-6"
            >
              <Dialog.Title className="text-lg font-semibold text-foreground">
                Delete {workspace.name}?
              </Dialog.Title>
              <Dialog.Description
                id="delete-workspace-description"
                className="mt-2 text-sm leading-6 text-muted-foreground"
              >
                This workspace will be removed from your active workspace list. Its record is
                retained by the service as a soft-deleted workspace.
              </Dialog.Description>
              {remove.error && (
                <p
                  className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200"
                  role="alert"
                >
                  {workspaceErrorMessage(remove.error, 'Workspace could not be deleted.')}
                </p>
              )}
              <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  variant="outline"
                  onClick={() => setDeleteOpen(false)}
                  disabled={remove.isPending}
                >
                  Cancel
                </Button>
                <Button
                  className="bg-rose-600 hover:bg-rose-700 focus-visible:ring-rose-600"
                  onClick={() => void confirmDelete()}
                  disabled={remove.isPending}
                >
                  {remove.isPending && (
                    <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                  )}
                  {remove.isPending ? 'Removing…' : 'Delete workspace'}
                </Button>
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </>
  );
}
