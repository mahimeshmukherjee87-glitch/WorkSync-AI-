export function workspaceInitials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length > 1) return `${words[0]?.[0] ?? ''}${words[1]?.[0] ?? ''}`.toUpperCase();
  return (words[0]?.slice(0, 2) ?? 'WS').toUpperCase();
}

export function formatWorkspaceDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function workspaceErrorMessage(error: unknown, fallback: string) {
  const status = workspaceErrorStatus(error);
  if (status === 401) return 'Your session has expired. Sign in again to continue.';
  if (status === 403) return 'You do not have permission to perform this action.';
  if (status === 404) return 'This workspace could not be found or is no longer available.';
  if (status === 429) return 'Too many requests. Wait a moment and try again.';
  if (status === 503) return 'Workspace data is temporarily unavailable. Try again shortly.';
  return fallback;
}

export function workspaceErrorStatus(error: unknown) {
  return typeof error === 'object' && error !== null && 'status' in error
    ? (error as { status?: number }).status
    : undefined;
}
