import { displayNameSchema, roomCodeSchema } from '@hostbridge/shared';
import { useState } from 'react';
import { View } from 'react-native';
import { api, ApiFailure } from '../lib/api';
import { ensurePermissions, JoinProblem, type JoinRequest } from '../lib/join';
import { codeForApi, codeInputText } from '../lib/roomCodeInput';
import { useStore } from '../state/store';
import { ErrorText, Field, Glass, GoldButton, IconButton } from '../ui';

/** Join a room by code (works for guests too). The box shows dashes; the API gets none. */
export function JoinRoomCard({
  code,
  onCode,
  onJoin,
}: {
  code: string;
  onCode: (shown: string) => void;
  onJoin: (join: JoinRequest) => void;
}) {
  const store = useStore();
  const [name, setName] = useState(store.guestName);
  const [video, setVideo] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signedIn = store.session !== null;

  async function join() {
    setError(null);
    const parsedCode = roomCodeSchema.safeParse(codeForApi(code));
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
        ? await store.withAuth((u, t) => api.roomToken(u, parsedCode.data, parsedName.data, t))
        : await api.roomToken(apiUrl, parsedCode.data, parsedName.data);
      onJoin({ url: result.url, token: result.token, code: parsedCode.data, video });
    } catch (e) {
      setError(e instanceof ApiFailure || e instanceof JoinProblem ? e.message : 'Could not join.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Glass style={{ padding: 14, gap: 10 }}>
      {!signedIn ? (
        <Field label="Your name" value={name} onChangeText={setName} autoCapitalize="words" />
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Field
            label="Room code"
            value={code}
            onChangeText={(t) => onCode(codeInputText(t))}
            autoCapitalize="characters"
            maxLength={12}
            placeholder="ABC-DEFG-HIJ"
            style={{ letterSpacing: 1.5 }}
          />
        </View>
        <IconButton
          icon={video ? 'videocam' : 'videocam-off'}
          label={video ? 'Join with camera' : 'Join without camera'}
          active={video}
          size={48}
          onPress={() => setVideo((v) => !v)}
        />
      </View>
      <ErrorText>{error}</ErrorText>
      <GoldButton icon="enter" label="Join room" busy={busy} onPress={() => void join()} />
    </Glass>
  );
}
