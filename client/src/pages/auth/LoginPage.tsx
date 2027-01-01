import { useLayoutEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, LoaderCircle, LockKeyhole } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { AuthAlert, AuthInput, PasswordInput } from '@/components/auth/AuthInput';
import { authQueryKey } from '@/hooks/useAuth';
import { getAuthError, loginAccount } from '@/services/authApi';
import {
  captureInvitationContinuation,
  clearInvitationTokenFromBrowserHistory,
  getInvitationContinuationToken,
  hasInvitationTokenInRouteState,
} from '@/services/invitationContinuation';

const loginSchema = z.object({
  email: z.email('Enter a valid email address').max(254),
  password: z.string().min(1, 'Enter your password'),
});

type LoginValues = z.infer<typeof loginSchema>;

interface LoginLocationState {
  from?: { pathname?: string };
  invitationToken?: string;
  invitationEmail?: string;
}

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const state = location.state as LoginLocationState | null;
  useState(() => captureInvitationContinuation(state));
  const [formError, setFormError] = useState('');
  const mutation = useMutation({ mutationFn: loginAccount, gcTime: 0 });
  const {
    register,
    handleSubmit,
    resetField,
    formState: { errors },
  } = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: state?.invitationEmail ?? '', password: '' },
  });
  useLayoutEffect(() => {
    if (location.hash || hasInvitationTokenInRouteState(state)) {
      clearInvitationTokenFromBrowserHistory();
    }
  }, [location.hash, state]);
  async function submitLogin(values: LoginValues) {
    try {
      const result = await mutation.mutateAsync(values);
      mutation.reset();
      resetField('password');
      setFormError('');
      if (result.requiresEmailVerification) {
        navigate('/verify-email', {
          replace: true,
          state: { maskedEmail: result.maskedEmail },
        });
        return;
      }
      queryClient.setQueryData(authQueryKey, result.user);
      if (getInvitationContinuationToken()) {
        navigate('/invitations/accept', { replace: true });
        return;
      }
      const destination = state?.from?.pathname;
      navigate(destination && !destination.startsWith('/login') ? destination : '/dashboard', {
        replace: true,
      });
    } catch (error) {
      const authError = getAuthError(error, 'We could not sign you in. Please try again.');
      mutation.reset();
      resetField('password');
      if (authError.requiresEmailVerification) {
        navigate('/verify-email', {
          replace: true,
          state: { maskedEmail: authError.maskedEmail },
        });
        return;
      }
      setFormError(authError.message);
    }
  }

  return (
    <div>
      <div className="mb-8">
        <span className="mb-4 grid size-11 place-items-center rounded-2xl bg-primary/10 text-primary lg:hidden">
          <LockKeyhole className="size-5" aria-hidden="true" />
        </span>
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.15em] text-primary">
          Welcome back
        </p>
        <h1 className="font-display text-[29px] font-semibold tracking-tight text-foreground sm:text-[32px]">
          Sign in to your workspace
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Pick up where your team left off.
        </p>
      </div>

      {formError && <AuthAlert>{formError}</AuthAlert>}

      <form
        className="mt-6 space-y-5"
        onSubmit={handleSubmit((values) => submitLogin(values))}
        noValidate
      >
        <AuthInput
          id="login-email"
          type="email"
          label="Email address"
          placeholder="you@company.com"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect="off"
          inputMode="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <PasswordInput
          id="login-password"
          label="Password"
          placeholder="Enter your password"
          autoComplete="current-password"
          error={errors.password?.message}
          {...register('password')}
        />

        <button
          type="submit"
          disabled={mutation.isPending}
          className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white shadow-sm shadow-primary/20 transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 disabled:cursor-wait disabled:opacity-70"
        >
          {mutation.isPending ? (
            <>
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Signing in…
            </>
          ) : (
            <>
              Sign in <ArrowRight className="size-4" aria-hidden="true" />
            </>
          )}
        </button>
      </form>

      <p className="mt-7 text-center text-sm text-muted-foreground">
        New to WorkSync AI?{' '}
        <Link
          className="font-semibold text-primary hover:underline"
          to="/register"
          state={state?.invitationEmail ? { invitationEmail: state.invitationEmail } : null}
        >
          Create an account
        </Link>
      </p>
      <p className="mt-8 text-center text-xs leading-5 text-muted-foreground">
        Your first sign-in includes a one-time email check to keep your account secure.
      </p>
    </div>
  );
}
