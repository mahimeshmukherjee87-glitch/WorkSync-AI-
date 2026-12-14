import { LoaderCircle, RotateCw } from 'lucide-react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';

function SessionLoading() {
  return (
    <div
      className="grid min-h-screen place-items-center bg-background px-6 text-foreground"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-3 rounded-2xl border border-border bg-surface px-5 py-4 text-sm text-muted-foreground shadow-card">
        <LoaderCircle className="size-5 animate-spin text-primary" aria-hidden="true" /> Checking
        your session…
      </div>
    </div>
  );
}

function SessionUnavailable({ retry }: { retry: () => void }) {
  return (
    <div className="grid min-h-screen place-items-center bg-background px-6 text-center text-foreground">
      <div className="max-w-sm rounded-2xl border border-border bg-surface p-7 shadow-card">
        <h1 className="font-display text-xl font-semibold">We couldn’t check your session</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Check your connection, then try again.
        </p>
        <button
          type="button"
          onClick={retry}
          className="mt-5 inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white hover:bg-primary/90"
        >
          <RotateCw className="size-4" aria-hidden="true" /> Try again
        </button>
      </div>
    </div>
  );
}

export function ProtectedRoute() {
  const location = useLocation();
  const auth = useAuth();
  const checkingInitialSession = auth.isPending || (!auth.isFetchedAfterMount && auth.isFetching);
  if (checkingInitialSession) return <SessionLoading />;
  if (auth.isError && !auth.data) return <SessionUnavailable retry={() => void auth.refetch()} />;
  if (!auth.data?.isEmailVerified) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }
  return <Outlet />;
}

export function PublicOnlyRoute() {
  const auth = useAuth();
  const checkingInitialSession = auth.isPending || (!auth.isFetchedAfterMount && auth.isFetching);
  if (checkingInitialSession) return <SessionLoading />;
  if (auth.isError && !auth.data) return <SessionUnavailable retry={() => void auth.refetch()} />;
  if (auth.data?.isEmailVerified) return <Navigate to="/dashboard" replace />;
  return <Outlet />;
}
