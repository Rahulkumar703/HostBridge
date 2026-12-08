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
  'getEnvironmentState' | 'setEnvironmentSelection' | 'restartApp'
>;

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

  useEffect(() => {
    let current = true;
    api
      .getEnvironmentState()
      .then((next) => {
        if (!current) return;
        setState(next);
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

  return (
    <section aria-label="Servers" className="grid gap-4">
      {error && (
        <p role="alert" className="alert-glass p-3 text-sm">
          {error}
        </p>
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
