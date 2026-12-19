import { displayNameSchema, roomCodeSchema, type MyRoom } from '@hostbridge/shared';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, ApiFailure } from '../lib/api';
import { ensurePermissions, JoinProblem, type JoinRequest } from '../lib/join';
import { useStore } from '../state/store';
import { colors } from '../theme';
import {
  Backdrop,
  ErrorText,
  Field,
  Glass,
  GoldButton,
  GlassButton,
  Header,
  Keyboard,
} from '../ui';

/** Join a call with a room code (works for guests too) and keep your own rooms. */
export function JoinCodeScreen({
  onJoin,
  onBack,
}: {
  onJoin: (join: JoinRequest) => void;
  onBack: () => void;
}) {
  const store = useStore();
  const [code, setCode] = useState('');
  const [name, setName] = useState(store.guestName);
  const [rooms, setRooms] = useState<MyRoom[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signedIn = store.session !== null;
  const { withAuth } = store;

  const loadRooms = useCallback(async () => {
    if (!signedIn) return setRooms([]);
    try {
      setRooms(await withAuth((u, t) => api.myRooms(u, t)));
    } catch {
      setRooms([]);
    }
  }, [signedIn, withAuth]);

  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

  async function join(video: boolean) {
    setError(null);
    const parsedCode = roomCodeSchema.safeParse(code.trim().toUpperCase());
    if (!parsedCode.success) return setError('Room codes have 10 letters and numbers.');
    const parsedName = displayNameSchema.safeParse(signedIn ? store.displayName : name);
    if (!parsedName.success) return setError('Enter your name (up to 40 characters).');
    if (!store.apiUrl) return setError('Choose a server first.');
    setBusy(true);
    try {
      await ensurePermissions(video);
      if (!signedIn) store.setGuestName(parsedName.data);
      const apiUrl = store.apiUrl;
      const result = signedIn
        ? await withAuth((u, t) => api.roomToken(u, parsedCode.data, parsedName.data, t))
        : await api.roomToken(apiUrl, parsedCode.data, parsedName.data);
      onJoin({ url: result.url, token: result.token, code: parsedCode.data, video });
    } catch (e) {
      setError(e instanceof ApiFailure || e instanceof JoinProblem ? e.message : 'Could not join.');
    } finally {
      setBusy(false);
    }
  }

  async function createRoom() {
    setBusy(true);
    setError(null);
    try {
      const room = await withAuth((u, t) => api.createRoom(u, t));
      setRooms((list) => [
        { code: room.code, expiresAt: room.expiresAt, createdAt: new Date().toISOString() },
        ...list,
      ]);
      setCode(room.code);
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : 'Could not create a room.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Backdrop>
      <SafeAreaView style={{ flex: 1 }}>
        <Keyboard>
          <Header title="Join with a code" onBack={onBack} />
          <ScrollView
            contentContainerStyle={{ padding: 20, gap: 16 }}
            keyboardShouldPersistTaps="handled"
          >
            <Glass style={{ padding: 18, gap: 14 }}>
              {!signedIn ? (
                <Field
                  label="Your name"
                  value={name}
                  onChangeText={setName}
                  autoCapitalize="words"
                />
              ) : null}
              <Field
                label="Room code"
                value={code}
                onChangeText={(t) => setCode(t.toUpperCase())}
                autoCapitalize="characters"
                maxLength={10}
                placeholder="10 characters"
              />
              <ErrorText>{error}</ErrorText>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <GoldButton
                  style={{ flex: 1 }}
                  icon="videocam"
                  label="Video"
                  busy={busy}
                  onPress={() => void join(true)}
                />
                <GlassButton
                  style={{ flex: 1 }}
                  icon="call"
                  label="Voice"
                  onPress={() => void join(false)}
                />
              </View>
            </Glass>

            {signedIn ? (
              <Glass style={{ padding: 18, gap: 12 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Text style={{ color: colors.fg, fontSize: 18, fontWeight: '600', flex: 1 }}>
                    Your rooms
                  </Text>
                  <Pressable
                    onPress={() => void createRoom()}
                    hitSlop={10}
                    accessibilityRole="button"
                  >
                    <Text style={{ color: colors.accent, fontWeight: '600' }}>+ New room</Text>
                  </Pressable>
                </View>
                {rooms.length === 0 ? (
                  <Text style={{ color: colors.muted }}>
                    No open rooms. Create one to share its code.
                  </Text>
                ) : (
                  rooms.map((r) => (
                    <Pressable key={r.code} onPress={() => setCode(r.code)}>
                      <Text style={{ color: colors.fg, fontSize: 16, letterSpacing: 1.5 }}>
                        {r.code}
                      </Text>
                    </Pressable>
                  ))
                )}
              </Glass>
            ) : null}
          </ScrollView>
        </Keyboard>
      </SafeAreaView>
    </Backdrop>
  );
}
