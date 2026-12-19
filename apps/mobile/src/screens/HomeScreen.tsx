import { formatRoomCode, type MyRoom, type RecentRoom } from '@hostbridge/shared';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { JoinRoomCard } from '../components/JoinRoomCard';
import { api, ApiFailure } from '../lib/api';
import { dm } from '../lib/messaging';
import { recentRoomView, removeRecentRoom, sortRecentRooms } from '../lib/recentRooms';
import { useCallActions } from '../lib/useCallActions';
import type { JoinRequest } from '../lib/join';
import { useStore } from '../state/store';
import { colors } from '../theme';
import { ErrorText, Glass, GoldButton, Header, IconButton, Keyboard, MenuRow, Page } from '../ui';

/** Home: create a room, join a room by code, and your open rooms. Nothing else. */
export function HomeScreen({ onJoin }: { onJoin: (join: JoinRequest) => void }) {
  const { withAuth } = useStore();
  const [code, setCode] = useState('');
  const [rooms, setRooms] = useState<MyRoom[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentRoom[]>([]);
  const calls = useCallActions(onJoin);

  const loadRecent = useCallback(async () => {
    try {
      setRecent(sortRecentRooms(await withAuth((u, t) => dm.recentRooms(u, t))));
    } catch {
      setRecent([]);
    }
  }, [withAuth]);

  async function forget(code: string) {
    const before = recent;
    setRecent((list) => removeRecentRoom(list, code));
    try {
      await withAuth((u, t) => dm.removeRecentRoom(u, t, code));
    } catch {
      setRecent(before);
      setError('Could not remove the room. Try again.');
    }
  }

  const loadRooms = useCallback(async () => {
    try {
      setRooms(await withAuth((u, t) => api.myRooms(u, t)));
    } catch {
      setRooms([]);
    }
  }, [withAuth]);

  useEffect(() => {
    void loadRooms();
    void loadRecent();
  }, [loadRooms, loadRecent]);

  async function createRoom() {
    setBusy(true);
    setError(null);
    try {
      const room = await withAuth((u, t) => api.createRoom(u, t));
      setRooms((list) => [
        { code: room.code, expiresAt: room.expiresAt, createdAt: new Date().toISOString() },
        ...list,
      ]);
      setCode(formatRoomCode(room.code));
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : 'Could not create a room.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page edges={['top']}>
      <Keyboard>
        <Header title="Home" />
        <ScrollView
          contentContainerStyle={{ padding: 12, gap: 12, paddingBottom: 16 }}
          keyboardShouldPersistTaps="handled"
        >
          <GoldButton
            icon="add-circle"
            label="Create room"
            busy={busy}
            onPress={() => void createRoom()}
          />
          <ErrorText>{error}</ErrorText>
          <JoinRoomCard code={code} onCode={setCode} onJoin={onJoin} />
          <Text style={{ color: colors.muted, fontSize: 13, marginLeft: 6 }}>Your open rooms</Text>
          {rooms.length === 0 ? (
            <Text style={{ color: colors.muted, marginLeft: 6 }}>
              No open rooms. Create one to share its code.
            </Text>
          ) : (
            <Glass blur={false} style={{ borderRadius: 18 }}>
              <View>
                {rooms.map((r) => (
                  <MenuRow
                    key={r.code}
                    icon="link"
                    title={formatRoomCode(r.code)}
                    sub="Tap to fill the code"
                    onPress={() => setCode(formatRoomCode(r.code))}
                  />
                ))}
              </View>
            </Glass>
          )}
          <Text style={{ color: colors.muted, fontSize: 13, marginLeft: 6 }}>Recent rooms</Text>
          {recent.length === 0 ? (
            <Text style={{ color: colors.muted, marginLeft: 6 }}>
              Rooms you join with a code show up here.
            </Text>
          ) : (
            <Glass blur={false} style={{ borderRadius: 18 }}>
              <View>
                {recent.map((r) => {
                  const v = recentRoomView(r, new Date());
                  return (
                    <View
                      key={r.code}
                      style={{ opacity: v.ended ? 0.5 : 1 }}
                      accessibilityLabel={v.ended ? `${v.title}. Ended` : undefined}
                    >
                      <MenuRow
                        icon="time-outline"
                        title={v.title}
                        sub={v.sub}
                        right={
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            {v.joinable ? (
                              <IconButton
                                icon="enter"
                                label={`Join room ${v.title}`}
                                tone="gold"
                                size={38}
                                disabled={calls.busy}
                                onPress={() => void calls.joinCode(v.code, undefined, 'voice')}
                              />
                            ) : null}
                            <IconButton
                              icon="close"
                              label={`Remove room ${v.title} from recent rooms`}
                              size={38}
                              onPress={() => void forget(v.code)}
                            />
                          </View>
                        }
                      />
                    </View>
                  );
                })}
              </View>
            </Glass>
          )}
          <ErrorText>{calls.error}</ErrorText>
        </ScrollView>
      </Keyboard>
    </Page>
  );
}
