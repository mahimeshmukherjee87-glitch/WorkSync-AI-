import mongoose from 'mongoose';

export type DatabaseStatus =
  'connected' | 'connecting' | 'disconnected' | 'disconnecting' | 'unknown';

export function getDatabaseStatus(): DatabaseStatus {
  switch (mongoose.connection.readyState) {
    case 1:
      return 'connected';
    case 2:
      return 'connecting';
    case 3:
      return 'disconnecting';
    case 0:
      return 'disconnected';
    default:
      return 'unknown';
  }
}

type DatabaseConnectionManagerOptions = {
  connect: (uri: string) => Promise<unknown>;
  getReadyState: () => number;
  maxAttempts?: number;
  initialRetryDelayMs?: number;
  maxRetryDelayMs?: number;
  onRetry?: (attempt: number, delayMs: number, error: unknown) => void;
};

const MAX_INITIAL_CONNECTION_ATTEMPTS = 3;
const INITIAL_RETRY_DELAY_MS = 500;
const MAX_RETRY_DELAY_MS = 2_000;

export function createDatabaseConnectionManager(options: DatabaseConnectionManagerOptions) {
  const maxAttempts = options.maxAttempts ?? MAX_INITIAL_CONNECTION_ATTEMPTS;
  const initialRetryDelayMs = options.initialRetryDelayMs ?? INITIAL_RETRY_DELAY_MS;
  const maxRetryDelayMs = options.maxRetryDelayMs ?? MAX_RETRY_DELAY_MS;
  let activeAttempt: Promise<void> | undefined;
  let cancelled = false;
  let pendingRetry: { timer: NodeJS.Timeout; resolve: () => void } | undefined;

  function waitBeforeRetry(delayMs: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingRetry = undefined;
        resolve();
      }, delayMs);
      pendingRetry = { timer, resolve };
    });
  }

  async function connectWithRetry(uri: string): Promise<void> {
    if (options.getReadyState() === 1) return;
    if (activeAttempt) return activeAttempt;

    cancelled = false;
    let retryDelayMs = initialRetryDelayMs;
    const attempt = (async () => {
      for (let number = 1; number <= maxAttempts; number += 1) {
        if (cancelled) return;
        if (options.getReadyState() === 1) return;

        try {
          await options.connect(uri);
          return;
        } catch (error) {
          if (cancelled) return;
          if (number === maxAttempts) throw error;

          options.onRetry?.(number, retryDelayMs, error);
          await waitBeforeRetry(retryDelayMs);
          retryDelayMs = Math.min(retryDelayMs * 2, maxRetryDelayMs);
        }
      }
    })();

    activeAttempt = attempt;
    try {
      await attempt;
    } finally {
      if (activeAttempt === attempt) activeAttempt = undefined;
      pendingRetry = undefined;
    }
  }

  async function cancelPendingRetries(): Promise<void> {
    cancelled = true;
    const attempt = activeAttempt;
    if (pendingRetry) {
      clearTimeout(pendingRetry.timer);
      pendingRetry.resolve();
      pendingRetry = undefined;
    }
    await attempt?.catch(() => undefined);
  }

  return { connectWithRetry, cancelPendingRetries };
}

const connectionManager = createDatabaseConnectionManager({
  connect: async (uri) => {
    if (mongoose.connection.readyState === 2) {
      await mongoose.connection.asPromise();
      return;
    }
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5_000 });
  },
  getReadyState: () => mongoose.connection.readyState,
  onRetry: (attempt, delayMs, error) => {
    const errorName = error instanceof Error ? error.name : 'UnknownError';
    console.warn(
      `MongoDB initial connection attempt ${attempt}/${MAX_INITIAL_CONNECTION_ATTEMPTS} failed (${errorName}); retrying in ${delayMs}ms.`,
    );
  },
});

export function connectDatabase(uri: string): Promise<void> {
  return connectionManager.connectWithRetry(uri);
}

export function cancelDatabaseRetries(): Promise<void> {
  return connectionManager.cancelPendingRetries();
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
}
