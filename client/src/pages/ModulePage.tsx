import type { LucideIcon } from 'lucide-react';
import { ArrowLeft, ArrowRight, Clock3, Sparkles } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';

interface ModulePageProps {
  title: string;
  description: string;
  icon: LucideIcon;
}

export function ModulePage({ title, description, icon: Icon }: ModulePageProps) {
  return (
    <div className="mx-auto max-w-4xl py-5 sm:py-10">
      <Link
        to="/dashboard"
        className="mb-8 inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-3.5" /> Back to dashboard
      </Link>
      <div className="mb-6 flex items-center gap-4">
        <span className="grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-indigo-100 to-violet-100 text-primary dark:from-indigo-400/15 dark:to-violet-400/15">
          <Icon className="size-6" />
        </span>
        <div>
          <Badge className="mb-1.5 border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            Coming in a future phase
          </Badge>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            {title}
          </h1>
        </div>
      </div>
      <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">{description}</p>
      <Card className="mt-8 overflow-hidden">
        <div className="border-b border-border bg-muted/40 px-5 py-4 sm:px-7">
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <Clock3 className="size-4 text-primary" /> Part of the WorkSync AI roadmap
          </div>
        </div>
        <div className="px-5 py-8 sm:px-7 sm:py-10">
          <span className="mb-4 grid size-10 place-items-center rounded-xl bg-primary/10 text-primary">
            <Sparkles className="size-5" />
          </span>
          <h2 className="text-lg font-semibold text-foreground">
            A better way to work together is on its way.
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted-foreground">
            This area is reserved for {title.toLowerCase()}. The Phase 1 foundation is in place;
            this module will arrive in a later development phase.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Button asChild>
              <Link to="/dashboard">Return to dashboard</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to="/ai/assistant">
                Explore the AI assistant preview <ArrowRight className="size-3.5" />
              </Link>
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
