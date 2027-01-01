import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, LoaderCircle, MailCheck } from 'lucide-react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { AuthAlert, AuthNotice } from '@/components/auth/AuthInput';
import { authQueryKey } from '@/hooks/useAuth';
import {
  fetchVerificationChallenge,
  getAuthError,
  resendEmailCode,
  verifyEmailCode,
} from '@/services/authApi';
import {
  captureInvitationContinuation,
  clearInvitationTokenFromBrowserHistory,
  getInvitationContinuationToken,
  hasInvitationTokenInRouteState,
} from '@/services/invitationContinuation';

const otpFormSchema = z.object({ otp: z.string().regex(/^\d{6}$/, 'Enter all six digits') });
type OtpForm = z.infer<typeof otpFormSchema>;

function formatCountdown(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, '0');
  const seconds = (totalSeconds % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
}

export function VerifyEmailPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const locationState = location.state as {
    maskedEmail?: string;
    deliveryAccepted?: boolean;
    invitationToken?: string;
  } | null;
  useState(() => captureInvitationContinuation(locationState));
  const stateEmail = locationState?.maskedEmail;
  const [clock, setClock] = useState(() => Date.now());
  const [verified, setVerified] = useState(false);
  const challengeQuery = useQuery({
    queryKey: ['auth', 'verification-challenge'],
    queryFn: fetchVerificationChallenge,
    retry: false,
    staleTime: 15_000,
  });
  const {
    handleSubmit,
    control,
    setValue,
    formState: { errors },
  } = useForm<OtpForm>({
    resolver: zodResolver(otpFormSchema),
    mode: 'onTouched',
    defaultValues: { otp: '' },
  });
  const otpValue = useWatch({ control, name: 'otp' }) ?? '';

  useLayoutEffect(() => {
    if (location.hash || hasInvitationTokenInRouteState(locationState)) {
      clearInvitationTokenFromBrowserHistory();
    }
  }, [location.hash, locationState]);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const expiresAt = challengeQuery.data?.expiresAt;
  const resendAvailableAt = challengeQuery.data?.resendAvailableAt;
  const clockOffsetMs = challengeQuery.data?.clockOffsetMs ?? 0;
  const otpSecondsLeft = useMemo(
    () =>
      expiresAt
        ? Math.max(0, Math.ceil((new Date(expiresAt).getTime() - (clock + clockOffsetMs)) / 1000))
        : 0,
    [clock, clockOffsetMs, expiresAt],
  );
  const resendSecondsLeft = useMemo(
    () =>
      resendAvailableAt
        ? Math.max(
            0,
            Math.ceil((new Date(resendAvailableAt).getTime() - (clock + clockOffsetMs)) / 1000),
          )
        : 0,
    [clock, clockOffsetMs, resendAvailableAt],
  );

  const verifyMutation = useMutation({
    mutationFn: verifyEmailCode,
    onSuccess: (user) => {
      setVerified(true);
      window.setTimeout(() => {
        if (getInvitationContinuationToken()) {
          navigate('/invitations/accept', { replace: true });
          queryClient.setQueryData(authQueryKey, user);
        } else {
          queryClient.setQueryData(authQueryKey, user);
          navigate('/dashboard', { replace: true });
        }
      }, 800);
    },
  });
  const resendMutation = useMutation({
    mutationFn: resendEmailCode,
    onSuccess: (result) => {
      setValue('otp', '', { shouldValidate: false });
      queryClient.setQueryData(['auth', 'verification-challenge'], (current) =>
        current ? { ...current, ...result } : current,
      );
    },
    onError: async (error) => {
      const authError = getAuthError(error, 'A new code could not be sent.');
      if (authError.challenge) {
        const serverChallenge = authError.challenge;
        setValue('otp', '', { shouldValidate: false });
        queryClient.setQueryData(['auth', 'verification-challenge'], (current) =>
          current
            ? {
                ...current,
                ...serverChallenge,
                clockOffsetMs: Date.parse(serverChallenge.serverNow) - Date.now(),
              }
            : current,
        );
      } else {
        if (
          ['REQUEST_TIMEOUT', 'NETWORK_ERROR', 'INTERNAL_SERVER_ERROR'].includes(
            authError.code ?? '',
          )
        ) {
          setValue('otp', '', { shouldValidate: false });
        }
        await challengeQuery.refetch();
      }
    },
  });

  const verifyError = verifyMutation.error
    ? getAuthError(verifyMutation.error, 'The code could not be verified.')
    : null;
  const resendError = resendMutation.error
    ? getAuthError(resendMutation.error, 'A new code could not be sent.')
    : null;
  const challengeError = challengeQuery.error
    ? getAuthError(challengeQuery.error, 'This verification session is unavailable.')
    : null;
  const displayedEmail = challengeQuery.data?.maskedEmail ?? stateEmail;
  const deliveryStatus = challengeQuery.data?.deliveryStatus;
  const deliveryWarning =
    deliveryStatus === 'accepted'
      ? null
      : deliveryStatus === 'pending'
        ? 'The verification email is still being processed. Refresh this page in a moment if it does not arrive.'
        : deliveryStatus === 'rejected'
          ? 'The email provider rejected the verification message. You can request a replacement code after the cooldown.'
          : deliveryStatus === 'unknown'
            ? 'We could not confirm that the email provider accepted the message. Check your inbox, then request a replacement code if needed.'
            : 'The verification email could not be sent. You can safely retry after the cooldown.';
  const challengeExpired = challengeError?.code === 'CHALLENGE_EXPIRED';

  return (
    <div>
      <span className="mb-5 grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
        {verified ? (
          <CheckCircle2 className="size-6" aria-hidden="true" />
        ) : (
          <MailCheck className="size-6" aria-hidden="true" />
        )}
      </span>
      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.15em] text-primary">
        Email check
      </p>
      <h1 className="font-display text-[29px] font-semibold tracking-tight text-foreground sm:text-[32px]">
        {verified ? 'Email verified' : 'Check your inbox'}
      </h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        {verified ? (
          'Your account is ready. Taking you to your workspace…'
        ) : displayedEmail ? (
          <>
            Enter the six-digit code sent to{' '}
            <span className="font-semibold text-foreground">{displayedEmail}</span>.
          </>
        ) : (
          'Enter the six-digit code sent to your registered email address.'
        )}
      </p>

      {verified && (
        <div className="mt-6">
          <AuthNotice>Your email is verified and your session is active.</AuthNotice>
        </div>
      )}
      {challengeQuery.isPending && (
        <div className="mt-7 flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Loading verification
          session…
        </div>
      )}
      {deliveryWarning && challengeQuery.data && (
        <div className="mt-5">
          <AuthAlert>{deliveryWarning}</AuthAlert>
        </div>
      )}
      {challengeError && (
        <div className="mt-6 space-y-3">
          <AuthAlert>{challengeError.message}</AuthAlert>
          {[
            'REQUEST_TIMEOUT',
            'NETWORK_ERROR',
            'DATABASE_UNAVAILABLE',
            'INTERNAL_SERVER_ERROR',
          ].includes(challengeError.code ?? '') && (
            <button
              type="button"
              disabled={challengeQuery.isFetching}
              onClick={() => void challengeQuery.refetch()}
              className="text-sm font-semibold text-primary hover:underline disabled:opacity-60"
            >
              {challengeQuery.isFetching ? 'Checking verification session…' : 'Retry'}
            </button>
          )}
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
          >
            <ArrowLeft className="size-4" aria-hidden="true" /> Back to sign in
          </Link>
        </div>
      )}

      {!verified && challengeQuery.data && !challengeExpired && (
        <>
          {resendMutation.isSuccess && (
            <div className="mt-5">
              <AuthNotice>
                The email provider accepted a new message. Check your inbox and spam folder.
              </AuthNotice>
            </div>
          )}
          {verifyError && (
            <div className="mt-5">
              <AuthAlert>{verifyError.message}</AuthAlert>
            </div>
          )}
          {resendError && (
            <div className="mt-5">
              <AuthAlert>{resendError.message}</AuthAlert>
            </div>
          )}
          {otpSecondsLeft === 0 && (
            <p
              className="mt-5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-200"
              role="status"
            >
              This code has expired. Request a new code to continue.
            </p>
          )}
          <form
            className="mt-6 space-y-5"
            onSubmit={handleSubmit((values) => verifyMutation.mutate(values.otp))}
            noValidate
          >
            <div className="space-y-1.5">
              <label htmlFor="verification-otp" className="text-[13px] font-medium text-foreground">
                Six-digit verification code
              </label>
              <Controller
                control={control}
                name="otp"
                render={({ field }) => (
                  <input
                    {...field}
                    id="verification-otp"
                    value={otpValue}
                    onChange={(event) =>
                      setValue('otp', event.currentTarget.value.replace(/\D/g, '').slice(0, 6), {
                        shouldTouch: true,
                        shouldValidate: true,
                      })
                    }
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    autoFocus
                    pattern="[0-9]{6}"
                    maxLength={6}
                    placeholder="000000"
                    aria-label="Six-digit email verification code"
                    aria-invalid={Boolean(errors.otp)}
                    aria-describedby={
                      errors.otp ? 'verification-otp-error' : 'verification-otp-help'
                    }
                    className="h-14 w-full rounded-xl border border-border bg-surface px-4 text-center font-mono text-xl font-semibold tracking-[0.65em] text-foreground outline-none transition placeholder:text-muted-foreground/35 focus:border-primary/60 focus:ring-4 focus:ring-primary/10 aria-[invalid=true]:border-rose-500"
                  />
                )}
              />
              {errors.otp ? (
                <p
                  id="verification-otp-error"
                  className="text-xs text-rose-600 dark:text-rose-400"
                  role="alert"
                >
                  {errors.otp.message}
                </p>
              ) : (
                <p id="verification-otp-help" className="text-xs text-muted-foreground">
                  You can paste the full code here.
                </p>
              )}
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Code expires in five minutes</span>
              <span aria-live="polite">
                {otpSecondsLeft > 0 ? formatCountdown(otpSecondsLeft) : 'Expired'}
              </span>
            </div>
            <button
              type="submit"
              disabled={
                verifyMutation.isPending ||
                otpValue.length !== 6 ||
                otpSecondsLeft === 0 ||
                challengeQuery.data.deliveryStatus !== 'accepted'
              }
              className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white shadow-sm shadow-primary/20 transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {verifyMutation.isPending ? (
                <>
                  <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Verifying…
                </>
              ) : (
                'Verify email'
              )}
            </button>
          </form>

          <div className="mt-5 flex flex-col items-center gap-3 text-center">
            <button
              type="button"
              disabled={resendMutation.isPending || resendSecondsLeft > 0}
              onClick={() => resendMutation.mutate()}
              className="text-sm font-semibold text-primary hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline"
            >
              {resendMutation.isPending
                ? 'Sending a new code…'
                : resendSecondsLeft > 0
                  ? `Resend code in ${formatCountdown(resendSecondsLeft)}`
                  : 'Resend code'}
            </button>
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" /> Back to sign in
            </Link>
          </div>
          <p className="mt-5 text-center text-xs leading-5 text-muted-foreground">
            Didn&apos;t receive the code? Check your spam or junk folder and make sure the masked
            address above is the one you intended to use.
          </p>
        </>
      )}

      <p className="mt-8 text-center text-xs leading-5 text-muted-foreground">
        For your security, never share this code with anyone.
      </p>
    </div>
  );
}
