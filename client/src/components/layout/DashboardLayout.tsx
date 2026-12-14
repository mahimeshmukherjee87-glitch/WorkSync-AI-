import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Outlet, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { Header } from '@/components/layout/Header';
import { Sidebar } from '@/components/layout/Sidebar';
import { useAppSelector } from '@/hooks/redux';

export function DashboardLayout() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const { sidebarCollapsed } = useAppSelector((state) => state.ui);
  const { pathname } = useLocation();

  useEffect(() => {
    const closeDrawerOnDesktopResize = () => {
      if (window.innerWidth >= 1024) setMobileOpen(false);
    };

    window.addEventListener('resize', closeDrawerOnDesktopResize);
    return () => window.removeEventListener('resize', closeDrawerOnDesktopResize);
  }, []);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <aside
        id="worksync-desktop-sidebar"
        aria-label="Workspace sidebar"
        className={`dashboard-sidebar fixed inset-y-0 left-0 z-30 hidden lg:block ${sidebarCollapsed ? 'w-[76px]' : 'w-[252px]'}`}
      >
        <Sidebar />
      </aside>
      <div
        className={`dashboard-content min-h-screen ${sidebarCollapsed ? 'lg:pl-[76px]' : 'lg:pl-[252px]'}`}
      >
        <Header
          menuButtonRef={menuButtonRef}
          mobileMenuOpen={mobileOpen}
          onMenuClick={() => setMobileOpen(true)}
        />
        <main className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <div key={pathname} className="route-content-enter">
            <Outlet />
          </div>
        </main>
      </div>

      <Dialog.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="drawer-overlay fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-[2px]" />
          <Dialog.Content
            className="drawer-panel fixed inset-y-0 left-0 z-50 w-[min(84vw,300px)] outline-none"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (window.innerWidth < 1024) menuButtonRef.current?.focus();
            }}
          >
            <Dialog.Title className="sr-only">WorkSync navigation</Dialog.Title>
            <Dialog.Description className="sr-only">
              Navigate to a workspace area.
            </Dialog.Description>
            <Sidebar forceExpanded onNavigate={() => setMobileOpen(false)} />
            <Dialog.Close
              aria-label="Close navigation"
              className="absolute right-3 top-4 grid size-8 place-items-center rounded-lg bg-surface text-muted-foreground shadow-sm lg:hidden"
            >
              <X className="size-4" />
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
