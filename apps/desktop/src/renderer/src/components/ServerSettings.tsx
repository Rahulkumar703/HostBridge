import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  BUILTIN_SERVER_ID,
  MAX_SAVED_SERVERS,
  serverAddressSchema,
  type EnvironmentState,
  type HostBridgeApi,
  type SavedServer,
} from '@hostbridge/shared';
import {
  CheckCircleIcon,
  CheckIcon,
  CloudIcon,
  ComputerIcon,
  PlusIcon,
  RefreshIcon,
  TrashIcon,
} from './Icons';
import { IconButton } from './IconButton';
import { ServerSettingsSkeleton } from './skeletons/SettingsSkeletons';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { Dialog } from './ui/Dialog';

export type ServerApi = Pick<
  HostBridgeApi,
  | 'getEnvironmentState'
  | 'setEnvironmentSelection'
  | 'checkServerAddress'
  | 'checkServer'
  | 'addServer'
  | 'removeServer'
  | 'restartApp'
>;

type Health = 'checking' | 'online' | 'offline';

const HEALTH_TEXT: Record<Health, string> = {
  checking: 'Checking',
  online: 'Online',
  offline: 'Offline',
};
const HEALTH_TONE: Record<Health, string> = {
  checking: 'text-muted',
  online: 'text-accent',
  offline: 'text-warn',
};

function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** One server: a radio-style button (choose it) and, for saved ones, a remove button beside it. */
function ServerTile({
  name,
  address,
  selected,
  running,
  health,
  icon,
  onSelect,
  removeLabel,
  onRemove,
}: {
  name: string;
  address: string;
  selected: boolean;
  running: boolean;
  health: Health;
  icon: React.ReactNode;
  onSelect: () => void;
  removeLabel?: string;
  onRemove?: () => void;
}) {
  const statusId = useId();
  return (
    <div
      className={`relative min-w-0 rounded-card row-glass transition focus-within:outline-2 focus-within:outline-accent ${selected ? '!border-accent' : 'hover:border-accent/60'}`}
    >
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        aria-label={`${name}, ${address}`}
        aria-describedby={statusId}
        onClick={onSelect}
        className={`grid w-full min-w-0 content-start gap-2 rounded-card p-3 text-left focus-visible:outline-2 focus-visible:outline-accent short:gap-1.5 short:p-2 ${onRemove ? 'pr-11' : ''}`}
      >
        <span className="flex min-w-0 items-start gap-2">
          <span
            aria-hidden
            className={`grid size-9 shrink-0 place-items-center rounded-full short:size-7 [&_svg]:size-5 ${selected ? 'gold-glass text-accent-ink' : 'bg-white/10 text-muted'}`}
          >
            {icon}
          </span>
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="truncate text-sm font-semibold">{name}</span>
            <span className="truncate font-mono text-xs text-muted" title={address}>
              {address}
            </span>
          </span>
        </span>
        <span id={statusId} className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className={`pill-glass min-w-0 ${HEALTH_TONE[health]}`}>
            <span
              aria-hidden
              className={`dot bg-current ${health === 'checking' ? 'opacity-50' : ''}`}
            />
            <span className="truncate">{HEALTH_TEXT[health]}</span>
          </span>
          {selected ? (
            <span className="pill-glass text-accent [&_svg]:size-4 [&_svg]:shrink-0">
              <CheckCircleIcon />
              In use
            </span>
          ) : running ? (
            <span className="pill-glass text-muted">Running now</span>
          ) : null}
        </span>
      </button>
      {onRemove && removeLabel && (
        <div className="absolute top-2 right-2">
          <IconButton label={removeLabel} tone="danger" onClick={onRemove}>
            <TrashIcon />
          </IconButton>
        </div>
      )}
    </div>
  );
}

