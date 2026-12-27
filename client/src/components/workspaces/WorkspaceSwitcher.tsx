import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ArrowDown, BriefcaseBusiness, Check, LoaderCircle, Plus } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { useWorkspaceSelection } from '@/hooks/useWorkspaceSelection';
import {
  workspaceInitials,
  workspaceErrorMessage,
} from '@/components/workspaces/workspacePresentation';

interface WorkspaceSwitcherProps {
  compact: boolean;
  onNavigate?: () => void;
}

export function WorkspaceSwitcher({ compact, onNavigate }: WorkspaceSwitcherProps) {
  const auth = useAuth();
  const userId = auth.data?.id;
  const selection = useWorkspaceSelection(userId);
  const navigate = useNavigate();
  const active = selection.activeWorkspace;

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          className={`mb-5 flex h-[54px] shrink-0 items-center gap-3 rounded-xl border border-border/90 bg-background text-left transition-[background-color,border-color,box-shadow,width,padding] duration-200 hover:border-primary/25 hover:bg-muted/70 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 ${compact ? 'mx-auto h-9 w-9 justify-center gap-0 rounded-lg p-0' : 'w-full px-2.5'}`}
          type="button"
          aria-label={
            active ? `Switch workspace, current ${active.name}, ${active.role}` : 'Switch workspace'
          }
          title={compact ? (active?.name ?? 'No workspace selected') : undefined}
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-[11px] font-bold text-primary">
            {active ? workspaceInitials(active.name) : <BriefcaseBusiness className="size-4" />}
          </span>
          <span className="sidebar-label min-w-0 flex-1" data-compact={compact}>
            <span className="block truncate text-xs font-semibold text-foreground">
              {selection.isPending ? 'Loading workspaces…' : (active?.name ?? 'No workspaces yet')}
            </span>
            <span className="block truncate text-[10px] text-muted-foreground">
              {active ? active.role : 'Create your first workspace'}
            </span>
          </span>
          <ArrowDown
            className="sidebar-label size-3.5 shrink-0 text-muted-foreground"
            data-compact={compact}
            aria-hidden="true"
          />
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="start"
          sideOffset={7}
          className="z-50 w-[min(17rem,calc(100vw-2rem))] rounded-xl border border-border bg-surface p-1.5 shadow-xl outline-none"
        >
          <p className="px-2.5 py-2 text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Your workspaces
          </p>
          {selection.isPending && (
            <p
              className="flex items-center gap-2 px-2.5 py-3 text-xs text-muted-foreground"
              role="status"
            >
              <LoaderCircle className="size-3.5 animate-spin" /> Loading workspaces
            </p>
          )}
          {selection.isError && (
            <p className="px-2.5 py-2 text-xs text-rose-700" role="alert">
              {workspaceErrorMessage(selection.error, 'Workspace list unavailable.')}
            </p>
          )}
          {!selection.isPending && !selection.isError && selection.data?.length === 0 && (
            <p className="px-2.5 py-3 text-xs text-muted-foreground">
              No workspaces yet. Create one to get started.
            </p>
          )}
          {selection.data?.map((workspace) => (
            <DropdownMenu.Item
              key={workspace.id}
              onSelect={() => {
                selection.selectWorkspace(workspace);
                onNavigate?.();
                navigate(`/workspaces/${workspace.id}`);
              }}
              className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-foreground outline-none hover:bg-muted focus:bg-muted"
            >
              <span className="grid size-7 shrink-0 place-items-center rounded-md bg-primary/10 text-[9px] font-bold text-primary">
                {workspaceInitials(workspace.name)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{workspace.name}</span>
                <span className="block text-[10px] text-muted-foreground">{workspace.role}</span>
              </span>
              {workspace.id === active?.id && (
                <Check className="size-3.5 text-primary" aria-label="Selected" />
              )}
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Separator className="my-1 h-px bg-border" />
          <DropdownMenu.Item asChild>
            <Link
              to="/workspaces"
              onClick={onNavigate}
              className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-primary outline-none hover:bg-primary/5 focus:bg-primary/5"
            >
              <Plus className="size-3.5" /> Create or manage workspaces
            </Link>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
