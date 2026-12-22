import { useCallback, useEffect, useId, useState } from 'react';
import {
  ANSWER_MAX_KEYS_PER_PROVIDER,
  ANSWER_PROVIDER_IDS,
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
  PencilIcon,
  PlusIcon,
  RefreshIcon,
  TrashIcon,
} from './Icons';
import { IconButton } from './IconButton';
import { AI_PROVIDERS, AI_PROVIDER_LIST } from './aiProviders';
import { GetKeyHelp, KEY_HELP } from './GetKeyHelp';
import { AiKeysSkeleton } from './skeletons/SettingsSkeletons';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { Dialog } from './ui/Dialog';
import { Toggle } from './ui/Toggle';

export const ROTATE_HINT =
  'Spreads answers across your keys so one key hits its limit later. Off uses them in the order shown.';

export type AnswerKeysApi = Pick<
  AnswersApi,
  'getKeys' | 'addKey' | 'removeKey' | 'enableKey' | 'renameKey' | 'moveKey' | 'recheckKeys'
>;

type KeyMap = Record<AnswerProviderId, AnswerKeyView[]>;
type Run = (
  provider: AnswerProviderId,
  action: () => Promise<void>,
  message: string,
) => Promise<void>;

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

function KeyTile({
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
  const info = AI_PROVIDERS[provider];
  return (
    <li
      data-key={entry.id}
      aria-label={`Key ${entry.label}`}
      className="grid min-w-0 content-start gap-2 row-glass rounded-card p-3 short:gap-1.5 short:p-2"
    >
      <div className="flex min-w-0 items-start gap-2">
        <span
          title={info.name}
          className="grid size-9 shrink-0 place-items-center rounded-full bg-white/10 text-accent short:size-7 [&_svg]:size-5"
        >
          {info.icon}
          <span className="sr-only">{info.name}</span>
        </span>
        <div className="min-w-0 flex-1">
          {editing === null ? (
            <p className="truncate text-sm font-semibold" title={entry.label}>
              {entry.label}
            </p>
          ) : (
            <form
              className="flex min-w-0 items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                const label = editing.trim();
                setEditing(null);
                if (label && label !== entry.label) {
                  void run(
                    provider,
                    () => api.renameKey({ ...ref, label }),
                    'Could not rename the key.',
                  );
                }
              }}
            >
              <input
                aria-label={`Name for ${entry.label}`}
                className="field-glass min-w-0 flex-1 py-1"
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
          <p className="truncate font-mono text-xs tracking-wider text-muted">
            <span className="sr-only">Ends with </span>•••• {entry.last4}
          </p>
        </div>
      </div>
      <span
        className={`pill-glass min-w-0 max-w-full justify-self-start [&_svg]:size-4 [&_svg]:shrink-0 ${ready ? 'text-accent' : 'border-warn text-warn'}`}
      >
        {ready ? <CheckCircleIcon /> : <AlertIcon />}
        <span className="truncate">{stateText(entry)}</span>
      </span>
      {entry.usage && (
        <p className="truncate text-xs text-muted" aria-label="Requests sent with this key">
          {entry.usage.today} today · {entry.usage.month} this month
        </p>
      )}
      {entry.quota && (
        <p className="truncate text-xs text-muted" aria-label="Daily requests left on this key">
          {entry.quota.remaining} of {entry.quota.limit} left today
        </p>
      )}
      <button
        type="button"
        role="switch"
        aria-checked={entry.enabled}
        aria-label={`Use ${entry.label}`}
        onClick={() =>
          void run(
            provider,
            () => api.enableKey({ ...ref, enabled: !entry.enabled }),
            'Could not change the key.',
          )
        }
        className={`inline-flex w-fit items-center gap-2 rounded-full border px-1 py-1 pr-3 text-sm font-semibold ${
          entry.enabled
            ? 'border-(--accent-glass-border) bg-(image:--accent-glass) text-accent-ink shadow-(--shadow-accent-glass)'
            : 'border-(--glass-border) bg-white/5 text-muted shadow-(--shadow-glass-rim)'
        }`}
      >
        <span
          aria-hidden="true"
          className={`h-5 w-5 rounded-full bg-fg ${entry.enabled ? '' : 'ring-2 ring-inset ring-line'}`}
        />
        <span>{entry.enabled ? 'On' : 'Off'}</span>
      </button>
      {editing === null && (
        <div className="flex flex-wrap gap-1.5">
          <IconButton
            label={`Move ${entry.label} up`}
            disabled={index === 0}
            onClick={() =>
              void run(
                provider,
                () => api.moveKey({ ...ref, direction: 'up' }),
                'Could not move the key.',
              )
            }
          >
            <ArrowUpIcon />
          </IconButton>
          <IconButton
            label={`Move ${entry.label} down`}
            disabled={index === count - 1}
            onClick={() =>
              void run(
                provider,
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
        <ConfirmDialog
          title={`Remove ${entry.label}?`}
          tone="danger"
          confirmLabel="Yes, remove"
          cancelLabel="Keep it"
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            void run(provider, () => api.removeKey(ref), 'Could not remove the key.');
          }}
        >
          This key is deleted from this PC.
        </ConfirmDialog>
      )}
    </li>
  );
}

/** The "Add an AI key" popup. The raw key goes out once and is never shown again. */
function AddKeyDialog({
  counts,
  onAdd,
  onClose,
}: {
  counts: Record<AnswerProviderId, number>;
  onAdd(input: { provider: AnswerProviderId; label: string; key: string }): Promise<boolean>;
  onClose(): void;
}) {
  const formId = useId();
  const [provider, setProvider] = useState<AnswerProviderId>(
    AI_PROVIDER_LIST.find((p) => counts[p] < ANSWER_MAX_KEYS_PER_PROVIDER) ?? AI_PROVIDER_LIST[0]!,
  );
  const [label, setLabel] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const full = counts[provider] >= ANSWER_MAX_KEYS_PER_PROVIDER;
  const canAdd =
    !full && !busy && label.trim() !== '' && answerKeySecretSchema.safeParse(secret).success;
  return (
    <Dialog
      size="sm"
      title="Add an AI key"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form={formId} className="btn btn-primary btn-sm" disabled={!canAdd}>
            Add key
          </button>
        </>
      }
    >
      <form
        id={formId}
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!canAdd) return;
          const name = label.trim();
          const key = secret.trim();
          setBusy(true);
          setError(null);
          setSecret(''); // the page never keeps a key after sending it
          void onAdd({ provider, label: name, key }).then((ok) => {
            setBusy(false);
            if (!ok) setError('Could not save the key. Check it and try again.');
          });
        }}
      >
        <div role="radiogroup" aria-label="Provider" className="grid grid-cols-2 gap-2">
          {AI_PROVIDER_LIST.map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={provider === id}
              onClick={() => setProvider(id)}
              className={`flex min-w-0 items-center gap-2 rounded-field px-3 py-2 text-sm font-semibold [&_svg]:size-5 [&_svg]:shrink-0 ${
                provider === id
                  ? 'gold-glass text-accent-ink'
                  : 'row-glass text-muted hover:text-fg'
              }`}
            >
              {AI_PROVIDERS[id].icon}
              <span className="truncate">{AI_PROVIDERS[id].name}</span>
            </button>
          ))}
        </div>
        <GetKeyHelp key={provider} help={KEY_HELP[provider]} />
        {full && (
          <p role="alert" className="alert-glass p-3 text-sm">
            {AI_PROVIDERS[provider].name} already has {ANSWER_MAX_KEYS_PER_PROVIDER} keys. Remove
            one first.
          </p>
        )}
        {error && (
          <p role="alert" className="alert-glass p-3 text-sm">
            {error}
          </p>
        )}
        <label className="grid gap-1.5">
          <span className="label">Name</span>
          <input
            className="field-glass py-2"
            maxLength={40}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Name, e.g. Account 2"
            autoComplete="off"
          />
        </label>
        <label className="grid gap-1.5">
          <span className="label">API key</span>
          <input
            className="field-glass py-2"
            type="password"
            autoComplete="off"
            spellCheck={false}
            maxLength={256}
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
            placeholder="Paste the key"
          />
        </label>
      </form>
    </Dialog>
  );
}

