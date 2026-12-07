import { useCallback, useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ANSWER_CONTEXT_LIMITS,
  type AnswerContext,
  type AnswerContextLengths,
  type AnswerMode,
  type AnswerProviderId,
  type AnswerSettings,
  type AnswersApi,
  type HistoryApi,
} from '@hostbridge/shared';
import { AutoCopyAnswersToggle } from './SubtitlePrefToggles';
import { ArrowDownIcon, ArrowUpIcon } from './Icons';
import { ANSWER_SETTINGS_CHANGED } from '../hooks/useAnswers';
import { IconButton } from './IconButton';
import { Dialog } from './ui/Dialog';
import { SegmentedTabs } from './ui/SegmentedTabs';
import { Skeleton } from './ui/Skeleton';
import { Toggle } from './ui/Toggle';

export type AnswerPanelApi = Pick<
  AnswersApi,
  'getSettings' | 'setSettings' | 'getContextLengths' | 'setContext'
>;

const PROVIDER_NAMES: Record<AnswerProviderId, string> = { gemini: 'Gemini', groq: 'Groq' };
const MODES = [
  { id: 'questions', label: 'Questions only' },
  { id: 'every', label: 'Every line' },
] as const;
const FIELDS: Array<{ id: keyof AnswerContext; label: string }> = [
  { id: 'introduction', label: 'Introduction' },
  { id: 'resume', label: 'Resume' },
  { id: 'project', label: 'Project' },
  { id: 'instructions', label: 'Custom instructions' },
];

type Draft = Record<keyof AnswerContext, string | null>;
const UNTOUCHED: Draft = { introduction: null, resume: null, project: null, instructions: null };

function ContextField({
  label,
  cap,
  saved,
  value,
  trimmed,
  onChange,
}: {
  label: string;
  cap: number;
  saved: number;
  value: string | null;
  trimmed: boolean;
  onChange(next: string): void;
}) {
  const id = useId();
  const length = value?.length ?? 0;
  const cleared = value === '';
  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <label htmlFor={id} className="label">
          {label}
        </label>
        <span className="text-xs text-muted tabular-nums" aria-live="off">
          {length} / {cap}
        </span>
      </div>
      <textarea
        id={id}
        rows={3}
        className="field-glass resize-y"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        placeholder={saved > 0 ? 'Type here to replace what is saved' : ''}
      />
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        {trimmed && (
          <span role="alert" className="text-warn">
            Too long, cut to {cap} characters.
          </span>
        )}
        {cleared ? (
          <span>Will be cleared when you save.</span>
        ) : saved > 0 && value === null ? (
          <>
            <span>Saved ({saved} characters)</span>
            <button
              type="button"
              className="underline hover:text-fg"
              aria-label={`Clear saved ${label}`}
              onClick={() => onChange('')}
            >
              Clear
            </button>
          </>
        ) : saved === 0 && value === null ? (
          <span>Nothing saved yet.</span>
        ) : null}
      </div>
    </div>
  );
}

