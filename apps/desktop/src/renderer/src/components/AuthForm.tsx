import { useState, type FormEvent } from 'react';
import {
  displayNameSchema,
  emailSchema,
  PASSWORD_MIN_LENGTH,
  passwordSchema,
} from '@hostbridge/shared';
import { describeAuthError } from '../auth/authMessages';
import type { AuthErrorKind } from '../auth/authSession';
import { EyeIcon, LockIcon, LogInIcon, MailIcon, PersonIcon, UserPlusIcon } from './Icons';
import { IconField } from './ui/IconField';

interface AuthFormProps {
  busy: boolean;
  error: AuthErrorKind | null;
  onLogin(email: string, password: string): void;
  onRegister(email: string, password: string, displayName: string): void;
}

/** Sign in or create an account. Only an account can create rooms. */
export function AuthForm({ busy, error, onLogin, onRegister }: AuthFormProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [reveal, setReveal] = useState(false);

  const emailResult = emailSchema.safeParse(email);
  const nameResult = displayNameSchema.safeParse(name);
  const register = mode === 'register';
  const passwordOk = register ? passwordSchema.safeParse(password).success : password.length > 0;
  const canSubmit = emailResult.success && passwordOk && (!register || nameResult.success) && !busy;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit || !emailResult.success) return;
    if (register && nameResult.success) onRegister(emailResult.data, password, nameResult.data);
    else onLogin(emailResult.data, password);
  }

  const perks = [
    'Create rooms and share one code',
    'Remove people or end a room',
    'Join as yourself, not a guest',
  ];

  return (
    <form
      onSubmit={submit}
      className={`glass rounded-card short:p-3 grid animate-rise gap-[clamp(0.5rem,2vh,1.25rem)] p-[clamp(1rem,3vh,2rem)] ${register ? 'max-w-xl' : 'max-w-md'} w-full`}
      noValidate
    >
      <div className="grid gap-2 short:gap-1">
        <p className="eyebrow short:hidden">{register ? 'New here' : 'Welcome back'}</p>
        <h3 className="text-[clamp(1.5rem,4vh,1.875rem)] font-semibold tracking-tight">
          {register ? 'Create an account' : 'Sign in'}
        </h3>
        <p className="text-sm text-muted short:hidden">
          {register
            ? 'One minute. Then your rooms are yours to start.'
            : 'Pick up where you left off.'}
        </p>
      </div>

      {register && (
        <ul className="grid gap-2 text-sm text-muted [@media(max-height:700px)]:hidden">
          {perks.map((perk) => (
            <li key={perk} className="flex items-center gap-2">
              <span aria-hidden className="dot bg-accent" />
              {perk}
            </li>
          ))}
        </ul>
      )}

      <div className={`grid gap-[inherit] ${register ? 'short:grid-cols-2' : ''}`}>
        {register && (
          <div className="grid gap-2 short:gap-1">
            <label htmlFor="account-name" className="label">
              Your name
            </label>
            <IconField icon={<PersonIcon />} empty={name === ''}>
              <input
                id="account-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                maxLength={40}
                autoComplete="name"
                className="field-glass"
              />
            </IconField>
          </div>
        )}
        <div className="grid gap-2 short:gap-1">
          <label htmlFor="account-email" className="label">
            Email
          </label>
          <IconField icon={<MailIcon />} empty={email === ''}>
            <input
              id="account-email"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              spellCheck={false}
              className="field-glass"
            />
          </IconField>
        </div>
      </div>
      <div className="grid gap-2 short:gap-1">
        <label htmlFor="account-password" className="label">
          Password
        </label>
        <IconField icon={<LockIcon />} empty={password === ''}>
          <input
            id="account-password"
            type={reveal ? 'text' : 'password'}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete={register ? 'new-password' : 'current-password'}
            aria-describedby={register ? 'password-hint' : undefined}
            className="field-glass pr-14"
          />
          <button
            type="button"
            onClick={() => setReveal(!reveal)}
            aria-pressed={reveal}
            aria-label="Show password"
            title={reveal ? 'Hide password' : 'Show password'}
            className="absolute top-1/2 right-3 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full text-accent"
          >
            <EyeIcon off={reveal} />
          </button>
        </IconField>
        {register && (
          <p id="password-hint" className="text-sm text-muted short:hidden">
            At least {PASSWORD_MIN_LENGTH} characters. A few random words work well.
          </p>
        )}
      </div>

      {error && (
        <p role="alert" className="alert-glass p-3 text-sm">
          {describeAuthError(error)}
        </p>
      )}

      <button type="submit" disabled={!canSubmit} className="btn btn-primary w-full [&_svg]:size-5">
        {register ? <UserPlusIcon /> : <LogInIcon />}
        {busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}
      </button>
      <button
        type="button"
        onClick={() => setMode(register ? 'login' : 'register')}
        className="btn-secondary-glass w-full [&_svg]:size-5"
      >
        {register ? <LogInIcon /> : <UserPlusIcon />}
        {register ? 'I already have an account' : 'Create an account'}
      </button>
    </form>
  );
}
