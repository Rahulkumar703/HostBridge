import { displayNameSchema, roomCodeSchema, type MyRoom } from '@hostbridge/shared';
import { useCallback, useEffect, useState } from 'react';
import { PermissionsAndroid, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { api, ApiFailure } from '../lib/api';
import { useStore } from '../state/store';
import { colors } from '../theme';
import { Avatar, Backdrop, ErrorText, Field, Glass, GlassButton, GoldButton } from '../ui';

export interface JoinRequest {
  url: string;
  token: string;
  code: string;
  video: boolean;
}

async function askPermissions(video: boolean): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const wanted = [
    PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    ...(video ? [PermissionsAndroid.PERMISSIONS.CAMERA] : []),
  ];
  const result = await PermissionsAndroid.requestMultiple(wanted);
  return wanted.every((p) => result[p] === PermissionsAndroid.RESULTS.GRANTED);
}

export function HomeScreen({
  onJoin,
  onServers,
  onSettings,
}: {
  onJoin: (join: JoinRequest) => void;
  onServers: () => void;
  onSettings: () => void;
}) {
  const store = useStore();
  const [code, setCode] = useState('');
  const [name, setName] = useState(store.guestName);
  const [rooms, setRooms] = useState<MyRoom[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signedIn = store.session !== null;

  const loadRooms = useCallback(async () => {
    if (!store.apiUrl || !store.session) return setRooms([]);
    try {
      setRooms(await api.myRooms(store.apiUrl, store.session.accessToken));
    } catch {
      setRooms([]);
    }
  }, [store.apiUrl, store.session]);

  useEffect(() => {
    void loadRooms();
  }, [loadRooms]);

  async function join(rawCode: string, video: boolean) {
    setError(null);
    const parsedCode = roomCodeSchema.safeParse(rawCode.trim().toUpperCase());
    if (!parsedCode.success) return setError('Room codes have 10 letters and numbers.');
    const parsedName = displayNameSchema.safeParse(signedIn ? store.displayName : name);
    if (!parsedName.success) return setError('Enter your name (up to 40 characters).');
    if (!store.apiUrl) return setError('Choose a server first.');
    setBusy(true);
    try {
      if (!(await askPermissions(video))) {
        return setError(
          'Allow the microphone' + (video ? ' and camera' : '') + ' in Android settings.',
        );
      }
      if (!signedIn) store.setGuestName(parsedName.data);
      const result = await api.roomToken(
        store.apiUrl,
        parsedCode.data,
        parsedName.data,
        store.session?.accessToken,
      );
      onJoin({ url: result.url, token: result.token, code: parsedCode.data, video });
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : 'Could not join.');
    } finally {
      setBusy(false);
    }
  }

  async function createRoom() {
    if (!store.apiUrl || !store.session) return;
    setBusy(true);
    setError(null);
    try {
      const room = await api.createRoom(store.apiUrl, store.session.accessToken);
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
        <ScrollView
          contentContainerStyle={{ padding: 20, gap: 16 }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Avatar name={store.displayName || 'H'} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.fg, fontSize: 20, fontWeight: '700' }}>
                {signedIn ? store.displayName : 'Guest'}
              </Text>
              <Pressable onPress={onServers}>
                <Text style={{ color: colors.muted }}>{store.selected?.address} · change</Text>
              </Pressable>
            </View>
            <Pressable onPress={onSettings} hitSlop={10}>
              <Text style={{ color: colors.accent, fontWeight: '600' }}>Settings</Text>
            </Pressable>
          </View>

          <Glass style={{ padding: 18, gap: 14 }}>
            <Text style={{ color: colors.fg, fontSize: 18, fontWeight: '600' }}>Join a room</Text>
            {!signedIn ? (
              <Field label="Your name" value={name} onChangeText={setName} autoCapitalize="words" />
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
                label="Video call"
                busy={busy}
                onPress={() => void join(code, true)}
              />
              <GlassButton
                style={{ flex: 1 }}
                label="Voice call"
                onPress={() => void join(code, false)}
              />
            </View>
          </Glass>

          {signedIn ? (
            <Glass style={{ padding: 18, gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ color: colors.fg, fontSize: 18, fontWeight: '600', flex: 1 }}>
                  Your rooms
                </Text>
                <Pressable onPress={() => void createRoom()} hitSlop={10}>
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
      </SafeAreaView>
    </Backdrop>
  );
}
