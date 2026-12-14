import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDatabaseConnectionManager } from '../config/database.js';

afterEach(() => vi.useRealTimers());

describe('initial MongoDB connection manager', () => {
  it('retries a failed initial connection with bounded backoff', async () => {
    vi.useFakeTimers();
    const connect = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('first failure'))
      .mockRejectedValueOnce(new Error('second failure'))
      .mockResolvedValueOnce(undefined);
    const manager = createDatabaseConnectionManager({
      connect,
      getReadyState: () => 0,
      maxAttempts: 3,
      initialRetryDelayMs: 10,
      maxRetryDelayMs: 20,
    });

    const pending = manager.connectWithRetry('mongodb://localhost:27017/worksync');
    await vi.advanceTimersByTimeAsync(10);
    await vi.advanceTimersByTimeAsync(20);
    await expect(pending).resolves.toBeUndefined();
    expect(connect).toHaveBeenCalledTimes(3);
  });

  it('shares an in-flight attempt instead of opening overlapping connections', async () => {
    let finishConnection: (() => void) | undefined;
    const connect = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishConnection = resolve;
        }),
    );
    const manager = createDatabaseConnectionManager({ connect, getReadyState: () => 0 });

    const first = manager.connectWithRetry('mongodb://localhost:27017/worksync');
    const second = manager.connectWithRetry('mongodb://localhost:27017/worksync');
    expect(connect).toHaveBeenCalledTimes(1);

    finishConnection?.();
    await expect(Promise.all([first, second])).resolves.toEqual([undefined, undefined]);
  });

  it('cancels a pending retry during shutdown', async () => {
    vi.useFakeTimers();
    const connect = vi.fn<() => Promise<void>>().mockRejectedValue(new Error('temporary failure'));
    const manager = createDatabaseConnectionManager({
      connect,
      getReadyState: () => 0,
      initialRetryDelayMs: 10,
    });

    const pending = manager.connectWithRetry('mongodb://localhost:27017/worksync');
    await vi.advanceTimersByTimeAsync(0);
    await manager.cancelPendingRetries();

    await expect(pending).resolves.toBeUndefined();
    expect(connect).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
