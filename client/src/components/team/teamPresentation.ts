import { TeamRequestError } from '@/services/teamApi';
import type { WorkspaceRole } from '@/services/teamApi';

export function canManageTeam(role: WorkspaceRole): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function canManageTeamTarget(actorRole: WorkspaceRole, targetRole: WorkspaceRole): boolean {
  if (targetRole === 'OWNER') return false;
  if (actorRole === 'OWNER') return true;
  return actorRole === 'ADMIN' && (targetRole === 'MANAGER' || targetRole === 'MEMBER');
}

export function teamErrorMessage(error: unknown, fallback: string): string {
  const teamError = error instanceof TeamRequestError ? error : undefined;
  if (teamError?.code === 'INVITATION_EMAIL_FAILED') {
    return 'The invitation record was saved, but email delivery failed. Check the delivery status and retry after the cooldown.';
  }
  if (teamError?.code === 'INVITATION_ALREADY_PENDING') {
    return 'A pending invitation already exists for this email.';
  }
  if (teamError?.code === 'INVITATION_RESEND_COOLDOWN') {
    return 'Please wait for the resend cooldown before sending another invitation.';
  }
  if (teamError?.code === 'INVITATION_EMAIL_MISMATCH') {
    return 'Sign in with the verified email address that received this invitation.';
  }
  if (teamError?.status === 401) return 'Your session expired. Sign in again to continue.';
  if (teamError?.status === 403) return 'You do not have permission to manage this workspace team.';
  if (teamError?.status === 404) return 'This workspace or team record is no longer available.';
  if (teamError?.status === 409) return teamError.message;
  if (teamError?.status === 410) return 'This invitation has expired.';
  if (teamError?.status === 429) return 'Too many requests. Wait before trying again.';
  if (teamError?.status === 503) return 'Team data or email delivery is temporarily unavailable.';
  return fallback;
}

export function formatTeamDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Date unavailable';
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function memberInitials(name: string, email: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length > 1) return `${parts[0]?.[0] ?? ''}${parts.at(-1)?.[0] ?? ''}`.toUpperCase();
  return (parts[0]?.slice(0, 2) || email.slice(0, 2) || 'TM').toUpperCase();
}
