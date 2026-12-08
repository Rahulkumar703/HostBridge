import { useEffect, useState } from 'react';
import { CheckIcon, RefreshIcon, CloseIcon } from './Icons';
import {
  ENVIRONMENT_LABELS,
  type EnvironmentChoice,
  type EnvironmentSelection,
  type EnvironmentState,
  type HostBridgeApi,
} from '@hostbridge/shared';
import { Dropdown, type DropdownOption } from './Dropdown';
import { Skeleton } from './ui/Skeleton';

export type ServerApi = Pick<
  HostBridgeApi,
  | 'getEnvironmentState'
  | 'setEnvironmentSelection'
  | 'checkServerAddress'
  | 'setServerAddress'
  | 'restartApp'
>;

type Check = 'idle' | 'checking' | 'ok' | 'failed';

function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function options(choices: EnvironmentChoice[], pick: 'apiUrl' | 'livekitUrl'): DropdownOption[] {
  return choices.map((choice) => {
    const url = choice[pick];
    return {
      id: choice.id,
      label: url ? `${choice.label} - ${host(url)}` : `${choice.label} - Not set`,
      disabled: url === null,
    };
  });
}

/** Settings > APIs & keys > Servers: which API and LiveKit address to use from the next start (ADR-0020). */
export function ServerSettings({ api }: { api: ServerApi }) {
  const [state, setState] = useState<EnvironmentState | null>(null);
  const [saved, setSaved] = useState<EnvironmentSelection | null>(null);
  const [apiId, setApiId] = useState<string>('');
  const [livekitId, setLivekitId] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [needsRestart, setNeedsRestart] = useState(false);
  const [address, setAddress] = useState('');
  const [savedAddress, setSavedAddress] = useState<string | null>(null);
  const [check, setCheck] = useState<Check>('idle');

  useEffect(() => {
    let current = true;
    api
      .getEnvironmentState()
      .then((next) => {
        if (!current) return;
        setState(next);
        setSavedAddress(next.customAddress);
        setAddress(next.customAddress ?? '');
        setSaved(next.selection);
        setApiId(next.selection.apiId);
        setLivekitId(next.selection.livekitId);
      })
      .catch(() => current && setError('Could not read the server list. Try again.'));
    return () => {
      current = false;
    };
  }, [api]);

  if (!state || !saved) {
    return error ? (
      <p role="alert" className="alert-glass alert-glass-warn p-3 text-sm">
        {error}
      </p>
    ) : (
      <Skeleton label="Loading servers" rows={2} />
    );
  }

  const label = (id: string) => ENVIRONMENT_LABELS[id as keyof typeof ENVIRONMENT_LABELS] ?? id;
  const dirty = apiId !== saved.apiId || livekitId !== saved.livekitId;
  const mismatch = apiId !== livekitId;

  async function save() {
    setError(null);
    try {
      const next = { apiId, livekitId } as EnvironmentSelection;
      await api.setEnvironmentSelection(next);
      setSaved(next);
      setNeedsRestart(true);
    } catch {
      setError('Could not save the choice. Try again.');
    }
  }

  const typed = address.trim();

  async function runCheck() {
    setError(null);
    setCheck('checking');
    try {
      const { reachable } = await api.checkServerAddress(typed);
      setCheck(reachable ? 'ok' : 'failed');
    } catch {
      setCheck('failed'); // also an address with a wrong shape
    }
  }

  async function saveAddress(next: string | null) {
    setError(null);
    try {
      await api.setServerAddress(next);
      setSavedAddress(next);
      if (next === null) setAddress('');
      setCheck('idle');
      setNeedsRestart(true);
    } catch {
      setError(
        next === null
          ? 'Could not clear the address. Try again.'
          : 'Could not save the address. Check it again.',
      );
    }
  }

  return (
    <section aria-label="Servers" className="grid gap-4">
      {error && (
        <p role="alert" className="alert-glass p-3 text-sm">
          {error}
        </p>
      )}
      {state.customAllowed && (
        <div className="grid gap-2">
          <label className="grid gap-1 text-sm">
            <span className="font-semibold">Host PC address</span>
            <span className="text-muted">
              If the host PC&apos;s address changed, type the new one (for example 100.64.0.5). It
              replaces the servers below.
            </span>
            <input
              className="field"
              value={address}
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="100.x.y.z"
              onChange={(event) => {
                setAddress(event.target.value);
                setCheck('idle');
                setNeedsRestart(false);
              }}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-secondary-glass btn btn-sm"
              disabled={typed === '' || check === 'checking'}
              onClick={() => void runCheck()}
            >
              <RefreshIcon />
              {check === 'checking' ? 'Checking' : 'Check'}
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={check !== 'ok'}
              onClick={() => void saveAddress(typed)}
            >
              <CheckIcon />
              Save address
            </button>
            {savedAddress !== null && (
              <button
                type="button"
                className="btn-secondary-glass btn btn-sm"
                onClick={() => void saveAddress(null)}
              >
                <CloseIcon />
                Use the list
              </button>
            )}
          </div>
          {check === 'ok' && (
            <p role="status" className="text-sm">
              The server answered. You can save it.
            </p>
          )}
          {check === 'failed' && (
            <p role="alert" className="alert-glass alert-glass-warn p-3 text-sm">
              No answer from that address. Check it, and that the host PC is on.
            </p>
          )}
          {savedAddress !== null && (
            <p className="text-sm text-muted">Saved address in use: {savedAddress}</p>
          )}
        </div>
      )}
      <Dropdown
        label="API server"
        value={apiId}
        options={options(state.choices, 'apiUrl')}
        onChange={(id) => {
          setApiId(id);
          setNeedsRestart(false);
        }}
      />
      <Dropdown
        label="LiveKit server"
        value={livekitId}
        options={options(state.choices, 'livekitUrl')}
        onChange={(id) => {
          setLivekitId(id);
          setNeedsRestart(false);
        }}
      />
      {mismatch && (
        <p role="alert" className="alert-glass alert-glass-warn p-3 text-sm">
          Calls only work when both belong to the same server setup.
        </p>
      )}
      <dl className="grid gap-1 text-sm text-muted">
        <div className="flex flex-wrap gap-x-2">
          <dt>Running now:</dt>
          <dd>
            API {label(state.active.apiId)}, LiveKit {label(state.active.livekitId)}
          </dd>
        </div>
        <div className="flex flex-wrap gap-x-2">
          <dt>This build is for:</dt>
          <dd>{label(state.buildEnv)}</dd>
        </div>
      </dl>
      {dirty && (
        <div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => void save()}>
            <CheckIcon />
            Save
          </button>
        </div>
      )}
      {needsRestart && !dirty && (
        <div role="status" className="grid gap-3 glass rounded-card p-3">
          <p className="text-sm font-semibold">Restart to apply</p>
          <p className="text-sm text-muted">Your choice is used the next time HostBridge starts.</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="gold-glass btn btn-sm"
              onClick={() =>
                void api.restartApp().catch(() => setError('Could not restart. Close and open it.'))
              }
            >
              <RefreshIcon />
              Restart now
            </button>
            <button
              type="button"
              className="btn-secondary-glass btn btn-sm"
              onClick={() => setNeedsRestart(false)}
            >
              <CloseIcon />
              Later
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
