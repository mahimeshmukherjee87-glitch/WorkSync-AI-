import { createSlice, type PayloadAction } from '@reduxjs/toolkit';

export type Theme = 'light' | 'dark';
export const SIDEBAR_COLLAPSED_STORAGE_KEY = 'worksync-sidebar-collapsed';

interface UiState {
  theme: Theme;
  sidebarCollapsed: boolean;
  activeWorkspace: { userId: string; workspaceId: string } | null;
}

function readStoredTheme(): Theme {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem('worksync-theme') === 'dark'
      ? 'dark'
      : 'light';
  } catch {
    return 'light';
  }
}

function readStoredSidebarCollapsed(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const value = window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY);
    if (value === 'true') return true;
    if (value === 'false') return false;
  } catch {
    // The sidebar remains usable for this session when storage is unavailable.
  }
  return false;
}

function createInitialState(): UiState {
  return {
    theme: readStoredTheme(),
    sidebarCollapsed: readStoredSidebarCollapsed(),
    activeWorkspace: null,
  };
}

const uiSlice = createSlice({
  name: 'ui',
  initialState: createInitialState,
  reducers: {
    setTheme(state, action: PayloadAction<Theme>) {
      state.theme = action.payload;
    },
    toggleSidebar(state) {
      state.sidebarCollapsed = !state.sidebarCollapsed;
    },
    setActiveWorkspace(state, action: PayloadAction<{ userId: string; workspaceId: string }>) {
      state.activeWorkspace = action.payload;
    },
    clearActiveWorkspace(state) {
      state.activeWorkspace = null;
    },
  },
});

export const { setTheme, toggleSidebar, setActiveWorkspace, clearActiveWorkspace } =
  uiSlice.actions;
export default uiSlice.reducer;
