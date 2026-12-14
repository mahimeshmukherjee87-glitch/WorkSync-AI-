export const AUTH_REFRESH_LOCK_NAME = 'worksync-ai-auth-refresh';

interface AuthLockManager {
  request(name: string, callback: () => Promise<void>): Promise<void>;
}

export async function withAuthRefreshLock(
  refresh: () => Promise<void>,
  lockManager?: AuthLockManager | null,
): Promise<void> {
  const locks =
    lockManager === undefined
      ? typeof navigator !== 'undefined' && 'locks' in navigator
        ? navigator.locks
        : undefined
      : lockManager;
  if (!locks) {
    await refresh();
    return;
  }
  await locks.request(AUTH_REFRESH_LOCK_NAME, async () => {
    await refresh();
  });
}
