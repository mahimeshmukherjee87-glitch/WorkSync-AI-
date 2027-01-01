import { useEffect } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { zodResolver } from '@hookform/resolvers/zod';
import { LoaderCircle, X } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { useCreateWorkspace, useUpdateWorkspace } from '@/hooks/useWorkspaces';
import { workspaceErrorMessage } from '@/components/workspaces/workspacePresentation';
import type { Workspace } from '@/services/workspaceApi';

const workspaceFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Name must contain at least 2 characters.')
    .max(80, 'Name cannot exceed 80 characters.'),
  description: z.string().trim().max(500, 'Description cannot exceed 500 characters.'),
});
type WorkspaceFormValues = z.infer<typeof workspaceFormSchema>;

interface WorkspaceFormDialogProps {
  userId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspace?: Workspace;
  onCreated?: (workspace: Workspace) => void;
  onSaved?: (workspace: Workspace) => void;
}

export function WorkspaceFormDialog({
  userId,
  open,
  onOpenChange,
  workspace,
  onCreated,
  onSaved,
}: WorkspaceFormDialogProps) {
  const editing = Boolean(workspace);
  const create = useCreateWorkspace(userId);
  const update = useUpdateWorkspace(userId);
  const mutation = editing ? update : create;
  const resetMutation = mutation.reset;
  const form = useForm<WorkspaceFormValues>({
    resolver: zodResolver(workspaceFormSchema),
    defaultValues: { name: workspace?.name ?? '', description: workspace?.description ?? '' },
  });
  const descriptionValue = useWatch({ control: form.control, name: 'description' });

  useEffect(() => {
    if (open) {
      form.reset({ name: workspace?.name ?? '', description: workspace?.description ?? '' });
      resetMutation();
    }
  }, [form, open, resetMutation, workspace]);

  async function submit(values: WorkspaceFormValues) {
    try {
      if (workspace) {
        const saved = await update.mutateAsync({ workspaceId: workspace.id, input: values });
        onSaved?.(saved);
      } else {
        const created = await create.mutateAsync(values);
        onCreated?.(created);
      }
      form.reset();
      onOpenChange(false);
    } catch {
      // Mutation failures stay in this dialog and are presented without server internals.
    }
  }

  const error = mutation.error;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => !mutation.isPending && onOpenChange(nextOpen)}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="workspace-dialog-overlay fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out" />
        <Dialog.Content className="workspace-dialog-content fixed left-1/2 top-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[min(calc(100vw-2rem),32rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-2xl border border-border bg-surface p-5 shadow-2xl outline-none data-[state=open]:animate-in data-[state=closed]:animate-out sm:p-6">
          <div className="mb-5 flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="text-lg font-semibold tracking-tight text-foreground">
                {editing ? 'Edit workspace' : 'Create workspace'}
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-muted-foreground">
                {editing
                  ? 'Update the name or description for this workspace.'
                  : 'Create a shared space for your team. You will be its owner.'}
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
                htmlFor="workspace-name"
                className="mb-1.5 block text-xs font-semibold text-foreground"
              >
                Workspace name
              </label>
              <input
                id="workspace-name"
                autoFocus
                maxLength={80}
                aria-invalid={Boolean(form.formState.errors.name)}
                aria-describedby={form.formState.errors.name ? 'workspace-name-error' : undefined}
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none transition focus:border-primary/50 focus:ring-2 focus:ring-primary/15 aria-[invalid=true]:border-rose-500"
                {...form.register('name')}
              />
              {form.formState.errors.name && (
                <p id="workspace-name-error" className="mt-1 text-xs text-rose-600" role="alert">
                  {form.formState.errors.name.message}
                </p>
              )}
            </div>
            <div>
              <label
                htmlFor="workspace-description"
                className="mb-1.5 block text-xs font-semibold text-foreground"
              >
                Description <span className="font-normal text-muted-foreground">(optional)</span>
              </label>
              <textarea
                id="workspace-description"
                rows={4}
                maxLength={500}
                aria-invalid={Boolean(form.formState.errors.description)}
                aria-describedby={
                  form.formState.errors.description ? 'workspace-description-error' : undefined
                }
                className="w-full resize-y rounded-xl border border-border bg-background px-3 py-2.5 text-sm text-foreground outline-none transition focus:border-primary/50 focus:ring-2 focus:ring-primary/15 aria-[invalid=true]:border-rose-500"
                {...form.register('description')}
              />
              <div className="mt-1 flex justify-between gap-3 text-[11px] text-muted-foreground">
                {form.formState.errors.description ? (
                  <span id="workspace-description-error" className="text-rose-600" role="alert">
                    {form.formState.errors.description.message}
                  </span>
                ) : (
                  <span>Keep the purpose clear for your team.</span>
                )}
                <span>{descriptionValue.length}/500</span>
              </div>
            </div>
            {error && (
              <p
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200"
                role="alert"
              >
                {workspaceErrorMessage(
                  error,
                  `Workspace could not be ${editing ? 'updated' : 'created'}.`,
                )}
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
                {mutation.isPending && (
                  <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                )}
                {mutation.isPending
                  ? editing
                    ? 'Saving…'
                    : 'Creating…'
                  : editing
                    ? 'Save changes'
                    : 'Create workspace'}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
