import { AlertCircle, Inbox, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function LoadingSpinner({ label = 'Loading' }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-2 text-sm text-muted-foreground" role="status">
      <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-muted ${className}`} aria-hidden="true" />;
}

export function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border px-6 py-12 text-center">
      <span className="mb-3 grid size-11 place-items-center rounded-2xl bg-muted text-muted-foreground">
        <Inbox className="size-5" aria-hidden="true" />
      </span>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{description}</p>
    </div>
  );
}

export function ErrorState({
  title,
  description,
  onRetry,
}: {
  title: string;
  description: string;
  onRetry?: () => void;
}) {
  return (
    <div
      className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-left dark:border-rose-900/70 dark:bg-rose-950/30"
      role="alert"
    >
      <AlertCircle
        className="mt-0.5 size-4 shrink-0 text-rose-600 dark:text-rose-400"
        aria-hidden="true"
      />
      <div>
        <p className="text-sm font-semibold text-rose-900 dark:text-rose-200">{title}</p>
        <p className="mt-1 text-sm text-rose-800/80 dark:text-rose-300/80">{description}</p>
        {onRetry && (
          <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
            Try again
          </Button>
        )}
      </div>
    </div>
  );
}
