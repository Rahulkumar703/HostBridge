import { useEffect, useState, type FormEvent } from 'react';
import {
  displayNameSchema,
  formatRoomCode,
  plainRoomCode,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  roomCodeSchema,
} from '@hostbridge/shared';
import { HashIcon, LogInIcon, PersonIcon } from './Icons';
import { IconField } from './ui/IconField';

/** Turns what a person types or pastes into the canonical code: upper case, no spaces or dashes. */
export function normalizeCode(input: string): string {
  return plainRoomCode(input);
}

/**
 * Cleans typed or pasted text to a display-grouped code: a hostbridge://join/ link is reduced to its
 * code, letters are upper-cased, anything outside the code alphabet is dropped, and the result is
 * cut to the code length.
 */
export function cleanCodeInput(input: string): string {
  const text = input.trim().replace(/^hostbridge:\/\/join\//i, '');
  const allowed = new Set(ROOM_CODE_ALPHABET);
  const chars = [...text.toUpperCase()].filter((c) => allowed.has(c));
  return formatRoomCode(chars.slice(0, ROOM_CODE_LENGTH).join(''));
}

const CODE_INPUT_MAX = ROOM_CODE_LENGTH + 2; // two display dashes

interface JoinFormProps {
  busy: boolean;
  disabled?: boolean;
  /** Guests give a name; signed-in people join as their account and are not asked. */
  askName?: boolean;
  /** A code from a hostbridge:// link. A new object fills the field again; it never joins. */
  prefill?: { code: string } | null;
  onJoin(code: string, displayName: string): void;
}

export function JoinForm({
  busy,
  disabled = false,
  askName = true,
  prefill = null,
  onJoin,
}: JoinFormProps) {
  const [name, setName] = useState('');
  const [rawCode, setRawCode] = useState('');
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (prefill) setRawCode(formatRoomCode(prefill.code));
  }, [prefill]);

  const code = normalizeCode(rawCode);
  const codeValid = roomCodeSchema.safeParse(code).success;
  const nameResult = displayNameSchema.safeParse(name);
  const canSubmit = codeValid && (!askName || nameResult.success) && !busy && !disabled;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    onJoin(code, nameResult.success ? nameResult.data : '');
  }

  return (
    <form
      onSubmit={submit}
      className="glass grid w-full max-w-md gap-[clamp(0.5rem,2vh,1.25rem)] rounded-card p-[clamp(1rem,2.5vh,1.5rem)]"
      noValidate
    >
      {askName && (
        <div className="grid gap-2 short:gap-1">
          <label htmlFor="display-name" className="label">
            Your name
          </label>
          <IconField icon={<PersonIcon />} empty={name === ''}>
            <input
              id="display-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={40}
              autoComplete="off"
              className="field-glass"
            />
          </IconField>
        </div>
      )}

      <div className="grid gap-2 short:gap-1">
        <label htmlFor="room-code" className="label">
          Room code
        </label>
        <IconField icon={<HashIcon />} empty={rawCode === ''}>
          <input
            id="room-code"
            value={rawCode}
            onChange={(event) => setRawCode(cleanCodeInput(event.target.value))}
            onPaste={(event) => {
              event.preventDefault();
              setRawCode(cleanCodeInput(event.clipboardData.getData('text')));
            }}
            maxLength={CODE_INPUT_MAX}
            onBlur={() => setTouched(true)}
            autoComplete="off"
            spellCheck={false}
            aria-describedby="room-code-hint"
            aria-invalid={touched && rawCode !== '' && !codeValid}
            className="field-glass min-w-0 flex-1 font-mono tracking-widest"
          />
        </IconField>
        <p id="room-code-hint" className="text-sm text-muted short:hidden">
          {touched && rawCode !== '' && !codeValid
            ? 'A room code has 10 letters and numbers (no 0, 1, I, L or O).'
            : 'Enter the code the room owner gave you.'}
        </p>
      </div>

      <button type="submit" disabled={!canSubmit} className="btn btn-primary w-full [&_svg]:size-5">
        <LogInIcon />
        {busy ? 'Joining…' : 'Join'}
      </button>
    </form>
  );
}
