import type { AuthUser } from '@hostbridge/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api, ApiFailure } from '../lib/api';
import { getItem, removeItem, setItem } from '../lib/storage';
import { addServer, apiUrlFor, parseSavedServers, type SavedServer } from '../lib/servers';

const K_SERVERS = 'hb.servers';
const K_SELECTED = 'hb.selected';
const K_ONBOARDED = 'hb.onboarded';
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
  onboarded: boolean;
  finishOnboarding(): void;
  /** Run an API call with the access token; on 401 refresh once, then sign out. */
  withAuth<T>(run: (apiUrl: string, accessToken: string) => Promise<T>): Promise<T>;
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
  const [onboarded, setOnboarded] = useState(true);
  const sessionRef = useRef<Session | null>(null);
  const refreshing = useRef<Promise<Session | null> | null>(null);
  sessionRef.current = session;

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
      setOnboarded((await getItem(K_ONBOARDED)) === '1');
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

  // One refresh at a time: refresh tokens rotate, so two parallel refreshes would break each other.
  const refreshSession = useCallback(async (): Promise<Session | null> => {
    if (!selected || !apiUrl) return null;
    refreshing.current ??= (async () => {
      try {
        const token = await getItem(refreshKey(selected.id));
        if (!token) return null;
        const auth = await api.refresh(apiUrl, token);
        await setItem(refreshKey(selected.id), auth.refreshToken);
        const next = { user: auth.user, accessToken: auth.accessToken };
        setSession(next);
        return next;
      } catch (error) {
        if (error instanceof ApiFailure && error.code === 'unauthorized') {
          await removeItem(refreshKey(selected.id));
        }
        return null;
      } finally {
        refreshing.current = null;
      }
    })();
    return refreshing.current;
  }, [selected, apiUrl]);

  const withAuth = useCallback(
    async <T,>(run: (url: string, token: string) => Promise<T>): Promise<T> => {
      const current = sessionRef.current;
      if (!apiUrl || !current) throw new ApiFailure('unauthorized', 'Sign in required.', 401);
      try {
        return await run(apiUrl, current.accessToken);
      } catch (error) {
        if (!(error instanceof ApiFailure) || error.status !== 401) throw error;
        const next = await refreshSession();
        if (!next) {
          setSession(null);
          throw error;
        }
        return run(apiUrl, next.accessToken);
      }
    },
    [apiUrl, refreshSession],
  );

  const value = useMemo<Store>(
    () => ({
      ready,
      servers,
      selected,
      apiUrl,
      session,
      guestName,
      onboarded,
      finishOnboarding: () => {
        setOnboarded(true);
        void setItem(K_ONBOARDED, '1');
      },
      withAuth,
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
    [
      ready,
      servers,
      selected,
      apiUrl,
      session,
      guestName,
      onboarded,
      withAuth,
      add,
      remove,
      select,
      finish,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
