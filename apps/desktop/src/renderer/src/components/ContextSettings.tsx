import { useEffect, useId, useState } from 'react';
import {
  ANSWER_CONTEXT_LIMITS,
  DEFAULT_ANSWER_INSTRUCTIONS,
  type AnswerContext,
  type AnswersApi,
} from '@hostbridge/shared';
import { CheckIcon, RefreshIcon } from './Icons';
import { ContextSettingsSkeleton } from './skeletons/SettingsSkeletons';
import { ConfirmDialog } from './ui/ConfirmDialog';

export type ContextSettingsApi = Pick<AnswersApi, 'getContext' | 'setContext'>;

const FIELDS: Array<{ id: keyof AnswerContext; label: string; rows: number }> = [
  {
    id: 'introduction',
    label: 'Introduction (said word for word when asked to introduce yourself)',
    rows: 4,
  },
  { id: 'resume', label: 'Resume / experience', rows: 6 },
  { id: 'project', label: 'Projects', rows: 6 },
  { id: 'instructions', label: 'How the AI should answer (instructions)', rows: 8 },
];

/** An empty stored instruction means "use the built-in one": show what is really in effect. */
function toShown(saved: AnswerContext): AnswerContext {
  return { ...saved, instructions: saved.instructions || DEFAULT_ANSWER_INSTRUCTIONS };
}

function ContextField({
  label,
  cap,
  rows,
  value,
  trimmed,
  note,
  onChange,
}: {
  label: string;
  cap: number;
  rows: number;
  value: string;
  trimmed: boolean;
  note?: string;
  onChange(next: string): void;
}) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="label">
        {label}
      </label>
      <textarea
        id={id}
        rows={rows}
        className="field-glass w-full resize-y"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted">
        <span>
          {trimmed && (
            <span role="alert" className="text-warn">
              Too long, cut to {cap} characters.
            </span>
          )}
          {!trimmed && note}
        </span>
        <span className="tabular-nums">
          {value.length} / {cap}
        </span>
      </div>
    </div>
  );
}

/** Settings > Context: what the AI knows about you. Saved text is shown and editable (RA-02). */
export function ContextSettings({ api }: { api: ContextSettingsApi }) {
  const [baseline, setBaseline] = useState<AnswerContext | null>(null);
  const [draft, setDraft] = useState<AnswerContext | null>(null);
  const [trimmed, setTrimmed] = useState<Partial<Record<keyof AnswerContext, boolean>>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    let current = true;
    api
      .getContext()
      .then((saved) => {
        if (!current) return;
        const shown = toShown(saved);
        setBaseline(shown);
        setDraft(shown);
      })
      .catch(() => current && setError('Could not read your details. Try again.'));
    return () => {
      current = false;
    };
  }, [api]);

  if (!baseline || !draft) {
    return error ? (
      <p role="alert" className="alert-glass alert-glass-warn p-3 text-sm">
        {error}
      </p>
    ) : (
      <ContextSettingsSkeleton label="Loading your details" />
    );
  }

  const dirty = FIELDS.some((f) => draft[f.id] !== baseline[f.id]);
  const usingDefault = draft.instructions === DEFAULT_ANSWER_INSTRUCTIONS;

  const edit = (id: keyof AnswerContext, next: string) => {
    const cap = ANSWER_CONTEXT_LIMITS[id];
    // No maxLength attribute (the browser would cut a paste silently): clamp here and say so.
    const over = next.length > cap;
    setTrimmed((t) => ({ ...t, [id]: over }));
    setDraft((d) => (d ? { ...d, [id]: over ? next.slice(0, cap) : next } : d));
  };

  async function save() {
    if (!draft || !baseline || !dirty) return;
    setError(null);
    setSaving(true);
    const changed: Partial<AnswerContext> = {};
    for (const f of FIELDS) {
      if (draft[f.id] === baseline[f.id]) continue;
      // The default text is stored as empty, so it keeps following the built-in instructions.
      changed[f.id] =
        f.id === 'instructions' && draft.instructions === DEFAULT_ANSWER_INSTRUCTIONS
          ? ''
          : draft[f.id];
    }
    try {
      await api.setContext(changed);
      setBaseline(draft);
      setTrimmed({});
    } catch {
      setError('Could not save your details. Try again.');
    } finally {
      setSaving(false);
    }
  }

  const resetInstructions = () => {
    setResetting(false);
    edit('instructions', DEFAULT_ANSWER_INSTRUCTIONS);
  };

  return (
    <form
      aria-label="Context"
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <p className="text-xs text-muted">
        The AI uses this to answer as you. It is stored encrypted on this PC and sent only to the AI
        you choose.
      </p>
      {error && (
        <p role="alert" className="alert-glass p-3 text-sm">
          {error}
        </p>
      )}
      {FIELDS.map((f) => (
        <ContextField
          key={f.id}
          label={f.label}
          cap={ANSWER_CONTEXT_LIMITS[f.id]}
          rows={f.rows}
          value={draft[f.id]}
          trimmed={trimmed[f.id] === true}
          note={
            f.id === 'instructions'
              ? usingDefault
                ? 'Using the built-in instructions.'
                : 'Using your own instructions.'
              : undefined
          }
          onChange={(next) => edit(f.id, next)}
        />
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-primary btn-sm" disabled={!dirty || saving}>
          <CheckIcon />
          Save
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={usingDefault}
          onClick={() =>
            draft.instructions.trim() === '' ? resetInstructions() : setResetting(true)
          }
        >
          <RefreshIcon />
          Reset instructions to default
        </button>
        <span role="status" className="text-sm text-muted">
          {dirty ? 'Unsaved changes' : 'Saved'}
        </span>
      </div>
      {resetting && (
        <ConfirmDialog
          title="Reset the instructions?"
          confirmLabel="Reset"
          cancelLabel="Keep mine"
          onCancel={() => setResetting(false)}
          onConfirm={resetInstructions}
        >
          Your own instructions are replaced by the built-in ones. Press Save to keep the change.
        </ConfirmDialog>
      )}
    </form>
  );
}
