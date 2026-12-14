import { ArrowUpRight, CalendarDays, CircleCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { mockProjects } from '@/data/dashboard';

const projectColors = {
  violet: 'bg-violet-100 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300',
  blue: 'bg-blue-100 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300',
  amber: 'bg-amber-100 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300',
};

export function RecentProjects() {
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Recent projects</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            A snapshot of what your team is building.
          </p>
        </div>
        <Link
          to="/projects"
          className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
        >
          View all <ArrowUpRight className="size-3.5" />
        </Link>
      </CardHeader>
      <CardContent className="space-y-0 pt-4">
        {mockProjects.map((project, index) => (
          <div
            key={project.id}
            className={`flex items-center gap-3 py-3.5 ${index < mockProjects.length - 1 ? 'border-b border-border/70' : ''}`}
          >
            <div
              className={`grid size-10 shrink-0 place-items-center rounded-xl text-[11px] font-bold ${projectColors[project.color as keyof typeof projectColors]}`}
            >
              {project.initials}
            </div>
            <div className="min-w-0 flex-1">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-foreground">{project.name}</p>
                  <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
                    {project.description}
                  </p>
                </div>
                <span className="shrink-0 text-[10px] font-semibold text-foreground">
                  {project.progress}%
                </span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-violet-500 transition-all"
                  style={{ width: `${project.progress}%` }}
                  role="progressbar"
                  aria-label={`${project.name} progress`}
                  aria-valuenow={project.progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                />
              </div>
              <div className="mt-2 flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                  <CircleCheck className="size-3" /> {project.completedTasks}/{project.totalTasks}{' '}
                  tasks
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
                  <CalendarDays className="size-3" /> Due {project.due}
                </span>
              </div>
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
