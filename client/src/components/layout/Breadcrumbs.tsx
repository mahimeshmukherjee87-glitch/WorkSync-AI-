import { ChevronRight, Home } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { navigationItems } from '@/components/layout/navigation';

export function Breadcrumbs() {
  const { pathname } = useLocation();
  const current = navigationItems.find((item) => item.to === pathname);
  const segments = pathname.split('/').filter(Boolean);
  const label = current?.label ?? segments.at(-1)?.replaceAll('-', ' ') ?? 'Dashboard';

  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex items-center gap-2 text-xs">
        <li>
          <Link
            to="/dashboard"
            className="inline-flex items-center gap-1.5 text-muted-foreground transition-[color,transform] duration-200 hover:scale-105 hover:text-foreground"
          >
            <Home className="size-3.5" />
            <span className="sr-only">Home</span>
          </Link>
        </li>
        <li aria-hidden="true">
          <ChevronRight className="size-3 text-muted-foreground/60" />
        </li>
        <li
          aria-current="page"
          className="truncate font-medium capitalize text-foreground transition-colors duration-200"
        >
          {label}
        </li>
      </ol>
    </nav>
  );
}
