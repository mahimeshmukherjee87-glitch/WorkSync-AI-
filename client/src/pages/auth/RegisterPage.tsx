import { useLayoutEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { ArrowRight, Check, LoaderCircle } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AuthAlert, AuthInput, PasswordInput } from '@/components/auth/AuthInput';
import { getAuthError, registerAccount } from '@/services/authApi';
import { registerSchema, type RegisterValues } from './registerSchema';
import { isWithinBcryptInputLimit } from '@/utils/passwordPolicy';
import {
  captureInvitationContinuation,
  clearInvitationTokenFromBrowserHistory,
  hasInvitationTokenInRouteState,
} from '@/services/invitationContinuation';

export function RegisterPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = location.state as {
    invitationToken?: string;
    invitationEmail?: string;
  } | null;
  useState(() => captureInvitationContinuation(locationState));
  const [formError, setFormError] = useState('');
  const mutation = useMutation({ mutationFn: registerAccount, gcTime: 0 });
  const {
    register,
    handleSubmit,
    control,
    resetField,
    formState: { errors },
  } = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    mode: 'onTouched',
    defaultValues: {
      name: '',
      email: locationState?.invitationEmail ?? '',
      password: '',
      confirmPassword: '',
    },
  });
  useLayoutEffect(() => {
    if (location.hash || hasInvitationTokenInRouteState(locationState)) {
      clearInvitationTokenFromBrowserHistory();
    }
  }, [location.hash, locationState]);
  async function submitRegistration(values: RegisterValues) {
    try {
      const result = await mutation.mutateAsync({
        name: values.name,
        email: values.email,
        password: values.password,
      });
      mutation.reset();
      resetField('password');
      resetField('confirmPassword');
      navigate('/verify-email', {
        replace: true,
        state: { maskedEmail: result.maskedEmail },
      });
    } catch (error) {
      const authError = getAuthError(error, 'We could not create your account. Please try again.');
      mutation.reset();
      resetField('password');
      resetField('confirmPassword');
      if (authError.accountCreated && authError.requiresEmailVerification) {
        navigate('/verify-email', {
          replace: true,
          state: { maskedEmail: authError.maskedEmail },
        });
        return;
      }
      setFormError(authError.message);
    }
  }
  const password = useWatch({ control, name: 'password' }) ?? '';
  const passwordChecks = [
    { label: '12 characters', complete: password.length >= 12 },
    {
      label: '72 UTF-8 bytes maximum',
      complete: password.length > 0 && isWithinBcryptInputLimit(password),
    },
    {
      label: 'Uppercase and lowercase letters',
      complete: /[A-Z]/.test(password) && /[a-z]/.test(password),
    },
    { label: 'At least one number', complete: /[0-9]/.test(password) },
  ];

  return (
    <div>
      <div className="mb-7">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[0.15em] text-primary">
          Get started
        </p>
        <h1 className="font-display text-[29px] font-semibold tracking-tight text-foreground sm:text-[32px]">
          Create your account
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Start bringing your team’s work into sync.
        </p>
      </div>

      {formError && <AuthAlert>{formError}</AuthAlert>}

      <form className="mt-6 space-y-4" onSubmit={handleSubmit(submitRegistration)} noValidate>
        <AuthInput
          id="register-name"
          type="text"
          label="Full name"
          placeholder="Your name"
          autoComplete="name"
          error={errors.name?.message}
          {...register('name')}
        />
        <AuthInput
          id="register-email"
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
        <div>
          <PasswordInput
            id="register-password"
            label="Password"
            placeholder="Create a strong password"
            autoComplete="new-password"
            error={errors.password?.message}
            {...register('password')}
          />
          <ul
            className="mt-2 grid gap-1.5 text-[11px] text-muted-foreground sm:grid-cols-2"
            aria-label="Password requirements"
          >
            {passwordChecks.map((check) => (
              <li key={check.label} className="flex items-center gap-1.5">
                <Check
                  className={`size-3.5 ${check.complete ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground/50'}`}
                  aria-hidden="true"
                />
                {check.label}
              </li>
            ))}
          </ul>
        </div>
        <PasswordInput
          id="register-confirm-password"
          label="Confirm password"
          placeholder="Enter your password again"
          autoComplete="new-password"
          error={errors.confirmPassword?.message}
          {...register('confirmPassword')}
        />
        <button
          type="submit"
          disabled={mutation.isPending}
          className="mt-2 inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white shadow-sm shadow-primary/20 transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 disabled:cursor-wait disabled:opacity-70"
        >
          {mutation.isPending ? (
            <>
              <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Creating account…
            </>
          ) : (
            <>
              Create account <ArrowRight className="size-4" aria-hidden="true" />
            </>
          )}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link
          className="font-semibold text-primary hover:underline"
          to="/login"
          state={
            locationState?.invitationEmail
              ? { invitationEmail: locationState.invitationEmail }
              : null
          }
        >
          Sign in
        </Link>
      </p>
      <p className="mt-6 text-center text-xs leading-5 text-muted-foreground">
        We’ll email a one-time verification code so you can finish creating your account.
      </p>
    </div>
  );
}
