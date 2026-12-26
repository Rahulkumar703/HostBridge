import { useCallback, useEffect, useId, useState } from 'react';
import {
  SUBTITLE_CLOUD_FREE_CREDIT_USD,
  type SubtitleCloudState,
  type SubtitleKeyView,
  type SubtitlesApi,
} from '@hostbridge/shared';
import {
  ArrowDownIcon,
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
        <p className="text-xs font-medium">Used this month ({usage.month})</p>
        <CreditMeter usd={usage.estimatedUsd} />
        <p className="truncate text-xs text-muted tabular-nums">
          ≈ ${usage.estimatedUsd.toFixed(2)} of ${SUBTITLE_CLOUD_FREE_CREDIT_USD} free credit
        </p>
        {unused ? (
          <p className="text-xs text-muted">No use yet this month.</p>
        ) : (
          <dl className="grid grid-cols-3 gap-1.5">
            <Stat label="Speech" value={formatSeconds(usage.audioSeconds)} />
            <Stat label="Billed" value={formatSeconds(usage.billedSeconds)} />
            <Stat label="Cost" value={`≈ $${usage.estimatedUsd.toFixed(2)}`} />
          </dl>
        )}
      </div>
      {editing === null && (
        <div className="flex gap-1.5">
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
            void run(() => api.removeKey(entry.id), 'Could not remove the key.');
          }}
        >
          This key is deleted from this PC.
        </ConfirmDialog>
      )}
    </li>
  );
}

/** The shared Dialog that adds one AssemblyAI key. The page keeps nothing after sending. */
function AddKeyDialog({
  onClose,
  onAdd,
}: {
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
          Add key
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
      </form>
    </Dialog>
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

/** The part of an engine card that can be folded away; open when its engine is chosen. */
function Fold({
  title,
  openFirst,
  children,
}: {
  title: string;
  openFirst: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(openFirst);
  const id = useId();
  return (
    <div className="grid gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex items-center gap-1.5 justify-self-start rounded-field py-1 text-sm font-medium text-accent focus-visible:outline-2 focus-visible:outline-accent [&_svg]:size-4"
      >
        <span className={`inline-flex transition-transform ${open ? 'rotate-180' : ''}`}>
          <ArrowDownIcon />
        </span>
        {title}
      </button>
      <div id={id} hidden={!open} className="grid min-w-0 gap-3 [&[hidden]]:hidden">
        {children}
      </div>
    </div>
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
  /** The local model panel, shown inside the "On this PC" card. */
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
    ) : (
      <SubtitleEngineSkeleton label="Loading speech settings" />
    );
  }

  const cloud = state.engine === 'cloud';
  const count = state.keys.length;
  const needsRecheck = state.keys.some((k) => k.state !== 'ready');

  return (
    <section aria-label="Speech engine" className="grid min-w-0 gap-2 short:gap-1.5">
      <h3 className="px-1 text-sm font-semibold text-accent">Turn speech into text</h3>
      {failed && (
        <p role="alert" className="alert-glass p-3 text-sm">
          {failed}
        </p>
      )}
      <div role="radiogroup" aria-label="Speech engine" className="grid min-w-0 gap-2">
        <EngineCard
          checked={!cloud}
          onChange={() => void run(() => api.setEngine('local', false), 'Could not save.')}
          icon={<ComputerIcon />}
          title="On this PC"
          badge="Private"
          panel={
            localPanel && (
              <Fold title="Speech model" openFirst={!cloud}>
                {localPanel}
              </Fold>
            )
          }
        >
          Sound never leaves this PC. Needs a small download.
        </EngineCard>
        <EngineCard
          checked={cloud}
          disabled={count === 0}
          onChange={() => setAsking(true)}
          icon={<CloudIcon />}
          title="Cloud (AssemblyAI)"
          panel={
            <Fold
              title={count === 0 ? 'Add a key to use it' : `AssemblyAI keys (${count})`}
              openFirst={cloud}
            >
              {!state.encryptionAvailable && (
                <p role="alert" className="alert-glass alert-glass-warn px-3 py-2 text-xs">
                  This PC cannot store secrets safely, so keys cannot be saved.
                </p>
              )}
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
                    <span>Add a key</span>
                  </button>
                </li>
              </ul>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <GetKeyHelp />
                {needsRecheck && (
                  <button
                    type="button"
                    className="btn-secondary-glass btn-sm"
                    onClick={() => void run(() => api.recheckKeys(), 'Could not reset the keys.')}
                  >
                    <RefreshIcon />
                    Try used-up keys again
                  </button>
                )}
              </div>
              <p className="text-xs text-muted">
                Keys take turns; one without credit is skipped. The numbers are counted on this PC
                and the cost is an estimate, so check your AssemblyAI dashboard for the real
                balance. When every key is used up, subtitles go on with the model on this PC if it
                is downloaded.
              </p>
            </Fold>
          }
        >
          Sends call sound, yours and other people&apos;s voices, to AssemblyAI. Free credit runs
          out, then it costs money.
        </EngineCard>
      </div>
      {subtitlesRunning && (
        <p className="px-1 text-sm text-muted">Applies the next time you turn subtitles on.</p>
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
          While subtitles are on, the audio of the call will be sent to AssemblyAI, a company
          outside this app. Do not use it for private calls. Continue?
        </ConfirmDialog>
      )}
      {addingKey && (
        <AddKeyDialog
          onClose={() => setAddingKey(false)}
          onAdd={(name, key) => {
            setAddingKey(false);
            void run(
              () => api.addKey(name, key),
              'Could not save the key. Check it and try again.',
            );
          }}
        />
      )}
    </section>
  );
}
