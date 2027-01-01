import { useLayoutEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, LoaderCircle, MailOpen, XCircle } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AuthAlert } from '@/components/auth/AuthInput';
import { Button } from '@/components/ui/button';
import { teamErrorMessage } from '@/components/team/teamPresentation';
import { useAuth, useLogout } from '@/hooks/useAuth';
import { useWorkspaceSelection } from '@/hooks/useWorkspaceSelection';
import {
  useAcceptInvitation,
  useDeclineInvitation,
  useInvitationPreview,
} from '@/hooks/useWorkspaceTeam';
import { listAllWorkspaces } from '@/services/workspaceApi';
import { workspaceKeys } from '@/hooks/useWorkspaces';
import {
  captureInvitationContinuation,
  clearInvitationContinuation,
  clearInvitationTokenFromBrowserHistory,
  hasInvitationTokenInRouteState,
} from '@/services/invitationContinuation';

interface InvitationRouteState {
  invitationToken?: string;
  notice?: string;
}

export function InvitationAcceptancePage() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const routeState = location.state as InvitationRouteState | null;
  const [token, setToken] = useState(() => captureInvitationContinuation(routeState));
  const [notice, setNotice] = useState(routeState?.notice ?? '');
  const [completed, setCompleted] = useState(false);
  const auth = useAuth();
  const userId = auth.data?.id;
  const workspaceSelection = useWorkspaceSelection(userId);
  const preview = useInvitationPreview();
  const accept = useAcceptInvitation(userId);
  const decline = useDeclineInvitation();
  const logout = useLogout();

  useLayoutEffect(() => {
    if (location.hash || hasInvitationTokenInRouteState(routeState)) {
      clearInvitationTokenFromBrowserHistory();
    }
  }, [location.hash, routeState]);

  function clearFlow(): void {
    clearInvitationContinuation();
    setToken(null);
    queryClient.removeQueries({ queryKey: ['invitation-preview'] });
  }

  function abandonInvitation(): void {
    clearFlow();
    navigate('/login', { replace: true });
  }

  function openAuth(path: '/login' | '/register') {
    navigate(path, { state: { invitationEmail: preview.data?.email } });
  }

  async function acceptInvite() {
    if (!token) return;
    let result: Awaited<ReturnType<typeof accept.mutateAsync>>;
    try {
      result = await accept.mutateAsync();
    } catch (error) {
      setNotice(teamErrorMessage(error, 'The invitation could not be accepted.'));
      return;
    }
    clearFlow();
    try {
      if (userId) {
        const workspaces = await queryClient.fetchQuery({
          queryKey: workspaceKeys.all(userId),
          queryFn: listAllWorkspaces,
          staleTime: 0,
        });
        const acceptedWorkspace = workspaces.find(
          (workspace) => workspace.id === result.workspaceId,
        );
        if (acceptedWorkspace) {
          workspaceSelection.selectWorkspace(acceptedWorkspace);
          navigate(`/workspaces/${acceptedWorkspace.id}`, { replace: true });
          return;
        }
      }
      setNotice(`You joined ${result.workspaceName}. Open the workspaces list to continue.`);
      navigate('/workspaces', { replace: true });
    } catch {
      setNotice(`You joined ${result.workspaceName}. Open the workspaces list to continue.`);
      navigate('/workspaces', { replace: true });
    }
  }

  async function declineInvite() {
    if (!token) return;
    try {
      await decline.mutateAsync();
      setNotice('You declined this invitation.');
      clearFlow();
      setCompleted(true);
    } catch (error) {
      setNotice(teamErrorMessage(error, 'The invitation could not be declined.'));
    }
  }

  async function handleDifferentAccount() {
    try {
      await logout.mutateAsync();
      openAuth('/login');
    } catch {
      setNotice(
        'Your session could not be cleared. Try signing out again before using another account.',
      );
    }
  }

  if (completed) {
    return (
      <main className="grid min-h-screen place-items-center bg-background px-4 py-8 text-foreground">
        <section className="w-full max-w-lg rounded-2xl border border-border bg-surface p-6 text-center shadow-card sm:p-8">
          <CheckCircle2 className="mx-auto size-8 text-emerald-600 dark:text-emerald-400" />
          <h1 className="mt-4 font-display text-2xl font-semibold">Invitation declined</h1>
          <p className="mt-2 text-sm text-muted-foreground" role="status">
            {notice}
          </p>
          <Button asChild variant="outline" className="mt-5">
            <Link to="/workspaces">Go to workspaces</Link>
          </Button>
        </section>
      </main>
    );
  }

  if (!token) {
    return (
      <main className="grid min-h-screen place-items-center bg-background px-4 py-8 text-foreground">
        <section className="w-full max-w-lg rounded-2xl border border-border bg-surface p-6 text-center shadow-card sm:p-8">
          <XCircle className="mx-auto size-8 text-rose-600" />
          <h1 className="mt-4 font-display text-2xl font-semibold">Invitation link unavailable</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Open the complete invitation link from your email.
          </p>
          <Button asChild variant="outline" className="mt-5">
            <Link to="/login">Go to sign in</Link>
          </Button>
        </section>
      </main>
    );
  }

  const signedIn = Boolean(auth.data?.isEmailVerified);
  const emailMatches = Boolean(
    auth.data?.email &&
    preview.data?.email &&
    auth.data.email.toLowerCase() === preview.data.email.toLowerCase(),
  );

  return (
    <main className="grid min-h-screen place-items-center bg-background px-4 py-8 text-foreground">
      <section className="w-full max-w-lg rounded-2xl border border-border bg-surface p-6 shadow-card sm:p-8">
        <Link
          to="/login"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-primary"
        >
          <ArrowLeft className="size-3.5" /> WorkSync AI
        </Link>
        <span className="mt-6 grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
          <MailOpen className="size-5" />
        </span>
        <h1 className="mt-4 font-display text-2xl font-semibold">Workspace invitation</h1>

        {auth.isPending || preview.isPending ? (
          <p className="mt-5 flex items-center gap-2 text-sm text-muted-foreground" role="status">
            <LoaderCircle className="size-4 animate-spin" /> Checking the invitation
          </p>
        ) : preview.isError ? (
          <div className="mt-4 space-y-4">
            <AuthAlert>
              {teamErrorMessage(preview.error, 'This invitation link could not be verified.')}
            </AuthAlert>
            <Button asChild variant="outline">
              <Link to="/login">Go to sign in</Link>
            </Button>
            <Button variant="ghost" onClick={abandonInvitation}>
              Leave invitation flow
            </Button>
          </div>
        ) : preview.data ? (
          <>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              <span className="font-semibold text-foreground">{preview.data.inviterName}</span>{' '}
              invited you to join{' '}
              <span className="font-semibold text-foreground">{preview.data.workspaceName}</span> as
              a{' '}
              <span className="font-semibold text-foreground">
                {preview.data.role.toLowerCase()}
              </span>
              .
            </p>
            <p className="mt-3 text-xs text-muted-foreground">
              Invitation for {preview.data.email} · Expires{' '}
              {new Date(preview.data.expiresAt).toLocaleString()}
            </p>
            {!preview.data.workspaceAvailable && (
              <AuthAlert>This workspace is not currently available.</AuthAlert>
            )}
            {notice && (
              <p
                className="mt-4 rounded-xl border border-primary/20 bg-primary/5 px-3.5 py-3 text-sm"
                role="status"
                aria-live="polite"
              >
                {notice}
              </p>
            )}
            {preview.data.status !== 'PENDING' && (
              <p
                className="mt-4 rounded-xl border border-border bg-muted/40 px-3.5 py-3 text-sm text-muted-foreground"
                role="status"
              >
                This invitation is {preview.data.status.toLowerCase()}.
              </p>
            )}
            {!signedIn ? (
              <div className="mt-6 grid gap-2 sm:grid-cols-2">
                <Button
                  disabled={!preview.data.workspaceAvailable || preview.data.status !== 'PENDING'}
                  onClick={() => void openAuth('/login')}
                >
                  Sign in to accept
                </Button>
                <Button
                  variant="outline"
                  disabled={!preview.data.workspaceAvailable || preview.data.status !== 'PENDING'}
                  onClick={() => void openAuth('/register')}
                >
                  Create account
                </Button>
              </div>
            ) : !emailMatches ? (
              <div className="mt-5 space-y-3">
                <AuthAlert>
                  Sign in with the verified email address shown on this invitation.
                </AuthAlert>
                <Button
                  variant="outline"
                  disabled={logout.isPending}
                  onClick={() => void handleDifferentAccount()}
                >
                  {logout.isPending && <LoaderCircle className="size-4 animate-spin" />} Use another
                  account
                </Button>
              </div>
            ) : preview.data.status === 'PENDING' && preview.data.workspaceAvailable ? (
              <div className="mt-6 flex flex-col gap-2 sm:flex-row">
                <Button
                  disabled={accept.isPending || decline.isPending}
                  onClick={() => void acceptInvite()}
                >
                  {accept.isPending ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="size-4" />
                  )}
                  Accept invitation
                </Button>
                <Button
                  variant="outline"
                  disabled={accept.isPending || decline.isPending}
                  onClick={() => void declineInvite()}
                >
                  {decline.isPending && <LoaderCircle className="size-4 animate-spin" />} Decline
                </Button>
              </div>
            ) : null}
            {notice && (accept.isError || decline.isError) && (
              <p className="mt-3 text-sm text-rose-700 dark:text-rose-300" role="alert">
                {notice}
              </p>
            )}
            <Button className="mt-5" variant="ghost" onClick={abandonInvitation}>
              Leave invitation flow
            </Button>
          </>
        ) : null}
      </section>
    </main>
  );
}
