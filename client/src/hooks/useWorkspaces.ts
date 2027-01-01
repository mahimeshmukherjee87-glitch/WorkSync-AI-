import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { authQueryKey } from '@/hooks/useAuth';
import {
  createWorkspace,
  deleteWorkspace,
  getWorkspace,
  listAllWorkspaces,
  listWorkspaces,
  updateWorkspace,
  type Workspace,
  type WorkspacePage,
} from '@/services/workspaceApi';

export const workspaceKeys = {
  root: (userId: string) => ['workspaces', userId] as const,
  lists: (userId: string) => ['workspaces', userId, 'list'] as const,
  list: (userId: string, page: number, limit: number) =>
    ['workspaces', userId, 'list', page, limit] as const,
  all: (userId: string) => ['workspaces', userId, 'all'] as const,
  detail: (userId: string, workspaceId: string) =>
    ['workspaces', userId, 'detail', workspaceId] as const,
};

async function requestWithSessionRefresh<T>(
  queryClient: ReturnType<typeof useQueryClient>,
  request: () => Promise<T>,
): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const status =
      typeof error === 'object' && error !== null && 'status' in error
        ? (error as { status?: number }).status
        : undefined;
    if (status === 401) await queryClient.invalidateQueries({ queryKey: authQueryKey });
    throw error;
  }
}

export function useWorkspaces(userId: string | undefined, page: number, limit = 20) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: workspaceKeys.list(userId ?? 'anonymous', page, limit),
    queryFn: () => requestWithSessionRefresh(queryClient, () => listWorkspaces(page, limit)),
    enabled: Boolean(userId),
  });
}

export function useAllWorkspaces(userId: string | undefined) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: workspaceKeys.all(userId ?? 'anonymous'),
    queryFn: () => requestWithSessionRefresh(queryClient, listAllWorkspaces),
    enabled: Boolean(userId),
  });
}

export function useWorkspace(userId: string | undefined, workspaceId: string | undefined) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: workspaceKeys.detail(userId ?? 'anonymous', workspaceId ?? 'missing'),
    queryFn: () => requestWithSessionRefresh(queryClient, () => getWorkspace(workspaceId!)),
    enabled: Boolean(userId && workspaceId),
  });
}

function invalidateWorkspaceLists(queryClient: ReturnType<typeof useQueryClient>, userId: string) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: workspaceKeys.lists(userId) }),
    queryClient.invalidateQueries({ queryKey: workspaceKeys.all(userId) }),
  ]);
}

export function useCreateWorkspace(userId: string) {
  const queryClient = useQueryClient();
  return useMutation<Workspace, Error, { name: string; description: string }>({
    mutationFn: (input) => requestWithSessionRefresh(queryClient, () => createWorkspace(input)),
    onSuccess: async (workspace) => {
      queryClient.setQueryData(workspaceKeys.detail(userId, workspace.id), workspace);
      queryClient.setQueryData<Workspace[]>(workspaceKeys.all(userId), (current) =>
        current?.some((item) => item.id === workspace.id)
          ? current
          : [workspace, ...(current ?? [])],
      );
      await invalidateWorkspaceLists(queryClient, userId);
    },
  });
}

export function useUpdateWorkspace(userId: string) {
  const queryClient = useQueryClient();
  return useMutation<
    Workspace,
    Error,
    { workspaceId: string; input: { name: string; description: string } }
  >({
    mutationFn: ({
      workspaceId,
      input,
    }: {
      workspaceId: string;
      input: { name: string; description: string };
    }) => requestWithSessionRefresh(queryClient, () => updateWorkspace(workspaceId, input)),
    onSuccess: async (workspace) => {
      queryClient.setQueryData(workspaceKeys.detail(userId, workspace.id), workspace);
      await invalidateWorkspaceLists(queryClient, userId);
    },
  });
}

export function useDeleteWorkspace(userId: string) {
  const queryClient = useQueryClient();
  return useMutation<void, Error, string>({
    mutationFn: (workspaceId) =>
      requestWithSessionRefresh(queryClient, () => deleteWorkspace(workspaceId)),
    onSuccess: async (_result, workspaceId) => {
      queryClient.removeQueries({
        queryKey: workspaceKeys.detail(userId, workspaceId),
        exact: true,
      });
      queryClient.setQueriesData<WorkspacePage>(
        { queryKey: workspaceKeys.lists(userId) },
        (current) =>
          current
            ? {
                ...current,
                workspaces: current.workspaces.filter((workspace) => workspace.id !== workspaceId),
                pagination: {
                  ...current.pagination,
                  total: Math.max(0, current.pagination.total - 1),
                  totalPages: Math.ceil(
                    Math.max(0, current.pagination.total - 1) / current.pagination.limit,
                  ),
                },
              }
            : current,
      );
      queryClient.setQueryData<Workspace[]>(workspaceKeys.all(userId), (current) =>
        current?.filter((workspace) => workspace.id !== workspaceId),
      );
      await invalidateWorkspaceLists(queryClient, userId);
    },
  });
}

export function findWorkspace(workspaces: Workspace[] | undefined, workspaceId: string | null) {
  return workspaces?.find((workspace) => workspace.id === workspaceId);
}
