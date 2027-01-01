import { useEffect, useState } from 'react';
import { ArrowLeft, BriefcaseBusiness, CalendarDays, LoaderCircle } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorState, Skeleton } from '@/components/common/States';
import { WorkspaceActions } from '@/components/workspaces/WorkspaceActions';
import {
  formatWorkspaceDate,
  workspaceErrorMessage,
  workspaceErrorStatus,
  workspaceInitials,
} from '@/components/workspaces/workspacePresentation';
import { useAuth } from '@/hooks/useAuth';
import { useWorkspace } from '@/hooks/useWorkspaces';
import { useWorkspaceSelection } from '@/hooks/useWorkspaceSelection';

export function WorkspaceDetailPage() {
  const { workspaceId } = useParams();
  const navigate = useNavigate();
  const { data: user } = useAuth();
  const userId = user?.id;
  const query = useWorkspace(userId, workspaceId);
  const selection = useWorkspaceSelection(userId);
  const selectWorkspace = selection.selectWorkspace;
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (query.data) selectWorkspace(query.data);
  }, [query.data, selectWorkspace]);

  if (query.isPending) {
    return (
      <div
        className="mx-auto max-w-4xl space-y-6"
        aria-label="Loading workspace details"
        role="status"
      >
        <Skeleton className="h-4 w-36" />
        <Skeleton className="h-12 w-3/4" />
        <Skeleton className="h-52 w-full rounded-2xl" />
      </div>
    );
  }

  if (query.isError && workspaceErrorStatus(query.error) === 404) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/workspaces">
            <ArrowLeft className="size-4" /> Back to workspaces
          </Link>
        </Button>
        <ErrorState
          title="Workspace not found"
          description="It may have been removed or you may no longer have access to it."
        />
      </div>
    );
  }

  if (query.isError || !query.data) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <Button variant="ghost" size="sm" asChild>
          <Link to="/workspaces">
            <ArrowLeft className="size-4" /> Back to workspaces
          </Link>
        </Button>
        <ErrorState
          title={
            workspaceErrorStatus(query.error) === 503
              ? 'Workspace temporarily unavailable'
              : 'Could not load workspace'
          }
          description={workspaceErrorMessage(query.error, 'Check your connection and try again.')}
          onRetry={() => void query.refetch()}
        />
      </div>
    );
  }

  const workspace = query.data;
  return (
    <div className="mx-auto max-w-4xl space-y-6 sm:space-y-8">
      <Button variant="ghost" size="sm" asChild className="-ml-2">
        <Link to="/workspaces">
          <ArrowLeft className="size-4" /> Back to workspaces
        </Link>
      </Button>
      {notice && (
        <p
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200"
          role="status"
          aria-live="polite"
        >
          {notice}
        </p>
      )}
      <Card className="overflow-hidden">
        <div className="border-b border-border bg-gradient-to-r from-indigo-50 via-violet-50 to-surface px-5 py-7 dark:from-indigo-950/35 dark:via-violet-950/25 dark:to-surface sm:px-8 sm:py-9">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-start gap-4">
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary/10 text-sm font-bold text-primary">
                {workspaceInitials(workspace.name)}
              </span>
              <div className="min-w-0">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <Badge className="border-primary/15 bg-primary/5 text-primary">
                    {workspace.role}
                  </Badge>
                  <span className="text-[11px] text-muted-foreground">/{workspace.slug}</span>
                </div>
                <h1 className="break-words text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                  {workspace.name}
                </h1>
                <p className="mt-2 max-w-2xl whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
                  {workspace.description || 'No description added yet.'}
                </p>
              </div>
            </div>
            {userId && (
              <WorkspaceActions
                userId={userId}
                workspace={workspace}
                onNotice={setNotice}
                onDeleted={() => navigate('/workspaces', { replace: true })}
              />
            )}
          </div>
        </div>
        <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-8">
          <div className="flex items-start gap-3 rounded-xl border border-border bg-background p-4">
            <CalendarDays className="mt-0.5 size-4 text-primary" />
            <div>
              <p className="text-xs font-semibold text-foreground">Created</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {formatWorkspaceDate(workspace.createdAt)}
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-xl border border-border bg-background p-4">
            <BriefcaseBusiness className="mt-0.5 size-4 text-primary" />
            <div>
              <p className="text-xs font-semibold text-foreground">Last updated</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {formatWorkspaceDate(workspace.updatedAt)}
              </p>
            </div>
          </div>
        </div>
      </Card>
      <section className="rounded-2xl border border-dashed border-border px-5 py-7 text-center sm:px-8">
        <h2 className="text-sm font-semibold text-foreground">Workspace details</h2>
        <p className="mx-auto mt-1.5 max-w-lg text-xs leading-5 text-muted-foreground">
          Project and membership management are future modules. This page shows the workspace data
          currently available from the API.
        </p>
      </section>
      {query.isFetching && (
        <span className="sr-only" role="status">
          <LoaderCircle className="animate-spin" /> Refreshing workspace
        </span>
      )}
    </div>
  );
}
