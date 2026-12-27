import { useCallback, useEffect } from 'react';
import { findWorkspace, useAllWorkspaces } from '@/hooks/useWorkspaces';
import { useAppDispatch, useAppSelector } from '@/hooks/redux';
import { clearActiveWorkspace, setActiveWorkspace } from '@/store/uiSlice';
import type { Workspace } from '@/services/workspaceApi';

function storageKey(userId: string) {
  return `worksync:${userId}:active-workspace`;
}

function readSavedWorkspace(userId: string): string | null {
  try {
    return window.localStorage.getItem(storageKey(userId));
  } catch {
    return null;
  }
}

export function useWorkspaceSelection(userId: string | undefined) {
  const dispatch = useAppDispatch();
  const selection = useAppSelector((state) => state.ui.activeWorkspace);
  const workspacesQuery = useAllWorkspaces(userId);
  const workspaces = workspacesQuery.data;
  const reduxSelection = selection && selection.userId === userId ? selection.workspaceId : null;
  const activeWorkspace = findWorkspace(workspaces, reduxSelection) ?? workspaces?.[0] ?? null;

  useEffect(() => {
    if (!userId || !workspaces) return;
    const persisted = findWorkspace(workspaces, readSavedWorkspace(userId));
    const current = findWorkspace(workspaces, reduxSelection);
    const next = current ?? persisted ?? workspaces[0];
    if (next) {
      dispatch(setActiveWorkspace({ userId, workspaceId: next.id }));
      try {
        window.localStorage.setItem(storageKey(userId), next.id);
      } catch {
        // Selection remains available in Redux for this session.
      }
    } else {
      dispatch(clearActiveWorkspace());
      try {
        window.localStorage.removeItem(storageKey(userId));
      } catch {
        // A storage failure does not block workspace management.
      }
    }
  }, [dispatch, reduxSelection, userId, workspaces]);

  const selectWorkspace = useCallback(
    (workspace: Workspace) => {
      if (!userId) return;
      dispatch(setActiveWorkspace({ userId, workspaceId: workspace.id }));
      try {
        window.localStorage.setItem(storageKey(userId), workspace.id);
      } catch {
        // Selection remains available in Redux for this session.
      }
    },
    [dispatch, userId],
  );

  const clearWorkspace = useCallback(
    (workspaceId: string) => {
      if (!userId) return;
      if (selection?.userId === userId && selection.workspaceId === workspaceId) {
        dispatch(clearActiveWorkspace());
      }
      if (readSavedWorkspace(userId) === workspaceId) {
        try {
          window.localStorage.removeItem(storageKey(userId));
        } catch {
          // The API and query cache remain authoritative when storage is unavailable.
        }
      }
    },
    [dispatch, selection, userId],
  );

  return { ...workspacesQuery, activeWorkspace, selectWorkspace, clearWorkspace };
}
