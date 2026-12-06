import { useCallback, useEffect, useState } from 'react';
import type { SubtitleCloudState, SubtitleKeyView, SubtitlesApi } from '@hostbridge/shared';

/** The part of the subtitles bridge this section uses (tests pass a fake). */
export type SubtitleCloudApi = Pick<
  SubtitlesApi,
  | 'getCloudState'
  | 'setEngine'
  | 'addKey'
  | 'renameKey'
  | 'removeKey'
  | 'moveKey'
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

function KeyRow({
  entry,
  index,
  count,
  active,
  run,
  api,
}: {
  entry: SubtitleKeyView;
  index: number;
  count: number;
  active: boolean;
  run: (action: () => Promise<void>, message: string) => Promise<void>;
  api: SubtitleCloudApi;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const ready = entry.state === 'ready';
  return (
    <li
      data-key={entry.id}
      className="grid gap-1 rounded-field border border-line bg-bg/50 p-3"
      aria-label={`Key ${entry.label}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          {editing === null ? (
            <p className="truncate text-sm font-medium">{entry.label}</p>
          ) : (
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const label = editing.trim();
                setEditing(null);
                if (label && label !== entry.label)
                  void run(() => api.renameKey(entry.id, label), 'Could not rename the key.');
              }}
            >
              <input
                aria-label={`Name for ${entry.label}`}
                className="field"
                maxLength={40}
                value={editing}
                onChange={(e) => setEditing(e.target.value)}
                autoFocus
              />
              <button type="submit" className="btn btn-secondary">
                Save
              </button>
            </form>
          )}
          <p className="text-xs text-muted">
            Key ending in <span className="tabular-nums">{entry.tail}</span>
            {active && ' · in use now'}
          </p>
        </div>
        <span
          className={`pill shrink-0 whitespace-nowrap ${ready ? 'text-accent' : 'border-warn text-warn'}`}
        >
          <span aria-hidden className="dot bg-current" />
          {STATE_TEXT[entry.state]}
        </span>
      </div>
      {entry.reason && <p className="text-xs text-warn">{entry.reason}</p>}
      <p className="text-xs text-muted">
        This month ({entry.usage.month}), counted by HostBridge on this PC only:{' '}
        {formatSeconds(entry.usage.audioSeconds)} of speech,{' '}
        {formatSeconds(entry.usage.billedSeconds)} billed, about $
        {entry.usage.estimatedUsd.toFixed(2)} (estimate at list price).
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setEditing(entry.label)}
          aria-label={`Rename ${entry.label}`}
        >
          Rename
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={index === 0}
          onClick={() => void run(() => api.moveKey(entry.id, 'up'), 'Could not move the key.')}
          aria-label={`Move ${entry.label} up`}
        >
          Up
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={index === count - 1}
          onClick={() => void run(() => api.moveKey(entry.id, 'down'), 'Could not move the key.')}
          aria-label={`Move ${entry.label} down`}
        >
          Down
        </button>
        {!confirming ? (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setConfirming(true)}
            aria-label={`Remove ${entry.label}`}
          >
            Remove
          </button>
        ) : (
          <span role="alertdialog" aria-label={`Remove ${entry.label}?`} className="flex gap-2">
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                setConfirming(false);
                void run(() => api.removeKey(entry.id), 'Could not remove the key.');
              }}
            >
              Yes, remove
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setConfirming(false)}
            >
              Keep it
            </button>
          </span>
        )}
      </div>
    </li>
  );
}

/** Settings > Subtitles: choose the engine and manage AssemblyAI keys (ADR-0018). */
export function SubtitleCloudSettings({
  api,
  subtitlesRunning,
}: {
  api: SubtitleCloudApi;
  subtitlesRunning: boolean;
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
      <p role="alert" className="text-sm text-warn">
        {failed}
      </p>
    ) : null;
  }

  const cloud = state.engine === 'cloud';
  const canAdd = state.encryptionAvailable && label.trim() !== '' && secret.trim().length >= 16;

  return (
    <section aria-label="Speech engine" className="grid gap-3 border-t border-line pt-4">
      <h3 className="text-sm font-semibold">Speech engine</h3>
      {failed && (
        <p role="alert" className="rounded-field border border-danger/50 bg-danger/10 p-3 text-sm">
          {failed}
        </p>
      )}
      <div role="radiogroup" aria-label="Speech engine" className="grid gap-2">
        <label className="flex cursor-pointer items-start gap-2 rounded-field border border-line p-3 text-sm">
          <input
            type="radio"
            name="subtitle-engine"
            checked={!cloud}
            onChange={() => void run(() => api.setEngine('local', false), 'Could not save.')}
          />
          <span>
            <span className="font-medium">On this PC</span>
            <span className="pill ml-2 text-accent">Default</span>
            <span className="block text-xs text-muted">
              Audio never leaves this PC. Needs the model above.
            </span>
          </span>
        </label>
        <label className="flex cursor-pointer items-start gap-2 rounded-field border border-line p-3 text-sm">
          <input
            type="radio"
            name="subtitle-engine"
            checked={cloud}
            disabled={state.keys.length === 0}
            onChange={() => setAsking(true)}
          />
          <span>
            <span className="font-medium">Cloud (AssemblyAI)</span>
            <span className="block text-xs text-muted">
              Sends call audio, yours and other people&apos;s voices, to AssemblyAI over the
              internet. Free credit runs out, then it costs money. Hindi and English mix.
              {state.keys.length === 0 && ' Add a key below first.'}
            </span>
          </span>
        </label>
      </div>
      {asking && !cloud && (
        <div
          role="alertdialog"
          aria-label="Send audio to AssemblyAI?"
          className="grid gap-2 rounded-field border border-warn p-3"
        >
          <p className="text-sm">
            While subtitles are on, the audio of the call will be sent to AssemblyAI, a company
            outside this app. Do not use it for private calls. Continue?
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setAsking(false);
                void run(() => api.setEngine('cloud', true), 'Could not switch to cloud.');
              }}
            >
              Yes, use cloud
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setAsking(false)}>
              Not now
            </button>
          </div>
        </div>
      )}
      <p className="text-xs text-muted">
        {subtitlesRunning
          ? 'Applies next time you turn subtitles on.'
          : 'Applies the next time subtitles start.'}{' '}
        If every key is used up, subtitles continue with the local engine when its model is
        downloaded.
      </p>

      <h3 className="text-sm font-semibold">AssemblyAI keys</h3>
      {!state.encryptionAvailable && (
        <p role="alert" className="text-xs text-warn">
          This PC cannot store secrets safely, so keys cannot be saved.
        </p>
      )}
      {state.keys.length > 0 && (
        <ul className="grid gap-2" aria-label="Saved keys">
          {state.keys.map((entry, index) => (
            <KeyRow
              key={entry.id}
              entry={entry}
              index={index}
              count={state.keys.length}
              active={state.activeKeyId === entry.id}
              run={run}
              api={api}
            />
          ))}
        </ul>
      )}
      <p className="text-xs text-muted">
        Keys are tried in this order; a key that runs out of credit is skipped. AssemblyAI does not
        report remaining credit to apps: check it on your AssemblyAI dashboard. Numbers above are
        counted here, not by AssemblyAI.
      </p>
      <form
        className="grid gap-2"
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
        <label className="grid gap-1 text-xs text-muted">
          Name
          <input
            className="field"
            maxLength={40}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="For example: Account 3"
          />
        </label>
        <label className="grid gap-1 text-xs text-muted">
          API key
          <input
            className="field"
            type="password"
            autoComplete="off"
            spellCheck={false}
            maxLength={80}
            value={secret}
            onChange={(e) => setSecret(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="btn btn-primary" disabled={!canAdd}>
            Add key
          </button>
          {state.keys.length > 0 && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void run(() => api.recheckKeys(), 'Could not reset the keys.')}
            >
              Try used-up keys again
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
