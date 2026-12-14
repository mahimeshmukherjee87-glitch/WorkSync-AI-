import { describe, expect, it, vi } from 'vitest';
import { AUTH_REFRESH_LOCK_NAME, withAuthRefreshLock } from './refreshCoordinator';

function makeSerialLockManager() {
  let tail = Promise.resolve();
  return {
    request: vi.fn(async (_name: string, callback: () => Promise<void>) => {
      let release: () => void = () => {};
      const previous = tail;
      tail = new Promise<void>((resolve) => {
        release = resolve;
      });
      await previous;
      try {
        await callback();
      } finally {
        release();
      }
    }),
  };
}

describe('cross-tab refresh coordination', () => {
  it('serializes refresh calls through the browser-wide Web Locks API', async () => {
    const locks = makeSerialLockManager();
    let inFlight = 0;
    let maxInFlight = 0;
    const refresh = vi.fn(async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
    });

    await Promise.all([
      withAuthRefreshLock(refresh, locks),
      withAuthRefreshLock(refresh, locks),
      withAuthRefreshLock(refresh, locks),
    ]);

    expect(locks.request).toHaveBeenCalledTimes(3);
    expect(locks.request).toHaveBeenCalledWith(AUTH_REFRESH_LOCK_NAME, expect.any(Function));
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(maxInFlight).toBe(1);
  });

  it('falls back to the caller refresh operation when Web Locks are unavailable', async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    await withAuthRefreshLock(refresh, null);
    expect(refresh).toHaveBeenCalledOnce();
  });
});
