import { useLayoutEffect, useRef, useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { NavLink, useLocation } from 'react-router-dom';
import { ArrowDown, ChevronsLeft, Command, Plus, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { navigationItems, groupLabels, type NavItem } from '@/components/layout/navigation';
import { useAppDispatch, useAppSelector } from '@/hooks/redux';
import { toggleSidebar } from '@/store/uiSlice';
import { cn } from '@/utils/cn';

interface SidebarProps {
  compact?: boolean;
  forceExpanded?: boolean;
  onNavigate?: () => void;
}

const groups = ['workspace', 'collaborate', 'intelligence', 'manage'] as const;

function NavigationLink({
  item,
  compact,
  onNavigate,
}: {
  item: NavItem;
  compact: boolean;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  const { key: locationKey } = useLocation();

  const link = (
    <NavLink
      to={item.to}
      end
      onClick={onNavigate}
      aria-label={compact ? item.label : undefined}
      className={({ isActive }) =>
        cn(
          'sidebar-link group relative z-[1] flex h-10 items-center gap-3 rounded-xl px-3 text-[13px] font-medium',
          isActive ? 'text-primary' : 'text-sidebar-muted hover:bg-muted/80 hover:text-foreground',
          compact && 'justify-center gap-0 px-0',
        )
      }
    >
      {({ isActive }) => (
        <>
          <Icon
            className={cn(
              'size-[18px] shrink-0 transition-[color,transform] duration-200 group-hover:scale-105',
              isActive ? 'text-primary' : 'text-sidebar-icon',
            )}
            aria-hidden="true"
          />
          <span className="sidebar-label min-w-0 truncate" data-compact={compact}>
            {item.label}
          </span>
          {item.to === '/ai/assistant' && (
            <span
              className={cn(
                'sidebar-label size-1.5 shrink-0 rounded-full bg-violet-500',
                !compact && 'ml-auto',
              )}
              data-compact={compact}
              aria-hidden="true"
            />
          )}
        </>
      )}
    </NavLink>
  );

  if (!compact) return link;

  return (
    <Tooltip.Root key={locationKey} disableHoverableContent>
      <Tooltip.Trigger asChild>{link}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content
          className="sidebar-tooltip"
          side="right"
          sideOffset={9}
          collisionPadding={12}
        >
          {item.label}
          <Tooltip.Arrow className="sidebar-tooltip-arrow" />
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

interface ActiveIndicatorPosition {
  y: number;
  visible: boolean;
}

function SidebarNavigation({ compact, onNavigate }: { compact: boolean; onNavigate?: () => void }) {
  const navRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const previousCompact = useRef<boolean | null>(null);
  const previousPathname = useRef<string | null>(null);
  const previousY = useRef<number | null>(null);
  const { pathname } = useLocation();
  const [indicator, setIndicator] = useState<ActiveIndicatorPosition | null>(null);

  useLayoutEffect(() => {
    const nav = navRef.current;
    const content = contentRef.current;
    if (!nav || !content) return;

    const activeLink = nav.querySelector<HTMLAnchorElement>('a[aria-current="page"]');
    if (!activeLink) {
      setIndicator((current) => (current?.visible ? { ...current, visible: false } : current));
      previousCompact.current = compact;
      previousPathname.current = pathname;
      previousY.current = null;
      return;
    }

    // Measure once after route or compact-layout changes. The indicator fills the nav width and
    // scrolls with this content, so viewport resizing and nav scrolling need no per-frame reads.
    const activeRect = activeLink.getBoundingClientRect();
    const contentRect = content.getBoundingClientRect();
    let y = activeRect.top - contentRect.top;
    const routeItem = navigationItems.find((item) => item.to === activeLink.getAttribute('href'));
    const groupIndex = routeItem ? groups.indexOf(routeItem.group) : -1;

    if (
      groupIndex >= 0 &&
      previousCompact.current !== null &&
      previousCompact.current !== compact &&
      previousPathname.current === pathname &&
      previousY.current !== null
    ) {
      const rootFontSize =
        Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const groupHeadingOffset = rootFontSize * (groupIndex + 1);
      y = previousY.current + (compact ? -groupHeadingOffset : groupHeadingOffset);
    }

    const next = { y, visible: true };
    setIndicator((current) =>
      current?.visible && Math.abs(current.y - next.y) < 0.5 ? current : next,
    );
    previousCompact.current = compact;
    previousPathname.current = pathname;
    previousY.current = y;
  }, [pathname, compact]);

  return (
    <Tooltip.Provider delayDuration={240} skipDelayDuration={120}>
      <nav
        ref={navRef}
        className="sidebar-scroll min-h-0 flex-1 overflow-y-auto"
        aria-label="Main navigation"
      >
        <div ref={contentRef} className="sidebar-nav-content relative space-y-4 pb-3">
          {indicator && (
            <span
              aria-hidden="true"
              data-testid="active-navigation-indicator"
              data-visible={indicator.visible}
              className="sidebar-active-indicator"
              style={{
                transform: `translate3d(0px, ${indicator.y}px, 0px)`,
              }}
            />
          )}
          {groups.map((group) => {
            const items = navigationItems.filter((item) => item.group === group);
            return (
              <div className="sidebar-nav-group" key={group}>
                <p
                  className="sidebar-group-label truncate px-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground"
                  data-compact={compact}
                  aria-hidden={compact}
                >
                  {groupLabels[group]}
                </p>
                {items.map((item) => (
                  <NavigationLink
                    key={item.to}
                    item={item}
                    compact={compact}
                    onNavigate={onNavigate}
                  />
                ))}
              </div>
            );
          })}
        </div>
      </nav>
    </Tooltip.Provider>
  );
}

export function Sidebar({ compact = false, forceExpanded = false, onNavigate }: SidebarProps) {
  const collapsed = useAppSelector((state) => state.ui.sidebarCollapsed);
  const dispatch = useAppDispatch();
  const isCompact = !forceExpanded && (compact || collapsed);

  return (
    <div
      className="sidebar-shell flex h-full flex-col border-r border-border bg-surface px-3 pb-3 pt-5"
      data-collapsed={isCompact}
    >
      <div
        className={cn(
          'mb-6 flex min-h-10 items-center gap-3 px-2',
          isCompact && 'justify-center gap-0 px-0',
        )}
      >
        <div className="sidebar-brand-mark grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-500 text-white shadow-[0_5px_14px_-5px_rgb(98_87_217_/_0.7)] transition-transform duration-300 hover:rotate-[-4deg] hover:scale-105">
          <Command className="size-[18px]" strokeWidth={2.4} aria-hidden="true" />
        </div>
        <div className="sidebar-label min-w-0 flex-1" data-compact={isCompact}>
          <p className="truncate text-[15px] font-bold tracking-tight text-foreground">
            WorkSync<span className="text-primary"> AI</span>
          </p>
          <p className="text-[10px] font-medium uppercase tracking-[0.13em] text-muted-foreground">
            Your work, in sync
          </p>
        </div>
      </div>

      <button
        className={cn(
          'mb-5 flex h-[54px] shrink-0 items-center gap-3 rounded-xl border border-border/90 bg-background text-left transition-[background-color,border-color,box-shadow,width,padding] duration-200 hover:border-primary/25 hover:bg-muted/70 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60',
          isCompact ? 'mx-auto h-9 w-9 justify-center gap-0 rounded-lg p-0' : 'w-full px-2.5',
        )}
        type="button"
        aria-label="Sample workspace, demonstration data"
        title={isCompact ? 'Sample workspace' : undefined}
      >
        <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-amber-100 text-[11px] font-bold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
          NS
        </div>
        <div className="sidebar-label min-w-0 flex-1" data-compact={isCompact}>
          <p className="truncate text-xs font-semibold text-foreground">Sample workspace</p>
          <p className="truncate text-[10px] text-muted-foreground">Demonstration data</p>
        </div>
        <ArrowDown
          className="sidebar-label size-3.5 shrink-0 text-muted-foreground"
          data-compact={isCompact}
          aria-hidden="true"
        />
      </button>

      <div
        className="sidebar-navigation-heading mb-2 flex h-6 items-center justify-between px-2"
        data-compact={isCompact}
        aria-hidden={isCompact}
        inert={isCompact}
      >
        <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          Navigation
        </span>
        <button
          className="grid size-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          type="button"
          aria-label="Add shortcut"
          title="Add shortcut"
        >
          <Plus className="size-3.5" aria-hidden="true" />
        </button>
      </div>

      <SidebarNavigation compact={isCompact} onNavigate={onNavigate} />

      <div
        className="sidebar-focus-card mb-3 rounded-2xl bg-gradient-to-br from-indigo-50 via-violet-50 to-white p-3.5 dark:from-indigo-950/45 dark:via-violet-950/40 dark:to-surface"
        data-compact={isCompact}
        aria-hidden={isCompact}
        inert={isCompact}
      >
        <div className="mb-2 flex items-center gap-2 text-primary">
          <Sparkles className="size-4 shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold">Make room for focus</span>
        </div>
        <p className="mb-3 text-[11px] leading-relaxed text-muted-foreground">
          Your team has 8 tasks moving forward today.
        </p>
        <NavLink
          to="/ai/assistant"
          onClick={onNavigate}
          className="text-[11px] font-semibold text-primary transition-colors hover:text-primary/75 hover:underline"
        >
          Get a quick summary <span aria-hidden="true">→</span>
        </NavLink>
      </div>

      {!compact && (
        <Button
          variant="ghost"
          size="sm"
          className={cn(
            'group hidden w-full justify-start text-muted-foreground lg:flex',
            collapsed && 'justify-center px-0',
          )}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          aria-controls="worksync-desktop-sidebar"
          onClick={() => dispatch(toggleSidebar())}
        >
          <ChevronsLeft
            className={cn(
              'size-4 transition-transform duration-200 group-hover:-translate-x-0.5',
              collapsed && 'rotate-180 group-hover:translate-x-0.5',
            )}
            aria-hidden="true"
          />
          {!collapsed && <span>Collapse sidebar</span>}
        </Button>
      )}
    </div>
  );
}
