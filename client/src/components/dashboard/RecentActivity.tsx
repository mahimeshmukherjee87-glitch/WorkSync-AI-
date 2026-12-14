import { ArrowRight, MessageCircle, Plus, Check } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { mockActivity } from '@/data/dashboard';

const colors = {
  blue: 'bg-blue-100 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300',
  violet: 'bg-violet-100 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300',
  rose: 'bg-rose-100 text-rose-700 dark:bg-rose-400/15 dark:text-rose-300',
};

export function RecentActivity() {
  return (
    <Card>
      <CardHeader>
        <div>
          <CardTitle>Recent activity</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">The latest updates from your team.</p>
        </div>
        <Link to="/team" className="text-xs font-semibold text-primary hover:underline">
          See all
        </Link>
      </CardHeader>
      <CardContent className="pt-4">
        <div className="space-y-4">
          {mockActivity.map((activity) => {
            const Icon =
              activity.action === 'completed'
                ? Check
                : activity.action === 'commented on'
                  ? MessageCircle
                  : Plus;
            return (
              <div key={`${activity.initials}-${activity.target}`} className="flex gap-3">
                <span
                  className={`grid size-8 shrink-0 place-items-center rounded-full text-[9px] font-bold ${colors[activity.color as keyof typeof colors]}`}
                >
                  {activity.initials}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    <span className="font-semibold text-foreground">{activity.name}</span>{' '}
                    {activity.action}{' '}
                    <span className="font-medium text-foreground">{activity.target}</span>
                  </p>
                  <p className="mt-1 text-[10px] text-muted-foreground/80">{activity.time}</p>
                </div>
                <span className="mt-1 grid size-6 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground">
                  <Icon className="size-3" />
                </span>
              </div>
            );
          })}
        </div>
        <Link
          to="/team"
          className="mt-4 flex items-center justify-center gap-1 border-t border-border pt-3 text-[11px] font-semibold text-muted-foreground transition-colors hover:text-primary"
        >
          View team activity <ArrowRight className="size-3" />
        </Link>
      </CardContent>
    </Card>
  );
}
