import { useCallback, useEffect, useState } from 'react';
import {
  SUBTITLE_CLOUD_FREE_CREDIT_USD,
  type SubtitleCloudState,
  type SubtitleKeyView,
  type SubtitlesApi,
} from '@hostbridge/shared';
import {
  CheckIcon,
  CloseIcon,
  CloudIcon,
  ComputerIcon,
  PencilIcon,
  PlusIcon,
  RefreshIcon,
  TrashIcon,
} from './Icons';
import { IconButton } from './IconButton';
import { SubtitleEngineSkeleton } from './skeletons/SettingsSkeletons';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { Dialog } from './ui/Dialog';
import { GetKeyHelp } from './GetKeyHelp';

/** The part of the subtitles bridge this section uses (tests pass a fake). */
export type SubtitleEngineApi = Pick<
  SubtitlesApi,
  | 'getCloudState'
  | 'setEngine'
  | 'addKey'
  | 'renameKey'
  | 'removeKey'
  | 'recheckKeys'
  | 'onCloudState'
>;

const STATE_TEXT: Record<SubtitleKeyView['state'], string> = {
  ready: 'Ready',
  exhausted: 'Used up',
  invalid: 'Refused',
  cooldown: 'Waiting',
};

/** 5400 -> "1 h 30 min". */
export function formatSeconds(total: number): string {
  const s = Math.max(0, Math.round(total));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

/** Used part of the free credit, as a bar. The width is set through the CSSOM (CSP-safe). */
function CreditMeter({ usd }: { usd: number }) {
  const ratio = Math.min(1, Math.max(0, usd / SUBTITLE_CLOUD_FREE_CREDIT_USD));
  const percent = Math.round(ratio * 100);
  return (
    <div
      role="meter"
      aria-label="Estimated share of the free credit used"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      aria-valuetext={`${percent}% of the free credit`}
      className="h-1.5 overflow-hidden rounded-full row-glass"
    >
      <div
        className={`h-full origin-left rounded-full transition-transform ${ratio > 0.85 ? 'bg-warn' : 'bg-accent'}`}
        ref={(el) => el?.style.setProperty('transform', `scaleX(${Math.max(ratio, 0.02)})`)}
      />
    </div>
  );
}

function KeyRow({
  entry,
  active,
  run,
  api,
}: {
  entry: SubtitleKeyView;
  active: boolean;
  run: (action: () => Promise<void>, message: string) => Promise<boolean>;
  api: SubtitleEngineApi;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const ready = entry.state === 'ready';
  const { usage } = entry;
  const unused = usage.audioSeconds === 0 && usage.billedSeconds === 0;
  return (
    <li
      data-key={entry.id}
      aria-label={`Key ${entry.label}`}
      className="grid min-w-0 content-start gap-2 row-glass rounded-card p-3 short:gap-1.5 short:p-2"
    >
      <div className="flex min-w-0 items-start gap-2">
        <span
          aria-hidden
          className="grid size-9 shrink-0 place-items-center rounded-full bg-white/10 text-accent short:size-7 [&_svg]:size-5"
        >
          <CloudIcon />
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
                  void run(() => api.renameKey(entry.id, label), 'Could not rename the key.');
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
            <span className="sr-only">Ends with </span>•••• {entry.tail}
          </p>
        </div>
        {editing === null && (
          <div className="flex shrink-0 gap-1">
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
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span
          className={`pill-glass max-w-full min-w-0 ${ready ? 'text-accent' : 'border-warn text-warn'}`}
        >
          <span aria-hidden className="dot bg-current" />
          <span className="truncate">{STATE_TEXT[entry.state]}</span>
        </span>
        {active && <span className="pill-glass text-accent">In use now</span>}
      </div>
      {entry.reason && <p className="text-xs break-words text-warn">{entry.reason}</p>}

      <div className="grid gap-1.5">
        {!unused && <CreditMeter usd={usage.estimatedUsd} />}
        <p className="text-xs text-muted tabular-nums">
          {unused
            ? 'No use yet this month.'
            : `This month: ${formatSeconds(usage.audioSeconds)}, ≈ $${usage.estimatedUsd.toFixed(2)} of $${SUBTITLE_CLOUD_FREE_CREDIT_USD} free credit`}
        </p>
      </div>
      {confirming && (
        <ConfirmDialog
          title={`Remove ${entry.label}?`}
          tone="danger"
          confirmLabel="Yes, remove"
          cancelLabel="Keep it"
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            void run(() => api.removeKey(entry.id), 'Could not remove the key.');
          }}
        >
          This key is deleted from this PC.
        </ConfirmDialog>
      )}
    </li>
  );
}

const CLOUD_NOTICE =
  'While captions are on, the audio of the call will be sent to AssemblyAI, a company outside this app. Do not use it for private calls.';

/** The shared Dialog that adds one AssemblyAI key. The page keeps nothing after sending. */
function AddKeyDialog({
  useCloud,
  onClose,
  onAdd,
}: {
  /** The first key: adding it also switches to cloud, so the notice is here. */
  useCloud: boolean;
  onClose: () => void;
  onAdd: (name: string, key: string) => void;
}) {
  const [label, setLabel] = useState('');
  const [secret, setSecret] = useState('');
  const canAdd = label.trim() !== '' && secret.trim().length >= 16;
  const submit = () => {
    if (!canAdd) return;
    const name = label.trim();
    const key = secret.trim();
    setSecret('');
    setLabel('');
    onAdd(name, key);
  };
  return (
    <Dialog
      title="Add an AssemblyAI key"
      size="sm"
      onClose={onClose}
      footer={
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={!canAdd}
          onClick={submit}
        >
          <PlusIcon />
          {useCloud ? 'Add and use cloud' : 'Add key'}
        </button>
      }
    >
      <form
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input
          aria-label="Name"
          className="field-glass py-2"
          maxLength={40}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Name, e.g. Account 3"
          data-autofocus
        />
        <input
          aria-label="API key"
          className="field-glass py-2"
          type="password"
          autoComplete="off"
          spellCheck={false}
          maxLength={80}
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          placeholder="API key"
        />
        {useCloud && <p className="text-sm text-muted">{CLOUD_NOTICE}</p>}
        <GetKeyHelp />
      </form>
    </Dialog>
  );
}

/** One of the two ways, as a tile. What belongs to it shows under the tiles once it is chosen. */
function EngineTile({
  checked,
  disabled = false,
  onChange,
  icon,
  title,
  children,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange(): void;
  icon: React.ReactNode;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <label
      className={`relative grid min-w-0 content-start gap-2 rounded-card p-3 transition focus-within:outline-2 focus-within:outline-accent row-glass ${checked ? '!border-accent' : 'hover:border-accent/60'} ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
    >
      <input
        type="radio"
        name="subtitle-engine"
        className="sr-only"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
      />
      <span className="flex min-w-0 items-center gap-2">
        <span
          aria-hidden
          className={`grid size-9 shrink-0 place-items-center rounded-full short:size-8 [&_svg]:size-5 ${checked ? 'gold-glass text-accent-ink' : 'bg-white/10 text-muted'}`}
        >
          {icon}
        </span>
        <span className="min-w-0 flex-1 font-semibold">{title}</span>
        {checked && (
          <span aria-hidden className="shrink-0 text-accent [&_svg]:size-5">
            <CheckIcon />
          </span>
        )}
      </span>
      <span className="text-sm text-muted">{children}</span>
    </label>
  );
}

/** Settings > Subtitles: what turns speech into text, with the AssemblyAI keys (ADR-0018). */
export function SubtitleEngineSettings({
  api,
  subtitlesRunning,
  localPanel,
}: {
  api: SubtitleEngineApi;
  subtitlesRunning: boolean;
  /** The local model, shown while "On this PC" is chosen. */
  localPanel?: React.ReactNode;
}) {
  const [state, setState] = useState<SubtitleCloudState | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [addingKey, setAddingKey] = useState(false);

  useEffect(() => {
    let current = true;
    const off = api.onCloudState((next) => current && setState(next));
    api
      .getCloudState()
      .then((first) => current && setState((prev) => prev ?? first))
      .catch(() => current && setFailed('Could not read the speech settings. Try again.'));
    return () => {
      current = false;
      off();
    };
  }, [api]);

  const run = useCallback(
    async (action: () => Promise<void>, message: string) => {
      setFailed(null);
      try {
        await action();
        setState(await api.getCloudState());
        return true;
      } catch {
        setFailed(message);
        return false;
      }
    },
    [api],
  );

  if (!state) {
    return failed ? (
      <p role="alert" className="alert-glass alert-glass-warn p-3 text-sm">
        {failed}
      </p>
    ) : (
      <SubtitleEngineSkeleton label="Loading speech settings" />
    );
  }

  const cloud = state.engine === 'cloud';
  const count = state.keys.length;
  const firstKey = count === 0 && !cloud;
  const needsRecheck = state.keys.some((k) => k.state !== 'ready');

  return (
    <section aria-label="Speech engine" className="grid min-w-0 gap-2 short:gap-1.5">
      <h3 className="px-1 text-sm font-semibold text-accent">Turn speech into text</h3>
      {failed && (
        <p role="alert" className="alert-glass p-3 text-sm">
          {failed}
        </p>
      )}
      <div
        role="radiogroup"
        aria-label="Speech engine"
        className="grid min-w-0 grid-cols-2 gap-2 max-[30rem]:grid-cols-1"
      >
        <EngineTile
          checked={!cloud}
          onChange={() => void run(() => api.setEngine('local', false), 'Could not save.')}
          icon={<ComputerIcon />}
          title="On this PC"
        >
          Private and free. English only.
        </EngineTile>
        <EngineTile
          checked={cloud}
          disabled={count === 0 && !state.encryptionAvailable}
          // Without a key the next step is to add one; adding it chooses cloud.
          onChange={() => (count === 0 ? setAddingKey(true) : setAsking(true))}
          icon={<CloudIcon />}
          title="Cloud (AssemblyAI)"
        >
          More languages. Call sound leaves this PC. Costs money after the free credit.
        </EngineTile>
      </div>
      {!state.encryptionAvailable && (
        <p role="alert" className="alert-glass alert-glass-warn px-3 py-2 text-sm">
          This PC cannot store secrets safely, so cloud keys cannot be saved.
        </p>
      )}
      {!cloud && localPanel}
      {cloud && (
        <>
          <ul
            className="grid min-w-0 grid-cols-[repeat(auto-fill,minmax(13rem,1fr))] gap-2"
            aria-label="Saved keys"
          >
            {state.keys.map((entry) => (
              <KeyRow
                key={entry.id}
                entry={entry}
                active={state.activeKeyId === entry.id}
                run={run}
                api={api}
              />
            ))}
            <li className="grid min-w-0">
              <button
                type="button"
                disabled={!state.encryptionAvailable}
                onClick={() => setAddingKey(true)}
                className="grid min-h-20 place-items-center content-center gap-1 rounded-card border border-dashed border-line p-3 text-sm font-semibold text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40"
              >
                <PlusIcon />
                <span>{count === 0 ? 'Add a key' : 'Add another key'}</span>
              </button>
            </li>
          </ul>
          {needsRecheck && (
            <button
              type="button"
              className="btn-secondary-glass btn-sm justify-self-start"
              onClick={() => void run(() => api.recheckKeys(), 'Could not reset the keys.')}
            >
              <RefreshIcon />
              Try used-up keys again
            </button>
          )}
          <p className="px-1 text-sm text-muted">
            Costs are estimates. When all keys are used up, captions go on with the model on this
            PC, if it is downloaded.
          </p>
        </>
      )}
      {subtitlesRunning && (
        <p className="px-1 text-sm text-muted">Applies the next time you turn captions on.</p>
      )}
      {asking && !cloud && (
        <ConfirmDialog
          title="Send audio to AssemblyAI?"
          confirmLabel="Yes, use cloud"
          cancelLabel="Not now"
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            void run(() => api.setEngine('cloud', true), 'Could not switch to cloud.');
          }}
        >
          {CLOUD_NOTICE} Continue?
        </ConfirmDialog>
      )}
      {addingKey && (
        <AddKeyDialog
          useCloud={firstKey}
          onClose={() => setAddingKey(false)}
          onAdd={(name, key) => {
            setAddingKey(false);
            void run(
              () => api.addKey(name, key),
              'Could not save the key. Check it and try again.',
            ).then((saved) => {
              if (saved && firstKey)
                void run(() => api.setEngine('cloud', true), 'Could not switch to cloud.');
            });
          }}
        />
      )}
    </section>
  );
}
