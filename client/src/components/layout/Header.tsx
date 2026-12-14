import type { Ref } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  Bell,
  ChevronDown,
  CircleHelp,
  LogOut,
  Menu,
  Search,
  Settings2,
  UserRound,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { Button } from '@/components/ui/button';
import { Breadcrumbs } from '@/components/layout/Breadcrumbs';
import { useAuth, useLogout } from '@/hooks/useAuth';

interface HeaderProps {
  onMenuClick: () => void;
  mobileMenuOpen: boolean;
  menuButtonRef?: Ref<HTMLButtonElement>;
}

export function Header({ onMenuClick, mobileMenuOpen, menuButtonRef }: HeaderProps) {
  const navigate = useNavigate();
  const auth = useAuth();
  const logout = useLogout();
  const user = auth.data;
  const initials =
    user?.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'WS';

  function signOut() {
    logout.mutate(undefined, {
      onSuccess: () =>
        navigate('/login', { replace: true, state: { notice: 'You have been signed out.' } }),
    });
  }

  return (
    <header className="dashboard-header sticky top-0 z-20 flex h-[68px] items-center justify-between gap-3 border-b border-border bg-surface/90 px-4 backdrop-blur-xl sm:px-6 lg:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          className="-ml-2 shrink-0 transition-[color,background-color,transform] duration-200 hover:scale-105 active:scale-95 lg:hidden"
          onClick={onMenuClick}
          ref={menuButtonRef}
          aria-label="Open navigation menu"
          aria-haspopup="dialog"
          aria-expanded={mobileMenuOpen}
        >
          <Menu className="size-5" />
        </Button>
        <div className="hidden min-w-0 sm:block">
          <Breadcrumbs />
        </div>
        <div className="min-w-0 sm:hidden">
          <span className="text-sm font-semibold text-foreground">WorkSync AI</span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2">
        <label className="relative hidden w-52 md:block xl:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            aria-label="Search your workspace"
            className="workspace-search h-9 w-full rounded-xl border border-border bg-background pl-9 pr-12 text-xs text-foreground outline-none transition placeholder:text-muted-foreground/80 focus:border-primary/50 focus:ring-2 focus:ring-primary/10"
            placeholder="Search anything..."
            type="search"
          />
          <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-border bg-surface px-1.5 py-0.5 text-[9px] text-muted-foreground">
            ⌘ K
          </kbd>
        </label>
        <Button
          variant="ghost"
          size="icon"
          className="transition-[color,background-color,transform] duration-200 hover:scale-105 active:scale-95 md:hidden"
          aria-label="Search"
        >
          <Search className="size-[18px]" />
        </Button>
        <ThemeToggle />
        <Button
          variant="ghost"
          size="icon"
          className="relative hidden transition-[color,background-color,transform] duration-200 hover:scale-105 active:scale-95 sm:inline-flex"
          aria-label="Notifications"
        >
          <Bell className="size-[18px]" />
          <span className="absolute right-2 top-2 size-1.5 rounded-full bg-rose-500 ring-2 ring-surface" />
        </Button>
        <div className="mx-1 hidden h-7 w-px bg-border sm:block" />
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <button
              className="group flex items-center gap-2 rounded-xl p-1 transition-[background-color,transform] duration-200 hover:scale-[1.02] hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary active:scale-[0.98]"
              aria-label={`Open user menu${user ? ` for ${user.name}` : ''}`}
            >
              {user?.avatar ? (
                <img
                  src={user.avatar}
                  alt=""
                  className="size-8 rounded-full object-cover ring-2 ring-surface transition-transform duration-200 group-hover:scale-105"
                />
              ) : (
                <span className="grid size-8 place-items-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 text-[10px] font-bold text-white ring-2 ring-surface transition-transform duration-200">
                  {initials}
                </span>
              )}
              <span className="hidden text-left lg:block">
                <span className="block max-w-32 truncate text-xs font-semibold text-foreground">
                  {user?.name ?? 'WorkSync member'}
                </span>
                <span className="block max-w-36 truncate text-[10px] text-muted-foreground">
                  {user?.email ?? ''}
                </span>
              </span>
              <ChevronDown className="hidden size-3.5 text-muted-foreground lg:block" />
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content
              align="end"
              sideOffset={8}
              className="z-50 min-w-52 rounded-xl border border-border bg-surface p-1.5 shadow-xl outline-none"
              aria-label="User menu"
            >
              <div className="border-b border-border px-3 py-2.5">
                <p className="text-xs font-semibold text-foreground">
                  {user?.name ?? 'WorkSync member'}
                </p>
                <p className="text-[11px] text-muted-foreground">{user?.email ?? ''}</p>
              </div>
              <DropdownMenu.Item asChild>
                <Link
                  to="/settings"
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs text-foreground outline-none hover:bg-muted focus:bg-muted"
                >
                  <UserRound className="size-4 text-muted-foreground" /> Profile
                </Link>
              </DropdownMenu.Item>
              <DropdownMenu.Item asChild>
                <Link
                  to="/settings"
                  className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs text-foreground outline-none hover:bg-muted focus:bg-muted"
                >
                  <Settings2 className="size-4 text-muted-foreground" /> Preferences
                </Link>
              </DropdownMenu.Item>
              <DropdownMenu.Item className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs text-foreground outline-none hover:bg-muted focus:bg-muted">
                <CircleHelp className="size-4 text-muted-foreground" /> Help center
              </DropdownMenu.Item>
              <DropdownMenu.Separator className="my-1 h-px bg-border" />
              <DropdownMenu.Item
                onSelect={(event) => {
                  event.preventDefault();
                  signOut();
                }}
                disabled={logout.isPending}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-xs text-muted-foreground outline-none hover:bg-muted focus:bg-muted data-[disabled]:cursor-wait data-[disabled]:opacity-50"
              >
                <LogOut className="size-4" /> {logout.isPending ? 'Signing out…' : 'Sign out'}
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>
      {logout.isError && (
        <span className="sr-only" role="alert">
          We could not end your session. Please try again.
        </span>
      )}
    </header>
  );
}