/** The shared Dialog that adds one server: checks it first, offers "Add anyway" if it is silent. */
function AddServerDialog({
  servers,
  api,
  onClose,
  onAdded,
}: {
  servers: SavedServer[];
  api: ServerApi;
  onClose: () => void;
  onAdded: (servers: SavedServer[], addedAddress: string) => void;
}) {
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [silent, setSilent] = useState(false);

  async function add(force: boolean) {
    const parsed = serverAddressSchema.safeParse(address);
    if (!parsed.success) {
      setError('Enter an IP address or a name, like 100.64.0.5 or host:8787.');
      return;
    }
    if (servers.some((s) => s.address.toLowerCase() === parsed.data.toLowerCase())) {
      setError('That server is already in the list.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (!force) {
        const { reachable } = await api.checkServerAddress(parsed.data);
        if (!reachable) {
          setSilent(true);
          setError('No answer from that address. Check it, and that the host PC is on.');
          return;
        }
      }
      const result = await api.addServer(parsed.data, force);
      onAdded(result.servers, parsed.data);
    } catch {
      setError('Could not add the server. Check the address and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title="Add a server"
      size="sm"
      onClose={onClose}
      footer={
        <>
          {silent && (
            <button
              type="button"
              className="btn btn-secondary-glass btn-sm"
              disabled={busy}
              onClick={() => void add(true)}
            >
              Add anyway
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy || address.trim() === ''}
            onClick={() => void add(false)}
          >
            <CheckIcon />
            {busy ? 'Checking' : 'Check and add'}
          </button>
        </>
      }
    >
      <form
        className="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && address.trim() !== '') void add(false);
        }}
      >
        <label className="grid gap-1 text-sm">
          <span className="font-semibold">Server address</span>
          <span className="text-muted">
            The host PC&apos;s address, for example 100.64.0.5. It is used for calls and for the
            sign-in server.
          </span>
          <input
            className="field"
            value={address}
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="100.x.y.z"
            data-autofocus
            onChange={(event) => {
              setAddress(event.target.value);
              setSilent(false);
              setError(null);
            }}
          />
        </label>
        {error && (
          <p role="alert" className="alert-glass alert-glass-warn p-3 text-sm">
            {error}
          </p>
        )}
      </form>
    </Dialog>
  );
}

/** Settings > Server: tiles for the built-in and added servers (ADR-0021). */
export function ServerSettings({ api }: { api: ServerApi }) {
  const [state, setState] = useState<EnvironmentState | null>(null);
  const [health, setHealth] = useState<Record<string, Health>>({});
  const [error, setError] = useState<string | null>(null);
  const [needsRestart, setNeedsRestart] = useState(false);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<SavedServer | null>(null);
  const alive = useRef(true);

  const checkAll = useCallback(
    (ids: string[]) => {
      setHealth((prev) => ({ ...prev, ...Object.fromEntries(ids.map((id) => [id, 'checking'])) }));
      for (const id of ids) {
        api
          .checkServer(id)
          .then(({ reachable }) => reachable)
          .catch(() => false)
          .then((reachable) => {
            if (alive.current) {
              setHealth((prev) => ({ ...prev, [id]: reachable ? 'online' : 'offline' }));
            }
          });
      }
    },
    [api],
  );

  useEffect(() => {
    alive.current = true;
    api
      .getEnvironmentState()
      .then((next) => {
        if (!alive.current) return;
        setState(next);
        checkAll([BUILTIN_SERVER_ID, ...next.servers.map((s) => s.id)]);
      })
      .catch(() => alive.current && setError('Could not read the server list. Try again.'));
    return () => {
      alive.current = false;
    };
  }, [api, checkAll]);

  if (!state) {
    return error ? (
      <p role="alert" className="alert-glass alert-glass-warn p-3 text-sm">
        {error}
      </p>
    ) : (
      <ServerSettingsSkeleton label="Loading servers" />
    );
  }

  const selectedId = state.selection.serverId;
  const activeId = state.active.serverId;
  const full = state.servers.length >= MAX_SAVED_SERVERS;

  async function choose(serverId: string) {
    if (serverId === selectedId) return;
    setError(null);
    try {
      await api.setEnvironmentSelection({ serverId });
      setState((prev) => (prev ? { ...prev, selection: { serverId } } : prev));
      setNeedsRestart(true);
    } catch {
      setError('Could not save the choice. Try again.');
    }
  }

  async function remove(server: SavedServer) {
    setRemoving(null);
    setError(null);
    try {
      const result = await api.removeServer(server.id);
      setState((prev) =>
        prev ? { ...prev, servers: result.servers, selection: result.selection } : prev,
      );
      if (result.selection.serverId !== activeId) setNeedsRestart(true);
    } catch {
      setError('Could not remove the server. Try again.');
    }
  }

  return (
    <section aria-label="Servers" className="grid gap-3">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-sm text-muted">
          One server is used for calls and sign-in. Pick it here; it applies after a restart.
        </p>
        <IconButton
          label="Check servers again"
          onClick={() => checkAll([BUILTIN_SERVER_ID, ...state.servers.map((s) => s.id)])}
        >
          <RefreshIcon />
        </IconButton>
      </div>
      {error && (
        <p role="alert" className="alert-glass p-3 text-sm">
          {error}
        </p>
      )}
      <div
        role="radiogroup"
        aria-label="Servers"
        className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-2 short:gap-1.5"
      >
        <ServerTile
          name="Built-in server"
          address={host(state.builtin.apiUrl)}
          selected={selectedId === BUILTIN_SERVER_ID}
          running={activeId === BUILTIN_SERVER_ID}
          health={health[BUILTIN_SERVER_ID] ?? 'checking'}
          icon={<ComputerIcon />}
          onSelect={() => void choose(BUILTIN_SERVER_ID)}
        />
        {state.servers.map((server) => (
          <ServerTile
            key={server.id}
            name="Added server"
            address={server.address}
            selected={selectedId === server.id}
            running={activeId === server.id}
            health={health[server.id] ?? 'checking'}
            icon={<CloudIcon />}
            onSelect={() => void choose(server.id)}
            removeLabel={`Remove ${server.address}`}
            onRemove={() => setRemoving(server)}
          />
        ))}
        {state.customAllowed && (
          <button
            type="button"
            disabled={full}
            onClick={() => setAdding(true)}
            className="grid min-h-24 place-items-center content-center gap-1 rounded-card border border-dashed border-line p-3 text-sm font-semibold text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 [&_svg]:size-6"
          >
            <PlusIcon />
            <span>{full ? 'List is full' : 'Add a server'}</span>
          </button>
        )}
      </div>
      {adding && (
        <AddServerDialog
          servers={state.servers}
          api={api}
          onClose={() => setAdding(false)}
          onAdded={(servers, address) => {
            setAdding(false);
            setState((prev) => (prev ? { ...prev, servers } : prev));
            const added = servers.find((s) => s.address === address);
            if (!added) return;
            checkAll([added.id]);
            void choose(added.id); // added to be used: only the restart is left to ask
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title="Remove this server?"
          tone="danger"
          confirmLabel="Yes, remove"
          cancelLabel="Keep it"
          onCancel={() => setRemoving(null)}
          onConfirm={() => void remove(removing)}
        >
          {removing.address} is removed from this PC.
          {removing.id === selectedId && ' The built-in server is used again after a restart.'}
        </ConfirmDialog>
      )}
      {needsRestart && (
        <Dialog
          title="Restart to apply"
          size="sm"
          onClose={() => setNeedsRestart(false)}
          footer={
            <button
              type="button"
              className="btn btn-primary btn-sm"
              data-autofocus
              onClick={() =>
                void api.restartApp().catch(() => setError('Could not restart. Close and open it.'))
              }
            >
              <RefreshIcon />
              Restart now
            </button>
          }
        >
          <p role="status" className="text-sm text-muted">
            Your choice is used the next time HostBridge starts. Restart now to apply it.
          </p>
        </Dialog>
      )}
    </section>
  );
}
