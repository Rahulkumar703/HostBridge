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
  KeyIcon,
  PencilIcon,
  PlusIcon,
  RefreshIcon,
  TrashIcon,
} from './Icons';
import { IconButton, PillButton } from './IconButton';
import { GetKeyHelp, KEY_HELP } from './GetKeyHelp';

/** The part of the subtitles bridge this section uses (tests pass a fake). */
export type SubtitleCloudApi = Pick<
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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-0.5 row-glass rounded-field px-2.5 py-1.5">
      <dt className="text-[0.7rem] tracking-wide text-muted uppercase">{label}</dt>
      <dd className="text-sm font-semibold tabular-nums">{value}</dd>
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
  run: (action: () => Promise<void>, message: string) => Promise<void>;
  api: SubtitleCloudApi;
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
      className="grid gap-3 row-glass rounded-card p-3"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span
          aria-hidden
          className="grid size-9 shrink-0 place-items-center rounded-full bg-white/10 text-accent [&_svg]:size-5"
        >
          <KeyIcon />
        </span>
        <div className="min-w-48 flex-1">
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
                  void run(() => api.renameKey(entry.id, label), 'Could not rename the key.');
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
          <p className="text-xs text-muted">
            <span className="font-mono tracking-wider">•••• {entry.tail}</span>
            {active && <span className="ml-2 text-accent">in use now</span>}
          </p>
        </div>
        <span
          className={`pill-glass shrink-0 whitespace-nowrap ${ready ? 'text-accent' : 'border-warn text-warn'}`}
        >
          <span aria-hidden className="dot bg-current" />
          {STATE_TEXT[entry.state]}
        </span>
        {editing === null && !confirming && (
          <div className="flex shrink-0 gap-1.5">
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
                void run(() => api.removeKey(entry.id), 'Could not remove the key.');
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

      {entry.reason && <p className="text-xs text-warn">{entry.reason}</p>}

      <div className="grid gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-2">
          <p className="text-xs font-medium">Used this month ({usage.month})</p>
          <p className="text-xs text-muted tabular-nums">
            ≈ ${usage.estimatedUsd.toFixed(2)} of ${SUBTITLE_CLOUD_FREE_CREDIT_USD} free credit
          </p>
        </div>
        <CreditMeter usd={usage.estimatedUsd} />
        {unused ? (
          <p className="text-xs text-muted">No use yet this month.</p>
        ) : (
          <dl className="grid grid-cols-3 gap-2">
            <Stat label="Speech" value={formatSeconds(usage.audioSeconds)} />
            <Stat label="Billed" value={formatSeconds(usage.billedSeconds)} />
            <Stat label="Cost" value={`≈ $${usage.estimatedUsd.toFixed(2)}`} />
          </dl>
        )}
      </div>
    </li>
  );
}

