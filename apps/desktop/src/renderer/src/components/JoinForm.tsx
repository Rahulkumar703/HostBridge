import { useState, type FormEvent } from 'react';
import { displayNameSchema, generateRoomCode, roomCodeSchema } from '@hostbridge/shared';

/** Turns what a person types or pastes into the canonical code: upper case, no spaces or dashes. */
export function normalizeCode(input: string): string {
  return input.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

interface JoinFormProps {
  busy: boolean;
  disabled?: boolean;
  onJoin(code: string, displayName: string): void;
}

export function JoinForm({ busy, disabled = false, onJoin }: JoinFormProps) {
  const [name, setName] = useState('');
  const [rawCode, setRawCode] = useState('');
  const [touched, setTouched] = useState(false);

  const code = normalizeCode(rawCode);
  const codeValid = roomCodeSchema.safeParse(code).success;
  const nameResult = displayNameSchema.safeParse(name);
  const canSubmit = codeValid && nameResult.success && !busy && !disabled;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (canSubmit && nameResult.success) onJoin(code, nameResult.data);
  }

  return (
    <form onSubmit={submit} className="card mt-6 grid max-w-md gap-5 p-6" noValidate>
      <div className="grid gap-2">
        <label htmlFor="display-name" className="text-sm text-muted">
          Your name
        </label>
        <input
          id="display-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={40}
          autoComplete="off"
          className="field"
        />
      </div>

      <div className="grid gap-2">
        <label htmlFor="room-code" className="text-sm text-muted">
          Room code
        </label>
        <div className="flex gap-2">
          <input
            id="room-code"
            value={rawCode}
            onChange={(event) => setRawCode(event.target.value)}
            onBlur={() => setTouched(true)}
            autoComplete="off"
            spellCheck={false}
            aria-describedby="room-code-hint"
            aria-invalid={touched && rawCode !== '' && !codeValid}
            className="field min-w-0 flex-1 font-mono tracking-widest"
          />
          <button
            type="button"
            onClick={() => {
              setRawCode(generateRoomCode());
              setTouched(true);
            }}
            className="btn btn-secondary shrink-0"
          >
            New room
          </button>
        </div>
        <p id="room-code-hint" className="text-sm text-muted">
          {touched && rawCode !== '' && !codeValid
            ? 'A room code has 10 letters and numbers (no 0, 1, I, L or O).'
            : 'Enter the code you were given, or press New room and share the code.'}
        </p>
      </div>

      <button type="submit" disabled={!canSubmit} className="btn btn-primary w-full">
        {busy ? 'Joining…' : 'Join'}
      </button>
    </form>
  );
}
