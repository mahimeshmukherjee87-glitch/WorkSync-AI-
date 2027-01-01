type RouteState = Record<string, unknown>;

let continuationToken: string | null = null;
let continuationVersion = 0;
const listeners = new Set<() => void>();

function publish(): void {
  continuationVersion += 1;
  listeners.forEach((listener) => listener());
}

function tokenFromRouteState(state: unknown): string | null {
  if (typeof state !== 'object' || state === null) return null;
  const token = (state as RouteState).invitationToken;
  return typeof token === 'string' && token.length > 0 ? token : null;
}

export function captureInvitationContinuation(routeState?: unknown): string | null {
  const stateToken = tokenFromRouteState(routeState);
  const fragment = typeof window === 'undefined' ? '' : window.location.hash.slice(1);
  let fragmentToken = '';
  if (fragment) {
    try {
      fragmentToken = decodeURIComponent(fragment);
    } catch {
      fragmentToken = fragment;
    }
  }

  const nextToken = stateToken ?? fragmentToken;
  if (nextToken && nextToken !== continuationToken) {
    continuationToken = nextToken;
    publish();
  }
  return continuationToken;
}

export function setInvitationContinuation(token: string): void {
  if (!token || token === continuationToken) return;
  continuationToken = token;
  publish();
}

export function getInvitationContinuationToken(): string | null {
  return continuationToken;
}

export function getInvitationContinuationVersion(): number {
  return continuationVersion;
}

export function subscribeToInvitationContinuation(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function clearInvitationContinuation(): void {
  if (!continuationToken) return;
  continuationToken = null;
  publish();
}

export function stripInvitationTokenFromRouteState(state: unknown): unknown {
  if (typeof state !== 'object' || state === null || Array.isArray(state)) return state ?? null;
  const safeState = { ...(state as RouteState) };
  delete safeState.invitationToken;
  return Object.keys(safeState).length > 0 ? safeState : null;
}

export function hasInvitationTokenInRouteState(state: unknown): boolean {
  return tokenFromRouteState(state) !== null;
}

export function clearInvitationTokenFromBrowserHistory(): void {
  if (typeof window === 'undefined') return;
  const currentState = window.history.state;
  const hasFragmentToken = Boolean(window.location.hash);
  const hasRouteToken =
    typeof currentState === 'object' &&
    currentState !== null &&
    hasInvitationTokenInRouteState((currentState as { usr?: unknown }).usr);
  if (!hasFragmentToken && !hasRouteToken) return;

  let nextState = currentState;
  if (typeof currentState === 'object' && currentState !== null) {
    const historyState = currentState as Record<string, unknown>;
    nextState = hasRouteToken
      ? {
          ...historyState,
          usr: stripInvitationTokenFromRouteState(historyState.usr),
        }
      : currentState;
  }
  window.history.replaceState(
    nextState,
    '',
    `${window.location.pathname}${window.location.search}`,
  );
}