function EngineCard({
  checked,
  disabled = false,
  onChange,
  icon,
  title,
  badge,
  children,
  panel,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange(): void;
  icon: React.ReactNode;
  title: string;
  badge?: string;
  children: React.ReactNode;
  /** Shown inside the card, under the choice, when it is selected. */
  panel?: React.ReactNode;
}) {
  return (
    <div
      className={`grid gap-3 rounded-card p-3 transition focus-within:outline-2 focus-within:outline-accent row-glass ${checked ? '!border-accent' : 'hover:border-accent/60'} ${disabled ? 'opacity-60' : ''}`}
    >
      <label
        className={`relative flex items-start gap-3 ${disabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
      >
        <input
          type="radio"
          name="subtitle-engine"
          className="sr-only"
          checked={checked}
          disabled={disabled}
          onChange={onChange}
        />
        <span
          aria-hidden
          className={`grid size-9 shrink-0 place-items-center rounded-full [&_svg]:size-5 ${checked ? 'gold-glass text-accent-ink' : 'bg-white/10 text-muted'}`}
        >
          {icon}
        </span>
        <span className="grid min-w-0 gap-0.5">
          <span className="flex flex-wrap items-center gap-2 text-sm font-semibold">
            {title}
            {badge && <span className="pill-glass text-accent">{badge}</span>}
            {checked && (
              <span aria-hidden className="text-accent [&_svg]:size-4">
                <CheckIcon />
              </span>
            )}
          </span>
          <span className="text-xs text-muted">{children}</span>
        </span>
      </label>
      {panel}
    </div>
  );
}

/** Settings > Subtitles: choose the engine and manage AssemblyAI keys (ADR-0018). */
export function SubtitleCloudSettings({
  api,
  subtitlesRunning,
  localPanel,
}: {
  api: SubtitleCloudApi;
  subtitlesRunning: boolean;
  /** The local model panel, shown inside the "On this PC" card. */
  localPanel?: React.ReactNode;
}) {
  const [state, setState] = useState<SubtitleCloudState | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [label, setLabel] = useState('');
  const [secret, setSecret] = useState('');

  useEffect(() => {
    let current = true;
    const off = api.onCloudState((next) => current && setState(next));
    api
      .getCloudState()
      .then((first) => current && setState((prev) => prev ?? first))
      .catch(() => current && setFailed('Could not read the cloud settings. Try again.'));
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
      } catch {
        setFailed(message);
      }
    },
    [api],
  );

  if (!state) {
    return failed ? (
      <p role="alert" className="alert-glass alert-glass-warn p-3 text-sm">
        {failed}
      </p>
    ) : null;
  }

  const cloud = state.engine === 'cloud';
  const canAdd = state.encryptionAvailable && label.trim() !== '' && secret.trim().length >= 16;
  const needsRecheck = state.keys.some((k) => k.state !== 'ready');

  return (
    <section aria-label="Speech engine" className="grid gap-4 border-t border-line pt-5">
      <h3 className="text-base font-semibold">Speech engine</h3>
      {failed && (
        <p role="alert" className="alert-glass p-3 text-sm">
          {failed}
        </p>
      )}
      <div role="radiogroup" aria-label="Speech engine" className="grid gap-2">
        <EngineCard
          checked={!cloud}
          onChange={() => void run(() => api.setEngine('local', false), 'Could not save.')}
          icon={<ComputerIcon />}
          title="On this PC"
          badge="Default"
          panel={localPanel}
        >
          Audio never leaves this PC. Needs the speech model below.
        </EngineCard>
        <EngineCard
          checked={cloud}
          disabled={state.keys.length === 0}
          onChange={() => setAsking(true)}
          icon={<CloudIcon />}
          title="Cloud (AssemblyAI)"
        >
          Sends call audio, yours and other people&apos;s voices, to AssemblyAI. Free credit runs
          out, then it costs money.
          {state.keys.length === 0 && ' Add a key below first.'}
        </EngineCard>
      </div>
      {asking && !cloud && (
        <div
          role="alertdialog"
          aria-label="Send audio to AssemblyAI?"
          className="grid gap-3 rounded-card border border-warn p-3"
        >
          <p className="text-sm">
            While subtitles are on, the audio of the call will be sent to AssemblyAI, a company
            outside this app. Do not use it for private calls. Continue?
          </p>
          <div className="flex flex-wrap gap-2">
            <PillButton
              tone="primary"
              onClick={() => {
                setAsking(false);
                void run(() => api.setEngine('cloud', true), 'Could not switch to cloud.');
              }}
            >
              Yes, use cloud
            </PillButton>
            <PillButton onClick={() => setAsking(false)}>Not now</PillButton>
          </div>
        </div>
      )}
      <p className="text-xs text-muted">
        {subtitlesRunning
          ? 'Applies next time you turn subtitles on.'
          : 'Applies the next time subtitles start.'}{' '}
        If every key is used up, subtitles go on with the local engine when its model is downloaded.
      </p>

      <GetKeyHelp help={KEY_HELP.assemblyai} />

      <div className="flex items-center justify-between gap-3 border-t border-line pt-5">
        <h3 className="flex items-center gap-2 text-base font-semibold">
          AssemblyAI keys
          <span className="pill-glass text-muted">{state.keys.length}</span>
        </h3>
        {needsRecheck && (
          <IconButton
            label="Try used-up keys again"
            onClick={() => void run(() => api.recheckKeys(), 'Could not reset the keys.')}
          >
            <RefreshIcon />
          </IconButton>
        )}
      </div>
      {!state.encryptionAvailable && (
        <p role="alert" className="alert-glass alert-glass-warn px-3 py-2 text-xs">
          This PC cannot store secrets safely, so keys cannot be saved.
        </p>
      )}
      {state.keys.length > 0 && (
        <ul className="grid gap-2" aria-label="Saved keys">
          {state.keys.map((entry) => (
            <KeyRow
              key={entry.id}
              entry={entry}
              active={state.activeKeyId === entry.id}
              run={run}
              api={api}
            />
          ))}
        </ul>
      )}
      <form
        className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_auto] sm:items-center"
        onSubmit={(e) => {
          e.preventDefault();
          if (!canAdd) return;
          const name = label.trim();
          const key = secret.trim();
          setSecret(''); // the page never keeps a key after sending it
          setLabel('');
          void run(() => api.addKey(name, key), 'Could not save the key. Check it and try again.');
        }}
      >
        <input
          aria-label="Name"
          className="field-glass py-2"
          maxLength={40}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Name, e.g. Account 3"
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
        <IconButton type="submit" label="Add key" tone="primary" disabled={!canAdd}>
          <PlusIcon />
        </IconButton>
      </form>
      <p className="text-xs text-muted">
        Keys are tried from the top; one that runs out of credit is skipped. AssemblyAI does not
        report remaining credit to apps, so these numbers are counted by HostBridge on this PC only
        (the cost is an estimate at list price). Check the real balance on your AssemblyAI
        dashboard.
      </p>
    </section>
  );
}
