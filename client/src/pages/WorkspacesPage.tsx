import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BriefcaseBusiness,
  Search,
  Plus,
  ArrowUpRight,
  LoaderCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { EmptyState, ErrorState, Skeleton } from '@/components/common/States';
import { WorkspaceActions } from '@/components/workspaces/WorkspaceActions';
import { WorkspaceFormDialog } from '@/components/workspaces/WorkspaceFormDialog';
import {
  formatWorkspaceDate,
  workspaceErrorMessage,
  workspaceErrorStatus,
  workspaceInitials,
} from '@/components/workspaces/workspacePresentation';
import { useAuth } from '@/hooks/useAuth';
import { useWorkspaces } from '@/hooks/useWorkspaces';
import { useWorkspaceSelection } from '@/hooks/useWorkspaceSelection';
import type { Workspace } from '@/services/workspaceApi';

const PAGE_SIZE = 20;

function WorkspaceSkeletons() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Loading workspaces">
      {Array.from({ length: 6 }, (_, index) => (
        <Card key={index} className="min-h-52 p-5">
          <div className="flex items-start justify-between">
            <Skeleton className="size-11 rounded-xl" />
            <Skeleton className="h-8 w-8 rounded-lg" />
          </div>
          <Skeleton className="mt-5 h-4 w-2/3" />
          <Skeleton className="mt-3 h-3 w-full" />
          <Skeleton className="mt-2 h-3 w-4/5" />
          <Skeleton className="mt-6 h-9 w-32 rounded-xl" />
        </Card>
      ))}
    </div>
  );
}

function WorkspaceCard({
  workspace,
  userId,
  index,
  onNotice,
  onDeleted,
}: {
  workspace: Workspace;
  userId: string;
  index: number;
  onNotice: (message: string) => void;
  onDeleted: () => void;
}) {
  const selection = useWorkspaceSelection(userId);
  return (
    <Card
      className="workspace-card-enter group flex min-h-[226px] min-w-0 flex-col p-5 transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-lg focus-within:border-primary/30"
      style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}
    >
      <div className="flex items-start justify-between gap-3">
        <span className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-indigo-100 to-violet-100 text-sm font-bold text-primary dark:from-indigo-400/15 dark:to-violet-400/15">
          {workspaceInitials(workspace.name)}
        </span>
        <div className="flex items-center gap-1">
          <Badge className="border-primary/15 bg-primary/5 text-primary">{workspace.role}</Badge>
          <WorkspaceActions
            userId={userId}
            workspace={workspace}
            onNotice={onNotice}
            onDeleted={onDeleted}
          />
        </div>
      </div>
      <h2 className="mt-4 truncate text-base font-semibold tracking-tight text-foreground">
        {workspace.name}
      </h2>
      <p className="mt-1 line-clamp-2 min-h-10 [overflow-wrap:anywhere] text-sm leading-5 text-muted-foreground">
        {workspace.description || 'No description added yet.'}
      </p>
      <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-4 text-[10px] text-muted-foreground">
        <span>Created {formatWorkspaceDate(workspace.createdAt)}</span>
        {workspace.updatedAt !== workspace.createdAt && (
          <span>Updated {formatWorkspaceDate(workspace.updatedAt)}</span>
        )}
      </div>
      <Button
        variant="outline"
        size="sm"
        className="mt-4 w-fit"
        asChild
        onClick={() => selection.selectWorkspace(workspace)}
      >
        <Link to={`/workspaces/${workspace.id}`}>
          Open workspace <ArrowUpRight className="size-3.5" />
        </Link>
      </Button>
    </Card>
  );
}

