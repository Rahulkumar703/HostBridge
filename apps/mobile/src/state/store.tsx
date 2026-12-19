import type { AuthUser } from '@hostbridge/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, ApiFailure } from '../lib/api';
import { getItem, removeItem, setItem } from '../lib/storage';
import { addServer, apiUrlFor, parseSavedServers, type SavedServer } from '../lib/servers';

const K_SERVERS = 'hb.servers';
const K_SELECTED = 'hb.selected';
const refreshKey = (serverId: string) => `hb.rt.${serverId}`;

interface Session {
  user: AuthUser;
  accessToken: string;
}

interface Store {
  ready: boolean;
  servers: SavedServer[];
  selected: SavedServer | null;
  apiUrl: string | null;
  session: Session | null;
  guestName: string;
  displayName: string;
  add(address: string): Promise<'ok' | 'invalid' | 'duplicate' | 'full'>;
  remove(id: string): Promise<void>;
  select(id: string): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  register(email: string, password: string, name: string): Promise<void>;
  signOut(): Promise<void>;
  setGuestName(name: string): void;
}

const Ctx = createContext<Store | null>(null);

export function useStore(): Store {
  const value = useContext(Ctx);
  if (!value) throw new Error('StoreProvider missing');
  return value;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [servers, setServers] = useState<SavedServer[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [guestName, setGuestNameState] = useState('');

  const selected = servers.find((s) => s.id === selectedId) ?? null;
  const apiUrl = selected ? apiUrlFor(selected.address) : null;

  // Restore the signed-in account of a server from its stored refresh token.
  const restore = useCallback(async (server: SavedServer | null) => {
    setSession(null);
    if (!server) return;
    const url = apiUrlFor(server.address);
    const token = await getItem(refreshKey(server.id));
    if (!url || !token) return;
    try {
      const auth = await api.refresh(url, token);
      await setItem(refreshKey(server.id), auth.refreshToken);
      setSession({ user: auth.user, accessToken: auth.accessToken });
    } catch (error) {
      // A refused token is gone for good; a network error keeps it for the next start.
      if (error instanceof ApiFailure && error.code === 'unauthorized') {
        await removeItem(refreshKey(server.id));
      }
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const list = parseSavedServers(await getItem(K_SERVERS));
      const id = await getItem(K_SELECTED);
      const current = list.find((s) => s.id === id) ?? null;
      setServers(list);
      setSelectedId(current?.id ?? null);
      setGuestNameState((await getItem('hb.guest')) ?? '');
      setReady(true);
      void restore(current);
    })();
  }, [restore]);

  const select = useCallback(
    async (id: string) => {
      const server = servers.find((s) => s.id === id) ?? null;
      setSelectedId(server?.id ?? null);
      if (server) await setItem(K_SELECTED, server.id);
      await restore(server);
    },
    [servers, restore],
  );

  const add = useCallback(
    async (address: string) => {
      const result = addServer(servers, address);
      if (!result.ok) return result.reason;
      setServers(result.servers);
      await setItem(K_SERVERS, JSON.stringify(result.servers));
      setSelectedId(result.added.id);
      await setItem(K_SELECTED, result.added.id);
      setSession(null);
      return 'ok' as const;
    },
    [servers],
  );

  const remove = useCallback(
    async (id: string) => {
      const list = servers.filter((s) => s.id !== id);
      setServers(list);
      await setItem(K_SERVERS, JSON.stringify(list));
      await removeItem(refreshKey(id));
      if (selectedId === id) {
        setSelectedId(null);
        setSession(null);
        await removeItem(K_SELECTED);
      }
    },
    [servers, selectedId],
  );

  const finish = useCallback(
    async (auth: Awaited<ReturnType<typeof api.login>>) => {
      if (selected) await setItem(refreshKey(selected.id), auth.refreshToken);
      setSession({ user: auth.user, accessToken: auth.accessToken });
    },
    [selected],
  );

  const value = useMemo<Store>(
    () => ({
      ready,
      servers,
      selected,
      apiUrl,
      session,
      guestName,
      displayName: session?.user.displayName ?? guestName,
      add,
      remove,
      select,
      signIn: async (email, password) => {
        if (!apiUrl) throw new ApiFailure('network', 'Choose a server first.');
        await finish(await api.login(apiUrl, email, password));
      },
      register: async (email, password, name) => {
        if (!apiUrl) throw new ApiFailure('network', 'Choose a server first.');
        await finish(await api.register(apiUrl, email, password, name));
      },
      signOut: async () => {
        if (selected && apiUrl) {
          const token = await getItem(refreshKey(selected.id));
          if (token) await api.logout(apiUrl, token).catch(() => undefined);
          await removeItem(refreshKey(selected.id));
        }
        setSession(null);
      },
      setGuestName: (name) => {
        setGuestNameState(name);
        void setItem('hb.guest', name);
      },
    }),
    [ready, servers, selected, apiUrl, session, guestName, add, remove, select, finish],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
