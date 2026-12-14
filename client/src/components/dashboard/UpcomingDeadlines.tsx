import { ArrowUpRight, CalendarClock, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { mockDeadlines } from '@/data/dashboard';
import { cn } from '@/utils/cn';

const dateTones = {
  urgent:
    'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300',
  soon: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300',
  normal: 'border-border bg-muted text-muted-foreground',
};

export function UpcomingDeadlines() {
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Upcoming deadlines</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            Keep the next few milestones in view.
          </p>
        </div>
        <Link
          to="/calendar"
          className="grid size-8 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          aria-label="Open calendar"
        >
          <ArrowUpRight className="size-4" />
        </Link>
      </CardHeader>
      <CardContent className="pt-4">
        <div className="space-y-2.5">
          {mockDeadlines.map((deadline) => (
            <Link
              key={deadline.title}
              to="/tasks"
              className="group flex items-center gap-3 rounded-xl border border-transparent p-2 transition-colors hover:border-border hover:bg-muted/50"
            >
              <div
                className={cn(
                  'grid size-10 shrink-0 place-items-center rounded-xl border text-center',
                  dateTones[deadline.tone],
                )}
              >
                <span className="text-[9px] font-bold leading-none tracking-wide">
                  {deadline.month}
                </span>
                <span className="mt-0.5 text-sm font-semibold leading-none">{deadline.day}</span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-foreground">{deadline.title}</p>
                <p className="mt-1 truncate text-[10px] text-muted-foreground">
                  {deadline.project} <span className="px-1">·</span> {deadline.date}
                </p>
              </div>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5" />
            </Link>
          ))}
        </div>
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-muted/70 px-3 py-2.5 text-[10px] text-muted-foreground">
          <CalendarClock className="size-3.5 shrink-0" />
          <span>3 of 7 upcoming tasks are due this week.</span>
        </div>
      </CardContent>
    </Card>
  );
}
