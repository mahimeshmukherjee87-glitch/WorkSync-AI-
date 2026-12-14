import { ArrowLeft, Command, SearchX } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-6 text-center text-foreground">
      <Link
        to="/dashboard"
        className="absolute left-6 top-6 inline-flex items-center gap-2 text-sm font-bold tracking-tight"
      >
        <span className="grid size-8 place-items-center rounded-lg bg-gradient-to-br from-indigo-600 to-violet-500 text-white">
          <Command className="size-4" />
        </span>{' '}
        WorkSync<span className="-ml-2 text-primary">AI</span>
      </Link>
      <span className="mb-5 grid size-16 place-items-center rounded-2xl bg-muted text-muted-foreground">
        <SearchX className="size-7" />
      </span>
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-primary">Error 404</p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
        This page has gone off track.
      </h1>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-muted-foreground">
        We couldn’t find the page you were looking for. It may have moved, or the link may be out of
        date.
      </p>
      <Button asChild className="mt-7">
        <Link to="/dashboard">
          <ArrowLeft className="size-4" /> Back to dashboard
        </Link>
      </Button>
    </main>
  );
}
