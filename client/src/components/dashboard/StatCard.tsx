import type { LucideIcon } from 'lucide-react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/utils/cn';

interface StatCardProps {
  label: string;
  value: string;
  change: string;
  trend?: 'up' | 'down';
  icon: LucideIcon;
  accent: 'violet' | 'blue' | 'green' | 'rose';
}

const accents = {
  violet: 'bg-violet-100 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300',
  blue: 'bg-blue-100 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300',
  green: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300',
  rose: 'bg-rose-100 text-rose-700 dark:bg-rose-400/15 dark:text-rose-300',
};

export function StatCard({
  label,
  value,
  change,
  trend = 'up',
  icon: Icon,
  accent,
}: StatCardProps) {
  const TrendIcon = trend === 'up' ? ArrowUpRight : ArrowDownRight;
  return (
    <Card className="group transition-all duration-200 hover:-translate-y-0.5 hover:shadow-soft">
      <CardContent className="p-4 sm:p-5">
        <div className="mb-5 flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">{label}</span>
          <span
            className={cn(
              'grid size-9 place-items-center rounded-xl transition-transform group-hover:scale-105',
              accents[accent],
            )}
          >
            <Icon className="size-[18px]" aria-hidden="true" />
          </span>
        </div>
        <div className="flex items-end justify-between gap-2">
          <span className="text-[26px] font-semibold leading-none tracking-tight text-foreground">
            {value}
          </span>
          <span
            className={cn(
              'inline-flex items-center gap-0.5 rounded-md px-1.5 py-1 text-[10px] font-semibold',
              trend === 'up'
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
            )}
          >
            <TrendIcon className="size-3" aria-hidden="true" /> {change}
          </span>
        </div>
        <p className="mt-2 text-[10px] text-muted-foreground">vs. last month</p>
      </CardContent>
    </Card>
  );
}
