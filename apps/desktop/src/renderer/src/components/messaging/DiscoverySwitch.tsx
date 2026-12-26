import { useState, useSyncExternalStore } from 'react';
import type { DmStoreApi } from '../../messaging/dmStore';
import { Toggle } from '../ui/Toggle';

/** "Let others find me": whether your name shows up when people search (POST /m/me). */
export function DiscoverySwitch({ store }: { store: DmStoreApi }) {
  const { discoverable } = useSyncExternalStore(store.subscribe, store.getState);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <Toggle
        label="Let others find me"
        description="People can find you by name to send a message. Off: only by your exact email."
        checked={discoverable ?? true}
        disabled={discoverable === null || busy}
        onChange={(next) => {
          setBusy(true);
          setFailed(false);
          store
            .setDiscoverable(next)
            .catch(() => setFailed(true))
            .finally(() => setBusy(false));
        }}
      />
      {failed && (
        <p role="alert" className="pb-2 text-sm text-danger">
          Could not save this. Check your connection, then try again.
        </p>
      )}
    </div>
  );
}
