import { callTitle } from '@hostbridge/shared';
import { useEffect, useMemo, useState } from 'react';
import { Text, Vibration, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { pickIncomingCall, RING_VIBRATION } from '../lib/incomingCall';
import type { JoinRequest } from '../lib/join';
import { StartFailureNotice } from './StartFailureNotice';
import { useCallActions } from '../lib/useCallActions';
import { useDmOptional } from '../state/dm';
import { useStore } from '../state/store';
import { colors, nameColor } from '../theme';
import { Avatar, Backdrop, GlassButton } from '../ui';

/**
 * Full-screen ringing UI for a call_invite from the other person (in-app only: there is no push
 * service, see docs/development/MOBILE.md). Render it once above everything:
 * `<IncomingCall suppress={inCall} onJoin={setJoin} />`.
 */
export function IncomingCall({
  onJoin,
  onManageRooms,
  suppress,
}: {
  onJoin: (join: JoinRequest) => void;
  /** Opens Home (open rooms with End buttons). */
  onManageRooms: () => void;
  suppress?: boolean;
}) {
  const store = useStore();
  const dm = useDmOptional();
  const [handled, setHandled] = useState<ReadonlySet<string>>(new Set());
  const [now, setNow] = useState(() => Date.now());
  const myId = store.session?.user.id ?? '';
  const conversations = dm?.conversations;
  const messages = dm?.messages;

  const incoming = useMemo(
    () =>
      suppress || !conversations || !messages
        ? null
        : pickIncomingCall(conversations, messages, now, myId, handled),
    [suppress, conversations, messages, now, myId, handled],
  );
  const id = incoming?.message.id;
  const endsAt = incoming?.endsAt;

  // Re-evaluate when new data arrives and exactly when the ring runs out (60 s).
  useEffect(() => {
    setNow(Date.now());
  }, [conversations, messages]);
  useEffect(() => {
    if (endsAt === undefined) return;
    const t = setTimeout(() => setNow(Date.now()), Math.max(0, endsAt - Date.now()) + 50);
    return () => clearTimeout(t);
  }, [id, endsAt]);
  useEffect(() => {
    if (!id) return;
    Vibration.vibrate([...RING_VIBRATION], true);
    return () => Vibration.cancel();
  }, [id]);

  // Marked handled only once the join worked, so a failed accept can be retried.
  const actions = useCallActions((join) => {
    if (id) setHandled((h) => new Set(h).add(id));
    onJoin(join);
  });

  if (!incoming) return null;
  const { message, callerName } = incoming;
  const done = () => setHandled((h) => new Set(h).add(message.id));
  return (
    <View
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 1000 }}
      accessibilityViewIsModal
    >
      <Backdrop>
        <SafeAreaView
          style={{ flex: 1, alignItems: 'center', justifyContent: 'space-around', padding: 24 }}
        >
          <View style={{ alignItems: 'center', gap: 14 }}>
            <Avatar name={callerName} size={120} color={nameColor(message.senderId)} />
            <Text style={{ color: colors.fg, fontSize: 28, fontWeight: '700' }}>{callerName}</Text>
            <Text style={{ color: colors.muted, fontSize: 16 }}>
              {`Incoming ${callTitle(message.callMedia, 'ringing').toLowerCase()}`}
            </Text>
            <StartFailureNotice
              failure={actions.failure}
              onManageRooms={() => {
                actions.clearError();
                done();
                onManageRooms();
              }}
            />
          </View>
          <View style={{ flexDirection: 'row', gap: 16, width: '100%' }}>
            <GlassButton
              icon="close"
              label="Decline"
              danger
              style={{ flex: 1 }}
              onPress={() => {
                actions.clearError();
                done();
              }}
            />
            <GlassButton
              icon="call"
              label="Accept"
              disabled={actions.busy}
              style={{ flex: 1 }}
              onPress={() => {
                void actions.joinInvite(message, callerName);
              }}
            />
          </View>
        </SafeAreaView>
      </Backdrop>
    </View>
  );
}