/** All saved AI keys as tiles (every provider), a + tile to add one, and one reset button. */
export function AnswerKeySettings({
  api,
  rotate,
  onRotate,
}: {
  api: AnswerKeysApi;
  /** Round-robin switches per provider; the section shows them when given. */
  rotate?: Record<AnswerProviderId, boolean>;
  onRotate?(provider: AnswerProviderId, on: boolean): void;
}) {
  const [keys, setKeys] = useState<KeyMap | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkNote, setCheckNote] = useState<string | null>(null);

  const loadAll = useCallback(async (): Promise<KeyMap> => {
    const lists = await Promise.all(ANSWER_PROVIDER_IDS.map((p) => api.getKeys(p)));
    return Object.fromEntries(ANSWER_PROVIDER_IDS.map((p, i) => [p, lists[i] ?? []])) as KeyMap;
  }, [api]);

  useEffect(() => {
    let current = true;
    loadAll()
      .then((map) => current && setKeys(map))
      .catch(() => current && setFailed('Could not read the keys. Try again.'));
    return () => {
      current = false;
    };
  }, [loadAll]);

  const run = useCallback<Run>(
    async (provider, action, message) => {
      setFailed(null);
      setCheckNote(null); // the list is changing, so an old result no longer applies
      try {
        await action();
        const list = await api.getKeys(provider);
        setKeys((old) => (old ? { ...old, [provider]: list } : old));
      } catch {
        setFailed(message);
      }
    },
    [api],
  );

  async function recheck() {
    setChecking(true);
    setFailed(null);
    setCheckNote(null);
    try {
      await Promise.all(ANSWER_PROVIDER_IDS.map((p) => api.recheckKeys(p)));
      const map = await loadAll();
      setKeys(map);
      const ready = Object.values(map)
        .flat()
        .filter((k) => k.state === 'ready').length;
      setCheckNote(`Key states reset at ${clock(Date.now())}, ${ready} ready`);
    } catch {
      setFailed('Could not reset the key states.');
    } finally {
      setChecking(false);
    }
  }

  const counts = Object.fromEntries(
    ANSWER_PROVIDER_IDS.map((p) => [p, keys?.[p].length ?? 0]),
  ) as Record<AnswerProviderId, number>;
  const total = ANSWER_PROVIDER_IDS.reduce((sum, p) => sum + counts[p], 0);
  const allFull = ANSWER_PROVIDER_IDS.every((p) => counts[p] >= ANSWER_MAX_KEYS_PER_PROVIDER);

  return (
    <section aria-label="AI keys" className="grid gap-3 short:gap-2">
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-base font-semibold">
          Keys
          <span className="pill-glass text-muted">{total}</span>
        </h3>
        <div className="flex min-w-0 items-center gap-2">
          <span role="status" aria-live="polite" className="truncate text-xs text-muted">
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
      {failed && (
        <p role="alert" className="alert-glass p-3 text-sm">
          {failed}
        </p>
      )}
      {keys === null ? (
        !failed && <AiKeysSkeleton label="Loading keys" />
      ) : (
        <ul className="grid min-w-0 grid-cols-2 gap-2 short:gap-1.5" aria-label="Saved keys">
          {AI_PROVIDER_LIST.flatMap((provider) =>
            keys[provider].map((entry, index) => (
              <KeyTile
                key={`${provider}-${entry.id}`}
                entry={entry}
                index={index}
                count={keys[provider].length}
                provider={provider}
                run={run}
                api={api}
              />
            )),
          )}
          <li className="grid min-w-0">
            <button
              type="button"
              disabled={allFull}
              onClick={() => setAdding(true)}
              className="grid min-h-24 place-items-center content-center gap-1 rounded-card border border-dashed border-line p-3 text-sm font-semibold text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 [&_svg]:size-6"
            >
              <PlusIcon />
              <span>Add an AI key</span>
            </button>
          </li>
        </ul>
      )}
      {rotate && onRotate && (
        <div className="glass rounded-field px-4">
          {AI_PROVIDER_LIST.map((p) => (
            <Toggle
              key={p}
              label={`Rotate ${AI_PROVIDERS[p].name} keys`}
              description={ROTATE_HINT}
              checked={rotate[p]}
              onChange={(on) => onRotate(p, on)}
            />
          ))}
        </div>
      )}
      <p className="text-xs text-muted">
        Keys are tried from the top within a provider; the key is shown only once, when you add it.{' '}
        {AI_PROVIDER_LIST.map((p) => AI_PROVIDERS[p].tip).join(' ')}
      </p>
      {adding && (
        <AddKeyDialog
          counts={counts}
          onClose={() => setAdding(false)}
          onAdd={async (input) => {
            try {
              await api.addKey(input);
              const list = await api.getKeys(input.provider);
              setKeys((old) => (old ? { ...old, [input.provider]: list } : old));
              setAdding(false);
              return true;
            } catch {
              return false;
            }
          }}
        />
      )}
    </section>
  );
}
