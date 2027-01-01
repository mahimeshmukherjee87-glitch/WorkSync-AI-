import { afterEach, describe, expect, it } from 'vitest';
import {
  captureInvitationContinuation,
  clearInvitationContinuation,
  clearInvitationTokenFromBrowserHistory,
  getInvitationContinuationToken,
  stripInvitationTokenFromRouteState,
} from '@/services/invitationContinuation';

afterEach(() => {
  clearInvitationContinuation();
  window.history.replaceState(null, '', '/');
});

describe('invitation continuation security', () => {
  it('keeps captured bearer tokens only in module memory and removes them from browser history', () => {
    const token = 'legacy-invitation-bearer-token';
    const safeEmail = 'invitee@example.test';
    window.history.replaceState(
      {
        usr: { invitationToken: token, invitationEmail: safeEmail },
        key: 'history-key',
        idx: 4,
      },
      '',
      `/invitations/accept#${token}`,
    );

    expect(captureInvitationContinuation(window.history.state.usr)).toBe(token);
    clearInvitationTokenFromBrowserHistory();

    expect(getInvitationContinuationToken()).toBe(token);
    expect(window.location.hash).toBe('');
    expect(window.history.state).toEqual({
      usr: { invitationEmail: safeEmail },
      key: 'history-key',
      idx: 4,
    });
    expect(JSON.stringify(window.history.state)).not.toContain(token);
    expect(
      stripInvitationTokenFromRouteState({ invitationToken: token, notice: 'Continue' }),
    ).toEqual({ notice: 'Continue' });
  });

  it('clears the continuation when the invitation flow finishes or is abandoned', () => {
    captureInvitationContinuation({ invitationToken: 'short-lived-token' });
    expect(getInvitationContinuationToken()).toBe('short-lived-token');
    clearInvitationContinuation();
    expect(getInvitationContinuationToken()).toBeNull();
  });
});
