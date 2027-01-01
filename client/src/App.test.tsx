import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, useLocation } from 'react-router-dom';
import uiReducer, { SIDEBAR_COLLAPSED_STORAGE_KEY, setActiveWorkspace } from '@/store/uiSlice';
import { navigationItems } from '@/components/layout/navigation';
import { App } from '@/App';
import { authQueryKey } from '@/hooks/useAuth';
import { registerSchema } from '@/pages/auth/registerSchema';
import {
  fetchHealth,
  HealthRequestError,
  type HealthFailureKind,
  type HealthResponse,
} from '@/services/api';
import {
  fetchCurrentUser,
  fetchVerificationChallenge,
  loginAccount,
  logoutAccount,
  registerAccount,
  resendEmailCode,
  verifyEmailCode,
  type PublicUser,
} from '@/services/authApi';
import { listWorkspaces } from '@/services/workspaceApi';
import {
  clearInvitationContinuation,
  getInvitationContinuationToken,
  setInvitationContinuation,
} from '@/services/invitationContinuation';

vi.mock('@/services/api', () => ({
  fetchHealth: vi.fn().mockResolvedValue({
    success: false,
    message: 'Database unavailable',
    database: 'disconnected',
  }),
  HealthRequestError: class HealthRequestError extends Error {
    constructor(
      public readonly kind: string,
      message: string,
    ) {
      super(message);
    }
  },
}));

vi.mock('@/services/authApi', () => ({
  authQueryKey: ['auth', 'current-user'],
  fetchCurrentUser: vi.fn().mockResolvedValue(null),
  fetchVerificationChallenge: vi.fn().mockResolvedValue({
    success: true,
    maskedEmail: 'a•••@example.com',
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
    challengeExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    serverNow: new Date().toISOString(),
    deliveryStatus: 'accepted',
    clockOffsetMs: 0,
  }),
  loginAccount: vi.fn(),
  logoutAccount: vi.fn().mockResolvedValue(undefined),
  registerAccount: vi.fn(),
  resendEmailCode: vi.fn().mockResolvedValue({
    success: true,
    message: 'A new code has been sent.',
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
    challengeExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    serverNow: new Date().toISOString(),
    deliveryStatus: 'accepted',
    clockOffsetMs: 0,
  }),
  verifyEmailCode: vi.fn(),
  getAuthError: (error: unknown, fallback: string) =>
    error instanceof Error ? error : new Error(fallback),
}));

vi.mock('@/services/workspaceApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/workspaceApi')>();
  return {
    ...actual,
    listWorkspaces: vi.fn().mockResolvedValue({
      workspaces: [],
      pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
    }),
    listAllWorkspaces: vi.fn().mockResolvedValue([]),
    getWorkspace: vi.fn(),
    createWorkspace: vi.fn(),
    updateWorkspace: vi.fn(),
    deleteWorkspace: vi.fn(),
  };
});

const initialViewportWidth = window.innerWidth;

afterEach(() => {
  cleanup();
  clearInvitationContinuation();
  vi.restoreAllMocks();
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: initialViewportWidth,
  });
});
beforeEach(() => {
  clearInvitationContinuation();
  window.localStorage.clear();
  vi.clearAllMocks();
  vi.mocked(fetchCurrentUser).mockResolvedValue(null);
  vi.mocked(fetchVerificationChallenge).mockResolvedValue({
    success: true,
    maskedEmail: 'a•••@example.com',
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
    challengeExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    serverNow: new Date().toISOString(),
    deliveryStatus: 'accepted',
    clockOffsetMs: 0,
  });
  vi.mocked(logoutAccount).mockResolvedValue(undefined);
  vi.mocked(resendEmailCode).mockResolvedValue({
    success: true,
    message: 'A new code has been sent.',
    expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
    challengeExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
    serverNow: new Date().toISOString(),
    deliveryStatus: 'accepted',
    clockOffsetMs: 0,
  });
});

const signedInUser: PublicUser = {
  id: 'user-1',
  name: 'Alex Morgan',
  email: 'alex@example.com',
  avatar: null,
  isEmailVerified: true,
  emailVerifiedAt: '2026-12-09T10:00:00.000Z',
};