/** Settings > APIs & keys > Answers (RA-01, RA-02). Context is write-only: only lengths come back. */
export function AnswerSettingsPanel({
  api,
  history,
}: {
  api: AnswerPanelApi;
  /** For the auto copy switch; left out when not given (tests). */
  history?: HistoryApi;
}) {
  const [settings, setSettings] = useState<AnswerSettings | null>(null);
  const [lengths, setLengths] = useState<AnswerContextLengths | null>(null);
  const [draft, setDraft] = useState<Draft>(UNTOUCHED);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState(false);
  const [trimmed, setTrimmed] = useState<Partial<Record<keyof AnswerContext, boolean>>>({});

  useEffect(() => {
    let current = true;
    Promise.all([api.getSettings(), api.getContextLengths()])
      .then(([s, l]) => {
        if (!current) return;
        setSettings(s);
        setLengths(l);
      })
      .catch(() => current && setError('Could not read the answer settings. Try again.'));
    return () => {
      current = false;
    };
  }, [api]);

  const apply = useCallback(
    async (next: AnswerSettings, confirmed: boolean) => {
      setError(null);
      try {
        await api.setSettings(next, confirmed);
        setSettings(next);
        // A call in progress re-reads the settings (no polling).
        window.dispatchEvent(new Event(ANSWER_SETTINGS_CHANGED));
      } catch {
        setError('Could not save the setting. Try again.');
      }
    },
    [api],
  );

  if (!settings || !lengths) {
    return error ? (
      <p role="alert" className="alert-glass alert-glass-warn p-3 text-sm">
        {error}
      </p>
    ) : (
      <Skeleton label="Loading answer settings" />
    );
  }

  const order = settings.providerOrder;
  const move = (index: number, by: -1 | 1) => {
    const next = [...order];
    const [item] = next.splice(index, 1);
    if (!item) return;
    next.splice(index + by, 0, item);
    void apply({ ...settings, providerOrder: next }, settings.enabled);
  };
  const dirty = FIELDS.some((f) => draft[f.id] !== null);

  async function saveContext() {
    setError(null);
    setSavedNote(false);
    // Only edited fields are sent; main keeps the rest (the page never has the saved text).
    const changed: Partial<AnswerContext> = {};
    for (const f of FIELDS) {
      const value = draft[f.id];
      if (value !== null) changed[f.id] = value;
    }
    try {
      await api.setContext(changed);
      setLengths(await api.getContextLengths());
      setDraft(UNTOUCHED);
      setTrimmed({});
      setSavedNote(true);
    } catch {
      setError('Could not save your details. Try again.');
    }
  }

  return (
    <section aria-label="Answers" className="grid gap-4">
      {error && (
        <p role="alert" className="alert-glass p-3 text-sm">
          {error}
        </p>
      )}
      <div className="glass rounded-field px-4">
        <Toggle
          label="Suggest answers"
          description="Sends question text, not audio, to the provider you choose."
          checked={settings.enabled}
          onChange={(on) =>
            on ? setAsking(true) : void apply({ ...settings, enabled: false }, false)
          }
        />
      </div>

      <div className="glass rounded-field px-4">
        <Toggle
          label="Answer automatically"
          description="Off: use 'Answer this line' on a subtitle line to ask for an answer."
          checked={settings.autoAnswer}
          onChange={(autoAnswer) => void apply({ ...settings, autoAnswer }, settings.enabled)}
        />
      </div>

      {settings.autoAnswer && (
        <div className="grid gap-2">
          <span className="label">Answer when</span>
          <SegmentedTabs
            label="Answer mode"
            tabs={MODES}
            value={settings.mode}
            onChange={(mode: AnswerMode) => void apply({ ...settings, mode }, settings.enabled)}
          />
        </div>
      )}

      {history && <AutoCopyAnswersToggle api={history} />}

      <div className="glass rounded-field px-4">
        <Toggle
          label="Include shared-screen sound"
          description="Speech from a shared screen counts as a question source."
          checked={settings.includeShareAudio}
          onChange={(includeShareAudio) =>
            void apply({ ...settings, includeShareAudio }, settings.enabled)
          }
        />
      </div>

      <div className="grid gap-2">
        <h3 className="label">Provider order</h3>
        <ol className="grid gap-2" aria-label="Provider order">
          {order.map((id, index) => (
            <li
              key={id}
              className="flex items-center justify-between gap-3 row-glass rounded-field px-3 py-2"
            >
              <span className="text-sm font-semibold">
                {index + 1}. {PROVIDER_NAMES[id]}
              </span>
              <span className="flex gap-1.5">
                <IconButton
                  label={`Move ${PROVIDER_NAMES[id]} up`}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <ArrowUpIcon />
                </IconButton>
                <IconButton
                  label={`Move ${PROVIDER_NAMES[id]} down`}
                  disabled={index === order.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <ArrowDownIcon />
                </IconButton>
              </span>
            </li>
          ))}
        </ol>
      </div>

      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty) void saveContext();
        }}
      >
        <h3 className="text-base font-semibold">About you</h3>
        <p className="text-xs text-muted">
          Saved text is never shown again. Type to replace it, or clear it.
        </p>
        {FIELDS.map((f) => (
          <ContextField
            key={f.id}
            label={f.label}
            cap={ANSWER_CONTEXT_LIMITS[f.id]}
            saved={lengths[f.id]}
            value={draft[f.id]}
            trimmed={trimmed[f.id] === true}
            onChange={(next) => {
              const cap = ANSWER_CONTEXT_LIMITS[f.id];
              // No maxLength attribute (the browser would cut a paste silently): clamp here and say so.
              const over = next.length > cap;
              setSavedNote(false);
              setTrimmed((t) => ({ ...t, [f.id]: over }));
              setDraft((d) => ({ ...d, [f.id]: over ? next.slice(0, cap) : next }));
            }}
          />
        ))}
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary" disabled={!dirty}>
            Save
          </button>
          {savedNote && (
            <span role="status" className="text-sm text-muted">
              Saved.
            </span>
          )}
        </div>
      </form>

      {asking &&
        createPortal(
          <Dialog
            title="Turn on answers?"
            closeLabel="Cancel"
            onClose={() => setAsking(false)}
            footer={
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  setAsking(false);
                  void apply({ ...settings, enabled: true }, true);
                }}
              >
                Turn on
              </button>
            }
          >
            <div className="grid gap-3 text-sm">
              <p>
                Transcript text and your four fields (Introduction, Resume, Project, Custom
                instructions) go to the provider you choose. Audio is never sent.
              </p>
              <p>Gemini&apos;s free tier may use this data to improve Google products.</p>
              <p>Other people in the room are told that answers are on.</p>
            </div>
          </Dialog>,
          document.body,
        )}
    </section>
  );
}
