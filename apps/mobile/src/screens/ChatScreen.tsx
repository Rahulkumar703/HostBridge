import type { Conversation } from '@hostbridge/shared';
import { callTitle, DM_TEXT_MAX } from '@hostbridge/shared';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import {
  buildRows,
  callInviteState,
  lastIncomingId,
  type ChatRow,
  type LocalMessage,
} from '../lib/dm';
import { groupPlaces, type GroupPlace } from '../lib/bubbleGroups';
import type { JoinRequest } from '../lib/join';
import { useCallActions } from '../lib/useCallActions';
import { useDm } from '../state/dm';
import { useStore } from '../state/store';
import { colors, nameColor } from '../theme';
import { Composer } from '../components/Composer';
import { Avatar, ErrorText, Glass, Header, IconButton, Keyboard, Page } from '../ui';

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const Bubble = memo(function Bubble({
  m,
  mine,
  now,
  place,
  peerName,
  peerColor,
  busy,
  onJoin,
  onRetry,
  onCallBack,
}: {
  m: LocalMessage;
  mine: boolean;
  now: number;
  place: GroupPlace;
  peerName: string;
  peerColor: string;
  busy: boolean;
  onJoin: (m: LocalMessage) => void;
  onRetry: (m: LocalMessage) => void;
  onCallBack: (m: LocalMessage) => void;
}) {
  const ink = mine ? colors.accentInk : colors.fg;
  const soft = mine ? 'rgba(26,19,7,0.6)' : colors.muted;
  let content;
  let missed = false;
  if (m.kind === 'call_invite') {
    const video = m.callMedia === 'video';
    const state = callInviteState(m, now);
    const ringing = state === 'ringing';
    const title = callTitle(m.callMedia, state);
    missed = !ringing;
    content = (
      <View
        accessible={!missed}
        accessibilityLabel={`${title}, ${clock(m.createdAt)}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
      >
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: ringing
              ? mine
                ? 'rgba(26,19,7,0.12)'
                : 'rgba(255,255,255,0.1)'
              : 'rgba(255,90,90,0.16)',
          }}
        >
          <Ionicons
            name={video ? 'videocam' : 'call'}
            size={20}
            color={ringing ? ink : colors.danger}
          />
        </View>
        <View style={{ flexShrink: 1 }}>
          <Text style={{ color: ink, fontSize: 16 }}>{title}</Text>
          <Text style={{ color: soft, fontSize: 12 }}>{clock(m.createdAt)}</Text>
        </View>
        {ringing && !mine ? (
          <IconButton
            icon={video ? 'videocam' : 'call'}
            label={`Join the ${video ? 'video' : 'voice'} call`}
            tone={mine ? 'glass' : 'gold'}
            size={38}
            onPress={() => onJoin(m)}
          />
        ) : null}
      </View>
    );
  } else {
    content = <Text style={{ color: ink, fontSize: 16 }}>{m.text}</Text>;
  }
  const meta = (
    <View style={{ flexDirection: 'row', alignSelf: 'flex-end', alignItems: 'center', gap: 4 }}>
      {m.status === 'sending' ? <Ionicons name="time-outline" size={12} color={soft} /> : null}
      {m.status === 'failed' ? (
        <Ionicons name="alert-circle" size={14} color={colors.danger} />
      ) : null}
      <Text style={{ color: soft, fontSize: 11 }}>
        {m.status === 'failed' ? 'Not sent. Tap to retry' : clock(m.createdAt)}
      </Text>
    </View>
  );
  const pad = { paddingHorizontal: 12, paddingVertical: 8, gap: 2 } as const;
  const failed = m.status === 'failed';
  const tail = place.last;
  const label = failed
    ? 'Message not sent. Retry'
    : missed
      ? `Call back, ${m.callMedia === 'video' ? 'missed video call' : 'missed call'}, ${clock(m.createdAt)}`
      : undefined;
  const bubble = (
    <Pressable
      disabled={!failed && !missed ? true : !failed && busy}
      onPress={() => (failed ? onRetry(m) : onCallBack(m))}
      accessibilityRole={failed || missed ? 'button' : undefined}
      accessibilityLabel={label}
      accessibilityState={{ disabled: !failed && missed && busy }}
      style={({ pressed }) => ({
        flexShrink: 1,
        opacity: !failed && missed && busy ? 0.6 : 1,
        transform: [{ scale: pressed ? 0.97 : 1 }],
      })}
    >
      {mine ? (
        <LinearGradient
          colors={['rgba(246,222,168,0.92)', 'rgba(205,160,80,0.82)']}
          style={[{ borderRadius: 18, borderBottomRightRadius: tail ? 4 : 18 }, pad]}
        >
          {content}
          {meta}
        </LinearGradient>
      ) : (
        <Glass style={[{ borderRadius: 18, borderBottomLeftRadius: tail ? 4 : 18 }, pad]}>
          {content}
          {meta}
        </Glass>
      )}
    </Pressable>
  );
  return (
    <View
      style={{
        alignSelf: mine ? 'flex-end' : 'flex-start',
        maxWidth: '88%',
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 6,
        marginTop: place.first ? 6 : 0,
      }}
    >
      {mine ? null : (
        <View style={{ width: 28 }} importantForAccessibility="no-hide-descendants">
          {tail ? <Avatar name={peerName} size={28} color={peerColor} /> : null}
        </View>
      )}
      {bubble}
    </View>
  );
});

/** One conversation: history, composer, and voice/video call buttons. */
export function ChatScreen({
  conversation,
  onBack,
  onJoin,
}: {
  conversation: Conversation;
  onBack: () => void;
  onJoin: (join: JoinRequest) => void;
}) {
  const dm = useDm();
  const store = useStore();
  const calls = useCallActions(onJoin);
  const myId = store.session?.user.id ?? '';
  const id = conversation.id;
  const list = dm.messages[id];
  const [now, setNow] = useState(Date.now());
  const peer = conversation.peer;

  useEffect(() => {
    dm.setActive(id);
    void dm.loadMessages(id);
    return () => dm.setActive(null);
    // dm functions are stable; only the open conversation matters.
  }, [id]);

  // Re-evaluate ringing invitations every few seconds.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, []);

  // Mark the newest incoming message read whenever a new one arrives while the chat is open.
  const incoming = list ? lastIncomingId(list, myId) : null;
  useEffect(() => {
    if (incoming) dm.markRead(id, incoming);
  }, [incoming, id]);

  const rows = useMemo(() => buildRows(list ?? [], new Date(now)), [list, now]);
  const places = useMemo(() => groupPlaces(list ?? []), [list]);
  const peerColor = nameColor(peer.id);

  function send(value: string) {
    dm.send(conversation, value);
  }

  const renderItem = ({ item }: { item: ChatRow }) =>
    item.type === 'date' ? (
      <View
        style={{
          alignSelf: 'center',
          paddingVertical: 4,
          paddingHorizontal: 12,
          borderRadius: 12,
          backgroundColor: 'rgba(255,255,255,0.07)',
          marginVertical: 8,
        }}
      >
        <Text style={{ color: colors.muted, fontSize: 12 }}>{item.label}</Text>
      </View>
    ) : (
      <Bubble
        m={item.message}
        mine={item.message.senderId === myId}
        now={now}
        place={places.get(item.message.id) ?? { first: true, last: true }}
        peerName={peer.displayName}
        peerColor={peerColor}
        busy={calls.busy}
        onCallBack={(m) => void calls.start(id, peer.displayName, m.callMedia ?? 'voice')}
        onJoin={(m) => void calls.joinInvite(m, peer.displayName)}
        onRetry={(m) => dm.retry(conversation, m.clientId)}
      />
    );

  return (
    <Page>
      <Keyboard>
        <Header
          onBack={onBack}
          title={peer.displayName}
          left={<Avatar name={peer.displayName} size={40} color={nameColor(peer.id)} />}
          right={
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <IconButton
                icon="call"
                label="Voice call"
                disabled={calls.busy}
                onPress={() => void calls.start(id, peer.displayName, 'voice')}
              />
              <IconButton
                icon="videocam"
                label="Video call"
                disabled={calls.busy}
                onPress={() => void calls.start(id, peer.displayName, 'video')}
              />
            </View>
          }
        />
        {calls.error ? (
          <View style={{ paddingHorizontal: 16 }}>
            <ErrorText>{calls.error}</ErrorText>
          </View>
        ) : null}
        <FlatList
          inverted
          data={rows}
          keyExtractor={(r) => r.key}
          renderItem={renderItem}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 12 }}
          onEndReached={() => void dm.loadOlder(id)}
          onEndReachedThreshold={0.4}
          ListEmptyComponent={
            list ? (
              <Text
                style={{
                  color: colors.muted,
                  textAlign: 'center',
                  marginTop: 40,
                  // An inverted list flips its children; flip the text back.
                  transform: [{ scaleY: -1 }],
                }}
              >
                No messages yet. Say hello.
              </Text>
            ) : undefined
          }
        />
        <Composer onSend={send} maxLength={DM_TEXT_MAX} />
      </Keyboard>
    </Page>
  );
}
