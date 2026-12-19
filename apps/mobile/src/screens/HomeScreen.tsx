import { formatRoomCode, type MyRoom } from '@hostbridge/shared';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { JoinRoomCard } from '../components/JoinRoomCard';
import { api, ApiFailure } from '../lib/api';
import type { JoinRequest } from '../lib/join';
import { useStore } from '../state/store';
import { colors } from '../theme';
import { ErrorText, Glass, GoldButton, Header, Keyboard, MenuRow, Page } from '../ui';

/** Home: create a room, join a room by code, and your open rooms. Nothing else. */
export function HomeScreen({ onJoin }: { onJoin: (join: JoinRequest) => void }) {
  const { withAuth } = useStore();
  const [code, setCode] = useState('');
  const [rooms, setRooms] = useState<MyRoom[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRooms = useCallback(async () => {
    try {
      setRooms(await withAuth((u, t) => api.myRooms(u, t)));
    } catch {
      setRooms([]);
    }
  }, [withAuth]);

  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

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
        </ScrollView>
      </Keyboard>
    </Page>
  );
}
