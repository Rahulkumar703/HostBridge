import { useCallback, useEffect, useState } from 'react';
import {
  ANSWER_MAX_KEYS_PER_PROVIDER,
  answerKeySecretSchema,
  type AnswerKeyView,
  type AnswerProviderId,
  type AnswersApi,
} from '@hostbridge/shared';
import {
  AlertIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  CheckCircleIcon,
  CheckIcon,
  CloseIcon,
  KeyIcon,
  PencilIcon,
  PlusIcon,
  RefreshIcon,
  TrashIcon,
} from './Icons';
import { IconButton } from './IconButton';
import { GetKeyHelp, KEY_HELP } from './GetKeyHelp';
import { Skeleton } from './ui/Skeleton';
import { Toggle } from './ui/Toggle';

export type AnswerKeysApi = Pick<
  AnswersApi,
  'getKeys' | 'addKey' | 'removeKey' | 'enableKey' | 'renameKey' | 'moveKey' | 'recheckKeys'
>;

const PROVIDERS: Record<
  AnswerProviderId,
  { name: string; model: string; tip: string; hint: string }
> = {
  gemini: {
    name: 'Gemini',
    model: 'Gemini 3.5 Flash-Lite',
    tip: 'Keys from the same Google project share one limit. Google gives no usage numbers for a key, so the counts here are only what this app sent; exact usage is in Google AI Studio.',
    hint: 'Get a key: create a free key in Google AI Studio, then paste it here.',
  },
  groq: {
    name: 'Groq',
    model: 'openai/gpt-oss-20b',
    tip: 'Keys from the same Groq organization share one limit. The requests left are exact, read from Groq after each answer.',
    hint: 'Get a key: create a free key in the Groq console, then paste it here.',
  },
};

function clock(at: number | undefined): string {
  return at ? new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
}

function stateText(entry: AnswerKeyView): string {
  const until = clock(entry.resetsAt);
  switch (entry.state) {
    case 'ready':
      return 'Ready';
    case 'cooldown':
      return until ? `Cooling down until ${until}` : 'Cooling down';
    case 'exhausted':
      return until ? `Used up until ${until}` : 'Used up';
    case 'invalid':
      return 'Refused (invalid key)';
  }
}

type Run = (action: () => Promise<void>, message: string) => Promise<void>;

function KeyRow({
  entry,
  index,
  count,
  provider,
  run,
  api,
}: {
  entry: AnswerKeyView;
  index: number;
  count: number;
  provider: AnswerProviderId;
  run: Run;
  api: AnswerKeysApi;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const ref = { provider, id: entry.id };
  const ready = entry.state === 'ready';
  return (
    <li
      data-key={entry.id}
      aria-label={`Key ${entry.label}`}
      className="grid gap-2 row-glass rounded-card p-3 short:gap-1 short:p-2"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span
          aria-hidden
          className="grid size-9 shrink-0 place-items-center short:size-7 rounded-full bg-white/10 text-accent [&_svg]:size-5"
        >
          <KeyIcon />
        </span>
        <div className="min-w-40 flex-1">
          {editing === null ? (
            <p className="text-sm font-semibold break-words">{entry.label}</p>
          ) : (
            <form
              className="flex min-w-0 items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const label = editing.trim();
                setEditing(null);
                if (label && label !== entry.label) {
                  void run(() => api.renameKey({ ...ref, label }), 'Could not rename the key.');
                }
              }}
            >
              <input
                aria-label={`Name for ${entry.label}`}
                className="field-glass min-w-0 flex-1 py-1.5"
                maxLength={40}
                value={editing}
                onChange={(e) => setEditing(e.target.value)}
                autoFocus
              />
              <IconButton type="submit" label="Save name" tone="primary">
                <CheckIcon />
              </IconButton>
              <IconButton label="Cancel rename" onClick={() => setEditing(null)}>
                <CloseIcon />
              </IconButton>
            </form>
          )}
          <p className="font-mono text-xs tracking-wider text-muted">
            <span className="sr-only">Ends with </span>•••• {entry.last4}
          </p>
          {entry.usage && (
            <p className="text-xs text-muted" aria-label="Requests sent with this key">
              {entry.usage.today} today · {entry.usage.month} this month
            </p>
          )}
          {entry.quota && (
            <p className="text-xs text-muted" aria-label="Daily requests left on this key">
              {entry.quota.remaining} of {entry.quota.limit} requests left today
            </p>
          )}
        </div>
        <span
          className={`pill-glass shrink-0 whitespace-nowrap [&_svg]:size-4 ${ready ? 'text-accent' : 'border-warn text-warn'}`}
        >
          {ready ? <CheckCircleIcon /> : <AlertIcon />}
          {stateText(entry)}
        </span>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Toggle
          label={`Use ${entry.label}`}
          checked={entry.enabled}
          onChange={(enabled) =>
            void run(() => api.enableKey({ ...ref, enabled }), 'Could not change the key.')
          }
        />
        {editing === null && !confirming && (
          <div className="flex shrink-0 gap-1.5">
            <IconButton
              label={`Move ${entry.label} up`}
              disabled={index === 0}
              onClick={() =>
                void run(() => api.moveKey({ ...ref, direction: 'up' }), 'Could not move the key.')
              }
            >
              <ArrowUpIcon />
            </IconButton>
            <IconButton
              label={`Move ${entry.label} down`}
              disabled={index === count - 1}
              onClick={() =>
                void run(
                  () => api.moveKey({ ...ref, direction: 'down' }),
                  'Could not move the key.',
                )
              }
            >
              <ArrowDownIcon />
            </IconButton>
            <IconButton label={`Rename ${entry.label}`} onClick={() => setEditing(entry.label)}>
              <PencilIcon />
            </IconButton>
            <IconButton
              label={`Remove ${entry.label}`}
              tone="danger"
              onClick={() => setConfirming(true)}
            >
              <TrashIcon />
            </IconButton>
          </div>
        )}
        {confirming && (
          <div
            role="alertdialog"
            aria-label={`Remove ${entry.label}?`}
            className="flex shrink-0 items-center gap-1.5"
          >
            <span className="text-xs text-muted">Remove?</span>
            <IconButton
              label="Yes, remove"
              tone="danger"
              onClick={() => {
                setConfirming(false);
                void run(() => api.removeKey(ref), 'Could not remove the key.');
              }}
            >
              <CheckIcon />
            </IconButton>
            <IconButton label="Keep it" onClick={() => setConfirming(false)}>
              <CloseIcon />
            </IconButton>
          </div>
        )}
      </div>
    </li>
  );
}