export function WorkspacesPage() {
  const { data: user } = useAuth();
  const userId = user?.id;
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const query = useWorkspaces(userId, page, PAGE_SIZE);
  const selection = useWorkspaceSelection(userId);
  const pagination = query.data?.pagination;
  const visibleWorkspaces = useMemo(() => {
    const normalized = search.trim().toLocaleLowerCase();
    if (!normalized) return query.data?.workspaces ?? [];
    return (query.data?.workspaces ?? []).filter((workspace) =>
      `${workspace.name} ${workspace.description}`.toLocaleLowerCase().includes(normalized),
    );
  }, [query.data?.workspaces, search]);

  function created(workspace: Workspace) {
    selection.selectWorkspace(workspace);
    setPage(1);
    setSearch('');
    setNotice('Workspace created. You are its OWNER.');
  }

  return (
    <div className="mx-auto max-w-7xl space-y-6 sm:space-y-7">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs text-muted-foreground">
            <BriefcaseBusiness className="size-4 text-primary" /> Workspace directory
          </div>
          <h1 className="text-[26px] font-semibold tracking-tight text-foreground sm:text-[30px]">
            My Workspaces
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Browse the workspaces you can access and manage the ones you own.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="size-4" /> Create workspace
        </Button>
      </header>

      {notice && (
        <p
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200"
          role="status"
          aria-live="polite"
        >
          {notice}
        </p>
      )}

      <section aria-label="Workspace list" className="space-y-4">
        <div className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground" aria-live="polite">
            {query.data
              ? `${pagination?.total ?? 0} workspace${pagination?.total === 1 ? '' : 's'} available`
              : 'Loading your workspaces'}
          </p>
          <label className="relative block w-full sm:w-72">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              aria-label="Search this page of workspaces"
              className="workspace-search h-10 w-full rounded-xl border border-border bg-surface pl-9 pr-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/50 focus:ring-2 focus:ring-primary/10"
              placeholder="Search this page…"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        </div>

        {query.isPending && <WorkspaceSkeletons />}
        {query.isError && (
          <ErrorState
            title={
              workspaceErrorStatus(query.error) === 503
                ? 'Workspaces temporarily unavailable'
                : 'Could not load workspaces'
            }
            description={workspaceErrorMessage(
              query.error,
              'Check your connection and try loading the list again.',
            )}
            onRetry={() => void query.refetch()}
          />
        )}
        {query.data && query.data.workspaces.length === 0 && (
          <EmptyState
            title="No workspaces yet"
            description="Create a workspace to give your team a shared place to organize work."
          />
        )}
        {query.data && query.data.workspaces.length > 0 && visibleWorkspaces.length === 0 && (
          <EmptyState
            title="No matches on this page"
            description="Try another search term or move to a different page. Search only checks the currently loaded page."
          />
        )}
        {visibleWorkspaces.length > 0 && (
          <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {visibleWorkspaces.map((workspace, index) => (
              <WorkspaceCard
                key={workspace.id}
                workspace={workspace}
                userId={userId!}
                index={index}
                onNotice={setNotice}
                onDeleted={() => {
                  if (page > 1 && (query.data?.workspaces.length ?? 0) <= 1) {
                    setPage((current) => Math.max(1, current - 1));
                  }
                }}
              />
            ))}
          </div>
        )}
        {pagination && pagination.totalPages > 1 && (
          <nav
            aria-label="Workspace pages"
            className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-xs text-muted-foreground">
              Page {pagination.page} of {pagination.totalPages} · {pagination.total} workspaces
            </p>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                disabled={page <= 1 || query.isFetching}
              >
                <ArrowLeft className="size-3.5" /> Previous
              </Button>
              <span
                className="min-w-8 text-center text-xs font-medium text-foreground"
                aria-current="page"
              >
                {page}
              </span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setPage((current) => Math.min(pagination.totalPages, current + 1))}
                disabled={page >= pagination.totalPages || query.isFetching}
              >
                Next <ArrowRight className="size-3.5" />
              </Button>
            </div>
          </nav>
        )}
        {query.isFetching && !query.isPending && (
          <span className="sr-only" role="status">
            <LoaderCircle className="animate-spin" /> Updating workspace list
          </span>
        )}
      </section>

      {userId && (
        <WorkspaceFormDialog
          userId={userId}
          open={createOpen}
          onOpenChange={setCreateOpen}
          onCreated={created}
        />
      )}
    </div>
  );
}
