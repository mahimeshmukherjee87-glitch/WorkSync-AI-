import {
  ArrowRight,
  CheckCircle2,
  CircleAlert,
  FolderKanban,
  ListTodo,
  Plus,
  Sparkles,
  Target,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { AssistantPreview } from '@/components/dashboard/AssistantPreview';
import { HealthStatus } from '@/components/dashboard/HealthStatus';
import { RecentActivity } from '@/components/dashboard/RecentActivity';
import { RecentProjects } from '@/components/dashboard/RecentProjects';
import { StatCard } from '@/components/dashboard/StatCard';
import { UpcomingDeadlines } from '@/components/dashboard/UpcomingDeadlines';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useAuth } from '@/hooks/useAuth';

const formattedDate = new Intl.DateTimeFormat('en', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
}).format(new Date());

export function DashboardPage() {
  const { data: user } = useAuth();
  const firstName = user?.name.trim().split(/\s+/)[0] ?? 'there';
  return (
    <div className="space-y-6 sm:space-y-7">
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <Badge className="border-primary/15 bg-primary/5 text-primary">DEMO WORKSPACE</Badge>
            <span className="text-[11px] text-muted-foreground">{formattedDate}</span>
          </div>
          <h1 className="text-[26px] font-semibold tracking-tight text-foreground sm:text-[30px]">
            Good morning, {firstName} <span aria-hidden="true">✦</span>
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Here’s what’s happening across your workspace today.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" asChild>
            <Link to="/projects">
              <FolderKanban className="size-4" /> Browse projects
            </Link>
          </Button>
          <Button asChild>
            <Link to="/tasks">
              <Plus className="size-4" /> New task
            </Link>
          </Button>
        </div>
      </section>

      <section
        aria-label="Workspace overview"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4"
      >
        <StatCard
          label="Total projects"
          value="12"
          change="2"
          icon={FolderKanban}
          accent="violet"
        />
        <StatCard label="Open tasks" value="48" change="8.2%" icon={ListTodo} accent="blue" />
        <StatCard
          label="Completed tasks"
          value="86"
          change="12.5%"
          icon={CheckCircle2}
          accent="green"
        />
        <StatCard
          label="Overdue tasks"
          value="4"
          change="2"
          trend="down"
          icon={CircleAlert}
          accent="rose"
        />
      </section>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(340px,0.95fr)] xl:gap-5">
        <div className="space-y-4 xl:space-y-5">
          <RecentProjects />
          <UpcomingDeadlines />
        </div>
        <div className="space-y-4 xl:space-y-5">
          <AssistantPreview />
          <RecentActivity />
          <HealthStatus />
        </div>
      </div>

      <section className="grid gap-4 sm:grid-cols-[1fr_auto] sm:items-center">
        <div className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-4 shadow-card sm:p-5">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-indigo-50 text-indigo-700 dark:bg-indigo-400/10 dark:text-indigo-300">
            <Target className="size-[18px]" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-foreground">Your week is taking shape</p>
            <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
              You have 3 milestones coming up. A little planning now can keep the team in sync.
            </p>
          </div>
          <Link
            to="/calendar"
            className="ml-auto hidden shrink-0 items-center gap-1 text-[11px] font-semibold text-primary sm:inline-flex"
          >
            View calendar <ArrowRight className="size-3" />
          </Link>
        </div>
        <Link
          to="/ai/planner"
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-primary/20 bg-primary/5 px-4 text-xs font-semibold text-primary transition-colors hover:bg-primary/10"
        >
          <Sparkles className="size-4" /> Plan with AI
        </Link>
      </section>
      <p className="text-center text-[10px] text-muted-foreground">
        Dashboard figures are sample workspace data for Phase 1.
      </p>
    </div>
  );
}