/** One provider's ordered key list. The raw key goes out once and is never shown again. */
export function AnswerKeySettings({
  api,
  provider,
}: {
  api: AnswerKeysApi;
  provider: AnswerProviderId;
}) {
  const info = PROVIDERS[provider];
  const [keys, setKeys] = useState<AnswerKeyView[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [secret, setSecret] = useState('');

  useEffect(() => {
    let current = true;
    setKeys(null);
    api
      .getKeys(provider)
      .then((list) => current && setKeys(list))
      .catch(() => current && setFailed('Could not read the keys. Try again.'));
    return () => {
      current = false;
    };
  }, [api, provider]);

  const [checking, setChecking] = useState(false);
  const [checkNote, setCheckNote] = useState<string | null>(null);

  const run = useCallback<Run>(
    async (action, message) => {
      setFailed(null);
      setCheckNote(null); // the list is changing, so an old result no longer applies
      try {
        await action();
        setKeys(await api.getKeys(provider));
      } catch {
        setFailed(message);
      }
    },
    [api, provider],
  );

  useEffect(() => {
    setCheckNote(null);
    setChecking(false);
  }, [provider]);

  async function recheck() {
    setChecking(true);
    setFailed(null);
    setCheckNote(null);
    try {
      await api.recheckKeys(provider);
      const list = await api.getKeys(provider);
      setKeys(list);
      const ready = list.filter((k) => k.state === 'ready').length;
      setCheckNote(`Key states reset at ${clock(Date.now())}, ${ready} ready`);
    } catch {
      setFailed('Could not reset the key states.');
    } finally {
      setChecking(false);
    }
  }

  const canAdd =
    keys !== null &&
    keys.length < ANSWER_MAX_KEYS_PER_PROVIDER &&
    label.trim() !== '' &&
    answerKeySecretSchema.safeParse(secret).success;

  return (
    <section aria-label={`${info.name} keys`} className="grid gap-4 short:gap-2">
      <dl className="grid gap-1 text-sm short:flex short:flex-wrap short:gap-x-4">
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-muted">Provider:</dt>
          <dd className="font-semibold">{info.name}</dd>
        </div>
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-muted">Model in use:</dt>
          <dd className="font-semibold">{info.model}</dd>
        </div>
      </dl>
      <p className="text-xs text-muted">{info.hint}</p>
      <GetKeyHelp help={KEY_HELP[provider]} />
      {failed && (
        <p role="alert" className="alert-glass p-3 text-sm">
          {failed}
        </p>
      )}
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-base font-semibold">
          {info.name} keys
          <span className="pill-glass text-muted">{keys?.length ?? 0}</span>
        </h3>
        <div className="flex items-center gap-2">
          <span role="status" aria-live="polite" className="text-xs text-muted">
            {checking ? 'Resetting...' : (checkNote ?? '')}
          </span>
          <IconButton
            label={checking ? 'Resetting...' : 'Reset key states'}
            disabled={checking}
            onClick={() => void recheck()}
          >
            <RefreshIcon />
          </IconButton>
        </div>
      </div>
      {keys === null
        ? !failed && <Skeleton label="Loading keys" rows={2} />
        : keys.length > 0 && (
            <ul className="grid gap-2 short:gap-1.5" aria-label="Saved keys">
              {keys.map((entry, index) => (
                <KeyRow
                  key={entry.id}
                  entry={entry}
                  index={index}
                  count={keys.length}
                  provider={provider}
                  run={run}
                  api={api}
                />
              ))}
            </ul>
          )}
      <form
        className="grid gap-2 short:gap-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_auto] sm:items-center"
        onSubmit={(e) => {
          e.preventDefault();
          if (!canAdd) return;
          const name = label.trim();
          const key = secret.trim();
          setSecret(''); // the page never keeps a key after sending it
          setLabel('');
          void run(
            () => api.addKey({ provider, label: name, key }),
            'Could not save the key. Check it and try again.',
          );
        }}
      >
        <input
          aria-label="Name"
          className="field-glass py-2"
          maxLength={40}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Name, e.g. Account 2"
        />
        <input
          aria-label="API key"
          className="field-glass py-2"
          type="password"
          autoComplete="off"
          spellCheck={false}
          maxLength={256}
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          placeholder="API key"
        />
        <IconButton type="submit" label="Add key" tone="primary" disabled={!canAdd}>
          <PlusIcon />
        </IconButton>
      </form>
      <p className="text-xs text-muted">
        {info.tip} Keys are tried from the top; the key is shown only once, when you add it.
      </p>
    </section>
  );
}
