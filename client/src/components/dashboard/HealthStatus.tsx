import { useQuery } from '@tanstack/react-query';
import { Activity, RefreshCw } from 'lucide-react';
import { fetchHealth, HealthRequestError } from '@/services/api';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ErrorState, LoadingSpinner } from '@/components/common/States';
import { cn } from '@/utils/cn';

export function HealthStatus() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: fetchHealth,
    refetchInterval: 30_000,
    retry: false,
  });
  const connected = health.data?.success === true && health.data.database === 'connected';
  const failure = health.error instanceof HealthRequestError ? health.error.kind : 'unexpected';
  const failureCopy = {
    network: {
      title: 'API is unreachable',
      description: 'Start the server and check VITE_API_URL to restore the connection.',
    },
    timeout: {
      title: 'API request timed out',
      description: 'The server did not respond in time. Try checking the connection again.',
    },
    rate_limited: {
      title: 'Health check rate-limited',
      description: 'The API is reachable. Wait briefly, then check the connection again.',
    },
    server_error: {
      title: 'API returned an error',
      description: 'The API responded with a server error. The database status is unknown.',
    },
    invalid_response: {
      title: 'Unexpected API response',
      description: 'The API response could not be validated, so database status is unknown.',
    },
    http_error: {
      title: 'Unexpected API response',
      description: 'The API returned an unexpected status. Database status is unknown.',
    },
    unexpected: {
      title: 'Health check failed',
      description: 'The API health response could not be read. Database status is unknown.',
    },
  }[failure];

  return (
    <Card className="p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-lg bg-muted text-muted-foreground">
            <Activity className="size-4" />
          </span>
          <div>
            <h2 className="text-xs font-semibold text-foreground">Backend connection</h2>
            <p className="mt-0.5 text-[10px] text-muted-foreground">API and database status</p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="-mr-1 -mt-1 size-8"
          onClick={() => void health.refetch()}
          aria-label="Refresh backend status"
        >
          <RefreshCw className={cn('size-3.5', health.isFetching && 'animate-spin')} />
        </Button>
      </div>
      <div className="mt-4">
        {health.isPending ? (
          <LoadingSpinner label="Checking connection" />
        ) : health.isError ? (
          <ErrorState
            title={failureCopy.title}
            description={failureCopy.description}
            onRetry={() => void health.refetch()}
          />
        ) : (
          <div className="flex items-center justify-between rounded-xl bg-muted/70 px-3 py-2.5">
            <span className="inline-flex items-center gap-2 text-xs font-medium text-foreground">
              <span
                className={cn('size-2 rounded-full', connected ? 'bg-emerald-500' : 'bg-amber-500')}
              />
              {connected ? 'All systems operational' : 'API available; database unavailable'}
            </span>
            <span className="text-[10px] capitalize text-muted-foreground">
              DB · {health.data.database}
            </span>
          </div>
        )}
        {health.data && !health.data.success && (
          <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
            {health.data.message}
          </p>
        )}
      </div>
    </Card>
  );
}