function renderAt(path: string, currentUser: PublicUser | null = null, routeState?: unknown) {
  vi.mocked(fetchCurrentUser).mockResolvedValue(currentUser);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = renderWithClient(path, queryClient, routeState);
  return { ...view, queryClient };
}

function RouteStateProbe() {
  const location = useLocation();
  const state = location.state as { invitationToken?: string } | null;
  return (
    <output data-testid="route-state-probe">
      {`${location.pathname}:${state?.invitationToken ?? ''}:${getInvitationContinuationToken() ?? ''}`}
    </output>
  );
}

function renderWithClient(path: string, queryClient: QueryClient, routeState?: unknown) {
  const store = configureStore({ reducer: { ui: uiReducer } });
  const view = render(
    <Provider store={store}>
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[{ pathname: path, state: routeState }]}>
          <App />
          <RouteStateProbe />
        </MemoryRouter>
      </QueryClientProvider>
    </Provider>,
  );
  return { ...view, store };
}

describe('authentication routes and pages', () => {
  it('redirects an unauthenticated root visitor to the login page without dashboard chrome', async () => {
    renderAt('/');
    expect(
      await screen.findByRole('heading', { name: /sign in to your workspace/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open navigation menu' })).not.toBeInTheDocument();
  });

  it('renders login and registration pages with accessible fields', async () => {
    renderAt('/login');
    expect(await screen.findByLabelText('Email address')).toBeInTheDocument();
    expect(screen.getByLabelText('Password')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create an account' })).toHaveAttribute(
      'href',
      '/register',
    );

    cleanup();
    renderAt('/register');
    expect(await screen.findByLabelText('Full name')).toBeInTheDocument();
    expect(screen.getByLabelText('Confirm password')).toBeInTheDocument();
    expect(screen.getByText(/12 characters/i)).toBeInTheDocument();
  });

  it('shows frontend validation and registers without sending confirmation data to the API', async () => {
    const user = userEvent.setup();
    const { queryClient } = renderAt('/register');
    await screen.findByLabelText('Full name');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Enter your name')).toBeInTheDocument();
    expect(screen.getByText('Use at least 12 characters')).toBeInTheDocument();
    expect(registerAccount).not.toHaveBeenCalled();

    vi.mocked(registerAccount).mockResolvedValueOnce({
      success: true,
      requiresEmailVerification: true,
      maskedEmail: 't••••@example.com',
      message: 'Account created. The email provider accepted a verification message for delivery.',
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      resendAvailableAt: new Date(Date.now() - 1000).toISOString(),
      challengeExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      serverNow: new Date().toISOString(),
      deliveryStatus: 'accepted',
    });
    await user.type(screen.getByLabelText('Full name'), 'Taylor Morgan');
    await user.type(screen.getByLabelText('Email address'), 'taylor@example.com');
    await user.type(screen.getByLabelText('Password', { selector: 'input' }), 'BetterPassword2026');
    await user.type(screen.getByLabelText('Confirm password'), 'BetterPassword2026');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('heading', { name: /check your inbox/i })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /sign in to your workspace/i }),
    ).not.toBeInTheDocument();
    expect(registerAccount).toHaveBeenCalledWith(
      { name: 'Taylor Morgan', email: 'taylor@example.com', password: 'BetterPassword2026' },
      expect.any(Object),
    );
    await waitFor(() => expect(queryClient.getMutationCache().getAll()).toHaveLength(0));
  });

  it('routes a created account to verification recovery when SMTP delivery fails', async () => {
    const user = userEvent.setup();
    vi.mocked(registerAccount).mockRejectedValueOnce(
      Object.assign(
        new Error('Your account was created, but the verification email could not be confirmed.'),
        {
          accountCreated: true,
          requiresEmailVerification: true,
          maskedEmail: 't••••@example.com',
        },
      ),
    );
    vi.mocked(fetchVerificationChallenge).mockResolvedValueOnce({
      success: true,
      maskedEmail: 't••••@example.com',
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      resendAvailableAt: new Date(Date.now() - 1000).toISOString(),
      challengeExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      serverNow: new Date().toISOString(),
      deliveryStatus: 'failed',
      clockOffsetMs: 0,
    });
    renderAt('/register');
    await user.type(await screen.findByLabelText('Full name'), 'Taylor Morgan');
    await user.type(screen.getByLabelText('Email address'), 'taylor@example.com');
    await user.type(screen.getByLabelText('Password', { selector: 'input' }), 'BetterPassword2026');
    await user.type(screen.getByLabelText('Confirm password'), 'BetterPassword2026');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('heading', { name: /check your inbox/i })).toBeInTheDocument();
    expect(await screen.findByText(/verification email could not be sent/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /sign in to your workspace/i }),
    ).not.toBeInTheDocument();
  });

  it('validates bcrypt byte limits consistently for ASCII and Unicode passwords', () => {
    const values = { name: 'Taylor Morgan', email: 'taylor@example.com' };
    const asciiAtLimit = `${'A'}${'a'.repeat(70)}1`;
    const asciiTooLong = `${'A'}${'a'.repeat(71)}1`;
    const unicodeAtLimit = `Aa1${'é'.repeat(34)}x`;
    const unicodeTooLong = `Aa1${'é'.repeat(35)}`;

    expect(new TextEncoder().encode(asciiAtLimit).length).toBe(72);
    expect(
      registerSchema.safeParse({ ...values, password: asciiAtLimit, confirmPassword: asciiAtLimit })
        .success,
    ).toBe(true);
    expect(
      registerSchema.safeParse({ ...values, password: asciiTooLong, confirmPassword: asciiTooLong })
        .success,
    ).toBe(false);
    expect(new TextEncoder().encode(unicodeAtLimit).length).toBe(72);
    expect(
      registerSchema.safeParse({
        ...values,
        password: unicodeAtLimit,
        confirmPassword: unicodeAtLimit,
      }).success,
    ).toBe(true);
    expect(new TextEncoder().encode(unicodeTooLong).length).toBe(73);
    expect(
      registerSchema.safeParse({
        ...values,
        password: unicodeTooLong,
        confirmPassword: unicodeTooLong,
      }).success,
    ).toBe(false);
  });

  it('routes first-time login to email verification', async () => {
    const user = userEvent.setup();
    vi.mocked(loginAccount).mockResolvedValueOnce({
      success: true,
      requiresEmailVerification: true,
      maskedEmail: 't••••@example.com',
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
      challengeExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      serverNow: new Date().toISOString(),
      deliveryStatus: 'accepted',
      message: 'A verification code has been sent to your email.',
    });
    renderAt('/login');
    await user.type(await screen.findByLabelText('Email address'), 'taylor@example.com');
    await user.type(screen.getByLabelText('Password'), 'BetterPassword2026');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: /check your inbox/i })).toBeInTheDocument();
    expect(await screen.findByText('a•••@example.com')).toBeInTheDocument();
    expect(loginAccount).toHaveBeenCalledWith(
      { email: 'taylor@example.com', password: 'BetterPassword2026' },
      expect.any(Object),
    );
  });

  it('keeps the invitation only in memory through a first-login OTP challenge', async () => {
    const user = userEvent.setup();
    setInvitationContinuation('safe-invitation-token');
    vi.mocked(loginAccount).mockResolvedValueOnce({
      success: true,
      requiresEmailVerification: true,
      maskedEmail: 'i••••@example.com',
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
      challengeExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      serverNow: new Date().toISOString(),
      deliveryStatus: 'accepted',
      message: 'Verification required.',
    });
    renderAt('/login', null, { invitationEmail: 'invitee@example.com' });
    expect(await screen.findByLabelText('Email address')).toHaveValue('invitee@example.com');
    await user.type(screen.getByLabelText('Password'), 'BetterPassword2026');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: /check your inbox/i })).toBeInTheDocument();
    expect(screen.getByTestId('route-state-probe')).toHaveTextContent(
      '/verify-email::safe-invitation-token',
    );
    expect(getInvitationContinuationToken()).toBe('safe-invitation-token');
    expect(window.localStorage.getItem('safe-invitation-token')).toBeNull();
  });

  it('keeps an invitation in memory from registration through OTP verification', async () => {
    const user = userEvent.setup();
    setInvitationContinuation('safe-invitation-token');
    vi.mocked(registerAccount).mockResolvedValueOnce({
      success: true,
      requiresEmailVerification: true,
      maskedEmail: 'i••••@example.com',
      message: 'Verification required.',
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
      resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
      challengeExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      serverNow: new Date().toISOString(),
      deliveryStatus: 'accepted',
    });
    vi.mocked(verifyEmailCode).mockResolvedValueOnce(signedInUser);
    renderAt('/register', null, { invitationEmail: 'invitee@example.com' });
    await user.type(await screen.findByLabelText('Full name'), 'Taylor Morgan');
    expect(screen.getByLabelText('Email address')).toHaveValue('invitee@example.com');
    await user.type(screen.getByLabelText('Password', { selector: 'input' }), 'BetterPassword2026');
    await user.type(screen.getByLabelText('Confirm password'), 'BetterPassword2026');
    await user.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByRole('heading', { name: /check your inbox/i })).toBeInTheDocument();
    expect(screen.getByTestId('route-state-probe')).toHaveTextContent(
      '/verify-email::safe-invitation-token',
    );
    expect(getInvitationContinuationToken()).toBe('safe-invitation-token');

    const code = await screen.findByRole('textbox', { name: 'Six-digit email verification code' });
    await user.type(code, '123456');
    await user.click(screen.getByRole('button', { name: 'Verify email' }));
    await waitFor(
      () =>
        expect(screen.getByTestId('route-state-probe')).toHaveTextContent(
          '/invitations/accept::safe-invitation-token',
        ),
      { timeout: 2500 },
    );
    expect(getInvitationContinuationToken()).toBe('safe-invitation-token');
  });

  it('sends a returning verified user directly to the dashboard without an OTP step', async () => {
    const user = userEvent.setup();
    vi.mocked(loginAccount).mockResolvedValueOnce({
      success: true,
      requiresEmailVerification: false,
      user: signedInUser,
    });
    renderAt('/login');
    await user.type(await screen.findByLabelText('Email address'), signedInUser.email);
    await user.type(screen.getByLabelText('Password'), 'BetterPassword2026');
    vi.mocked(fetchCurrentUser).mockResolvedValue(signedInUser);
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('heading', { name: /good morning, alex/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /check your inbox/i })).not.toBeInTheDocument();
  });

  it('renders the OTP challenge, accepts a pasted code, and redirects after verification', async () => {
    const user = userEvent.setup();
    vi.mocked(verifyEmailCode).mockResolvedValueOnce(signedInUser);
    vi.mocked(fetchCurrentUser).mockResolvedValue(null);
    renderAt('/verify-email');

    const codeInput = await screen.findByRole('textbox', {
      name: 'Six-digit email verification code',
    });
    await user.click(codeInput);
    await user.paste('012345');
    expect(codeInput).toHaveValue('012345');
    vi.mocked(fetchCurrentUser).mockResolvedValue(signedInUser);
    await user.click(screen.getByRole('button', { name: 'Verify email' }));

    expect(
      await screen.findByText(/your email is verified and your session is active/i),
    ).toBeInTheDocument();
    expect(verifyEmailCode).toHaveBeenCalledWith('012345', expect.any(Object));
    vi.mocked(fetchCurrentUser).mockResolvedValue(signedInUser);
    expect(
      await screen.findByRole('heading', { name: /good morning, alex/i }, { timeout: 2500 }),
    ).toBeInTheDocument();
  });

  it('sends a replacement code after the user requests resend', async () => {
    const user = userEvent.setup();
    const nextExpiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
    vi.mocked(fetchVerificationChallenge).mockResolvedValue({
      success: true,
      maskedEmail: 'a•••@example.com',
      expiresAt: new Date(Date.now() - 1000).toISOString(),
      resendAvailableAt: new Date(Date.now() - 1000).toISOString(),
      challengeExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      serverNow: new Date().toISOString(),
      deliveryStatus: 'accepted',
      clockOffsetMs: 0,
    });
    vi.mocked(resendEmailCode).mockResolvedValueOnce({
      success: true,
      message: 'The email provider accepted a new verification message for delivery.',
      expiresAt: nextExpiresAt,
      resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
      challengeExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      serverNow: new Date().toISOString(),
      deliveryStatus: 'accepted',
      clockOffsetMs: 0,
    });
    const { queryClient } = renderAt('/verify-email');
    expect(await screen.findByText(/this code has expired/i)).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Resend code' }));
    await waitFor(() => expect(resendEmailCode).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(
        queryClient.getQueryData<{ expiresAt: string }>(['auth', 'verification-challenge']),
      ).toMatchObject({ expiresAt: nextExpiresAt }),
    );
    expect(screen.queryByText(/this code has expired/i)).not.toBeInTheDocument();
    expect(await screen.findByText(/accepted a new message/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /resend code in 01:0[01]/i })).toBeDisabled();
  });

  it('shows SMTP resend failure and adopts the server-provided replacement challenge times', async () => {
    const user = userEvent.setup();
    const nextExpiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
    vi.mocked(fetchVerificationChallenge).mockResolvedValue({
      success: true,
      maskedEmail: 't••••@example.com',
      expiresAt: new Date(Date.now() - 1000).toISOString(),
      resendAvailableAt: new Date(Date.now() - 1000).toISOString(),
      challengeExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
      serverNow: new Date().toISOString(),
      deliveryStatus: 'accepted',
      clockOffsetMs: 0,
    });
    vi.mocked(resendEmailCode).mockRejectedValueOnce(
      Object.assign(new Error('The email provider did not confirm the new verification message.'), {
        code: 'EMAIL_DELIVERY_FAILED',
        challenge: {
          expiresAt: nextExpiresAt,
          resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
          challengeExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
          serverNow: new Date().toISOString(),
          deliveryStatus: 'failed',
        },
      }),
    );
    const { queryClient } = renderAt('/verify-email');
    expect(await screen.findByText(/this code has expired/i)).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Resend code' }));
    expect(
      await screen.findByText(/provider did not confirm the new verification message/i),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        queryClient.getQueryData<{ expiresAt: string }>(['auth', 'verification-challenge']),
      ).toMatchObject({ expiresAt: nextExpiresAt }),
    );
    expect(screen.queryByText(/this code has expired/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /resend code in 01:0[01]/i })).toBeDisabled();
  });

  it('offers credential-based recovery when the overall verification challenge expires', async () => {
    vi.mocked(fetchVerificationChallenge).mockRejectedValueOnce(
      Object.assign(
        new Error('This verification session has expired. Sign in again to continue.'),
        { code: 'CHALLENGE_EXPIRED' },
      ),
    );
    renderAt('/verify-email');
    expect(
      await screen.findByText(/verification session has expired\. sign in again to continue/i),
    ).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: /back to sign in/i })).toHaveAttribute(
      'href',
      '/login',
    );
  });

  it('redirects unauthenticated visitors away from dashboard modules', async () => {
    renderAt('/projects');
    expect(
      await screen.findByRole('heading', { name: /sign in to your workspace/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Projects', level: 1 })).not.toBeInTheDocument();
  });
});

describe('protected dashboard and account menu', () => {
  it('restores a valid session and displays the actual user identity', async () => {
    renderAt('/dashboard', signedInUser);
    expect(await screen.findByRole('heading', { name: /good morning, alex/i })).toBeInTheDocument();
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Open user menu for Alex Morgan' }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('Alex Morgan')).toBeInTheDocument();
    expect(within(menu).getByText('alex@example.com')).toBeInTheDocument();
  });

  it('keeps the dashboard mounted during a background session refetch', async () => {
    const rendered = renderAt('/dashboard', signedInUser);
    expect(await screen.findByRole('heading', { name: /good morning, alex/i })).toBeInTheDocument();
    await waitFor(() =>
      expect(rendered.queryClient.getQueryState(authQueryKey)?.fetchStatus).toBe('idle'),
    );

    let finishFetch: ((user: PublicUser) => void) | undefined;
    vi.mocked(fetchCurrentUser).mockReturnValueOnce(
      new Promise<PublicUser>((resolve) => {
        finishFetch = resolve;
      }),
    );
    const initialRequestCount = vi.mocked(fetchCurrentUser).mock.calls.length;
    const refetch = rendered.queryClient.invalidateQueries({ queryKey: authQueryKey });
    await waitFor(() => expect(fetchCurrentUser).toHaveBeenCalledTimes(initialRequestCount + 1));

    expect(screen.getByRole('heading', { name: /good morning, alex/i })).toBeInTheDocument();
    expect(screen.queryByText(/checking your session/i)).not.toBeInTheDocument();
    finishFetch?.(signedInUser);
    await refetch;
  });

  it('clears prior user-scoped query data when the authenticated account changes', async () => {
    const rendered = renderAt('/dashboard', signedInUser);
    await screen.findByRole('heading', { name: /good morning, alex/i });
    await waitFor(() =>
      expect(rendered.queryClient.getQueryState(authQueryKey)?.fetchStatus).toBe('idle'),
    );
    rendered.queryClient.setQueryData(['user-data', 'projects'], ['private project data']);
    vi.mocked(fetchCurrentUser).mockResolvedValueOnce({
      ...signedInUser,
      id: 'user-2',
      name: 'Jordan Lee',
      email: 'jordan@example.com',
    });

    await rendered.queryClient.invalidateQueries({ queryKey: authQueryKey });

    expect(rendered.queryClient.getQueryData(['user-data', 'projects'])).toBeUndefined();
    expect(
      await screen.findByRole('heading', { name: /good morning, jordan/i }),
    ).toBeInTheDocument();
  });

  it('redirects invalid sessions to login', async () => {
    renderAt('/dashboard');
    expect(
      await screen.findByRole('heading', { name: /sign in to your workspace/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /good morning/i })).not.toBeInTheDocument();
  });

  it('shows the initial session network error and offers a working retry', async () => {
    const user = userEvent.setup();
    vi.mocked(fetchCurrentUser)
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockResolvedValueOnce(null);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderWithClient('/dashboard', queryClient);

    expect(
      await screen.findByRole('heading', { name: /couldn.t check your session/i }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(
      await screen.findByRole('heading', { name: /sign in to your workspace/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /good morning/i })).not.toBeInTheDocument();
  });

  it('redirects to login when a background revalidation confirms session expiry', async () => {
    const rendered = renderAt('/dashboard', signedInUser);
    await screen.findByRole('heading', { name: /good morning, alex/i });
    await waitFor(() =>
      expect(rendered.queryClient.getQueryState(authQueryKey)?.fetchStatus).toBe('idle'),
    );
    vi.mocked(fetchCurrentUser).mockResolvedValue(null);

    await rendered.queryClient.invalidateQueries({ queryKey: authQueryKey });

    expect(
      await screen.findByRole('heading', { name: /sign in to your workspace/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /good morning, alex/i })).not.toBeInTheDocument();
  });

  it('logs out and returns to the login page', async () => {
    const user = userEvent.setup();
    vi.mocked(logoutAccount).mockResolvedValueOnce(undefined);
    const rendered = renderAt('/dashboard', signedInUser);
    rendered.queryClient.setQueryData(['user-data', 'projects'], ['private project data']);
    rendered.queryClient.setQueryData(
      ['workspaces', signedInUser.id, 'all'],
      ['private workspace data'],
    );
    rendered.store.dispatch(
      setActiveWorkspace({ userId: signedInUser.id, workspaceId: 'workspace-a' }),
    );
    await screen.findByRole('heading', { name: /good morning, alex/i });
    vi.mocked(fetchCurrentUser).mockResolvedValue(null);
    await user.click(screen.getByRole('button', { name: 'Open user menu for Alex Morgan' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Sign out' }));
    expect(
      await screen.findByRole('heading', { name: /sign in to your workspace/i }),
    ).toBeInTheDocument();
    expect(logoutAccount).toHaveBeenCalledOnce();
    expect(rendered.queryClient.getQueryData(['user-data', 'projects'])).toBeUndefined();
    expect(
      rendered.queryClient.getQueryData(['workspaces', signedInUser.id, 'all']),
    ).toBeUndefined();
    expect(rendered.store.getState().ui.activeWorkspace).toBeNull();
  });

  it('clears cached workspace data when authentication resolves to a different account', async () => {
    const rendered = renderAt('/dashboard', signedInUser);
    await screen.findByRole('heading', { name: /good morning, alex/i });
    rendered.queryClient.setQueryData(
      ['workspaces', signedInUser.id, 'all'],
      ['private workspace data'],
    );
    const nextUser: PublicUser = {
      ...signedInUser,
      id: 'user-2',
      name: 'Jordan Lee',
      email: 'jordan@example.com',
    };
    vi.mocked(fetchCurrentUser).mockResolvedValueOnce(nextUser);
    await rendered.queryClient.invalidateQueries({ queryKey: authQueryKey });
    expect(
      await screen.findByRole('heading', { name: /good morning, jordan/i }),
    ).toBeInTheDocument();
    expect(
      rendered.queryClient.getQueryData(['workspaces', signedInUser.id, 'all']),
    ).toBeUndefined();
  });

  it('revalidates the session and redirects to login after a workspace request returns 401', async () => {
    const rendered = renderAt('/workspaces', signedInUser);
    expect(await screen.findByRole('heading', { name: 'My Workspaces' })).toBeInTheDocument();
    vi.mocked(fetchCurrentUser).mockResolvedValue(null);
    vi.mocked(listWorkspaces).mockRejectedValueOnce(
      Object.assign(new Error('private server detail'), { status: 401 }),
    );
    await rendered.queryClient.invalidateQueries({
      queryKey: ['workspaces', signedInUser.id, 'list'],
    });
    expect(
      await screen.findByRole('heading', { name: /sign in to your workspace/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText('private server detail')).not.toBeInTheDocument();
  });

  it.each(navigationItems.filter((item) => item.to !== '/dashboard'))(
    'renders the $label module route for a verified user',
    async ({ to, label }) => {
      renderAt(to, signedInUser);
      const expectedTitle =
        to === '/workspaces' ? 'My Workspaces' : to === '/team' ? 'No workspace selected' : label;
      expect(
        await screen.findByRole('heading', { name: expectedTitle, level: 1 }),
      ).toBeInTheDocument();
    },
  );

  it('renders the custom not found page for unknown paths', () => {
    renderAt('/somewhere-else');
    expect(screen.getByRole('heading', { name: /gone off track/i })).toBeInTheDocument();
  });
});

describe('responsive navigation, theme and dashboard health', () => {
  it('opens the mobile navigation drawer and closes it after navigation', async () => {
    const user = userEvent.setup();
    renderAt('/dashboard', signedInUser);

    const desktopIndicator = await screen.findByTestId('active-navigation-indicator');
    await user.click(await screen.findByRole('button', { name: 'Open navigation menu' }));
    const dialog = await screen.findByRole('dialog', { name: 'WorkSync navigation' });
    const mobileIndicator = within(dialog).getByTestId('active-navigation-indicator');
    expect(mobileIndicator).not.toBe(desktopIndicator);
    await user.click(within(dialog).getByRole('link', { name: 'Projects' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'WorkSync navigation' })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('heading', { name: 'Projects', level: 1 })).toBeInTheDocument();
  });

  it('updates the active sidebar item when navigating from breadcrumbs', async () => {
    const user = userEvent.setup();
    renderAt('/projects', signedInUser);

    await screen.findByRole('heading', { name: 'Projects', level: 1 });
    await user.click(
      within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', {
        name: 'Home',
      }),
    );
    expect(await screen.findByRole('link', { name: 'Dashboard' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('closes the mobile drawer with Escape and the overlay, then restores focus', async () => {
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    const user = userEvent.setup();
    renderAt('/dashboard', signedInUser);

    const menuButton = await screen.findByRole('button', { name: 'Open navigation menu' });
    await user.click(menuButton);
    expect(menuButton).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByRole('dialog', { name: 'WorkSync navigation' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'WorkSync navigation' })).not.toBeInTheDocument(),
    );
    expect(menuButton).toHaveFocus();
    expect(menuButton).toHaveAttribute('aria-expanded', 'false');

    await user.click(menuButton);
    await screen.findByRole('dialog', { name: 'WorkSync navigation' });
    const overlay = document.querySelector('.drawer-overlay');
    expect(overlay).not.toBeNull();
    await user.click(overlay!);
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'WorkSync navigation' })).not.toBeInTheDocument(),
    );

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: previousWidth });
  });

  it('closes the mobile drawer when resized to desktop without changing the desktop preference', async () => {
    const previousWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, 'true');
    const user = userEvent.setup();
    renderAt('/dashboard', signedInUser);

    await user.click(await screen.findByRole('button', { name: 'Open navigation menu' }));
    const dialog = await screen.findByRole('dialog', { name: 'WorkSync navigation' });
    expect(dialog).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Projects' })).not.toHaveAttribute('title');
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    fireEvent(window, new Event('resize'));

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'WorkSync navigation' })).not.toBeInTheDocument(),
    );
    expect(window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)).toBe('true');
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: previousWidth });
  });

  it('restores and persists the desktop collapsed preference across application initialization', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, 'true');
    renderAt('/dashboard', signedInUser);

    expect(await screen.findByRole('button', { name: 'Expand sidebar' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute(
      'aria-controls',
      'worksync-desktop-sidebar',
    );
    await user.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    await waitFor(() =>
      expect(window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)).toBe('false'),
    );

    cleanup();
    renderAt('/dashboard', signedInUser);
    expect(await screen.findByRole('button', { name: 'Collapse sidebar' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await user.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    await waitFor(() =>
      expect(window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)).toBe('true'),
    );
  });

  it('keeps sidebar controls functional when persisting preferences throws', async () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage denied');
    });
    const user = userEvent.setup();
    renderAt('/dashboard', signedInUser);

    await user.click(await screen.findByRole('button', { name: 'Collapse sidebar' }));
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    setItemSpy.mockRestore();
  });

  it('persists a changed theme preference', async () => {
    const user = userEvent.setup();
    renderAt('/dashboard', signedInUser);
    await user.click(await screen.findByRole('button', { name: 'Switch to dark mode' }));
    await waitFor(() => expect(document.documentElement).toHaveClass('dark'));
    expect(window.localStorage.getItem('worksync-theme')).toBe('dark');
    await user.click(screen.getByRole('button', { name: 'Switch to light mode' }));
    await waitFor(() => expect(document.documentElement).not.toHaveClass('dark'));
    expect(window.localStorage.getItem('worksync-theme')).toBe('light');
  });

  it('supports collapsing and expanding the desktop sidebar', async () => {
    const user = userEvent.setup();
    renderAt('/dashboard', signedInUser);
    await user.click(await screen.findByRole('button', { name: 'Collapse sidebar' }));
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
  });

  it('shows a connected API and database status', async () => {
    vi.mocked(fetchHealth).mockResolvedValueOnce({
      success: true,
      message: 'WorkSync AI API is running',
      database: 'connected',
    });
    renderAt('/dashboard', signedInUser);
    expect(await screen.findByText('All systems operational')).toBeInTheDocument();
  });

  it('shows database-unavailable and health error states accurately', async () => {
    renderAt('/dashboard', signedInUser);
    expect(await screen.findByText('API available; database unavailable')).toBeInTheDocument();
    expect(await screen.findByText('Database unavailable', { selector: 'p' })).toBeInTheDocument();

    vi.mocked(fetchHealth).mockRejectedValueOnce(
      new HealthRequestError('network', 'request failed'),
    );
    renderAt('/dashboard', signedInUser);
    expect(await screen.findByText('API is unreachable')).toBeInTheDocument();
  });

  it.each([
    ['timeout', 'API request timed out', 'The server did not respond in time'],
    ['rate_limited', 'Health check rate-limited', 'The API is reachable'],
    ['server_error', 'API returned an error', 'database status is unknown'],
    ['invalid_response', 'Unexpected API response', 'response could not be validated'],
  ])('shows the %s health failure accurately', async (kind, title, description) => {
    vi.mocked(fetchHealth).mockRejectedValueOnce(
      new HealthRequestError(kind as HealthFailureKind, 'request failed'),
    );
    renderAt('/dashboard', signedInUser);
    expect(await screen.findByText(title)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(description, 'i'))).toBeInTheDocument();
  });

  it('shows a loading state while the health request is pending', async () => {
    vi.mocked(fetchHealth).mockReturnValueOnce(new Promise<HealthResponse>(() => undefined));
    renderAt('/dashboard', signedInUser);
    expect(await screen.findByText('Checking connection')).toBeInTheDocument();
  });
});
