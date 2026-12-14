import { configureStore } from '@reduxjs/toolkit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import uiReducer, { SIDEBAR_COLLAPSED_STORAGE_KEY, toggleSidebar } from '@/store/uiSlice';

function createUiStore() {
  return configureStore({ reducer: { ui: uiReducer } });
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('sidebar preference initialization', () => {
  it('restores a saved collapsed preference and toggles it in Redux', () => {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, 'true');

    const store = createUiStore();
    expect(store.getState().ui.sidebarCollapsed).toBe(true);

    store.dispatch(toggleSidebar());
    expect(store.getState().ui.sidebarCollapsed).toBe(false);
  });

  it('defaults missing and invalid values to an expanded sidebar', () => {
    expect(createUiStore().getState().ui.sidebarCollapsed).toBe(false);

    window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, 'sometimes');
    expect(createUiStore().getState().ui.sidebarCollapsed).toBe(false);
  });

  it('falls back safely when browser storage reads throw', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage denied');
    });

    const store = createUiStore();
    expect(store.getState().ui.sidebarCollapsed).toBe(false);
    expect(store.getState().ui.theme).toBe('light');
  });
});
