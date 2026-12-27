import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchCurrentUser, logoutAccount, type PublicUser } from '@/services/authApi';
import { useAppDispatch } from '@/hooks/redux';
import { clearActiveWorkspace } from '@/store/uiSlice';

export const authQueryKey = ['auth', 'current-user'] as const;

function clearUserScopedQueries(queryClient: ReturnType<typeof useQueryClient>): void {
  queryClient.removeQueries({
    predicate: (query) => query.queryKey[0] !== 'auth' && query.queryKey[0] !== 'health',
  });
}

export function useAuth() {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: authQueryKey,
    queryFn: async () => {
      const user = await fetchCurrentUser();
      const previous = queryClient.getQueryData<PublicUser | null>(authQueryKey);
      if ((previous?.id ?? null) !== (user?.id ?? null)) {
        clearUserScopedQueries(queryClient);
      }
      return user;
    },
    staleTime: 0,
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    retry: false,
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  const dispatch = useAppDispatch();
  return useMutation({
    mutationFn: logoutAccount,
    onSettled: () => {
      clearUserScopedQueries(queryClient);
      queryClient.setQueryData(authQueryKey, null);
      dispatch(clearActiveWorkspace());
    },
  });
}
