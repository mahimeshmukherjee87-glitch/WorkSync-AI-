import { useEffect } from 'react';
import { AppRoutes } from '@/routes/AppRoutes';
import { useAppSelector } from '@/hooks/redux';
import { SIDEBAR_COLLAPSED_STORAGE_KEY } from '@/store/uiSlice';

function ThemeSync() {
  const theme = useAppSelector((state) => state.ui.theme);
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      window.localStorage.setItem('worksync-theme', theme);
    } catch {
      // Theme switching still works for the current session when storage is unavailable.
    }
  }, [theme]);
  return null;
}

function SidebarPreferenceSync() {
  const sidebarCollapsed = useAppSelector((state) => state.ui.sidebarCollapsed);
  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(sidebarCollapsed));
    } catch {
      // Sidebar collapse still works for the current session when storage is unavailable.
    }
  }, [sidebarCollapsed]);
  return null;
}

export function App() {
  return (
    <>
      <ThemeSync />
      <SidebarPreferenceSync />
      <AppRoutes />
    </>
  );
}
