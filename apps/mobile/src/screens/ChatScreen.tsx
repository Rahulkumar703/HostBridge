import type { Conversation } from '@hostbridge/shared';
import { DM_TEXT_MAX } from '@hostbridge/shared';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  buildRows,
  callInviteState,
  lastIncomingId,
  type ChatRow,
  type LocalMessage,
} from '../lib/dm';
import type { JoinRequest } from '../lib/join';
import { useCallActions } from '../lib/useCallActions';
import { useDm } from '../state/dm';
import { useStore } from '../state/store';
import { colors, nameColor } from '../theme';
import { Avatar, Backdrop, ErrorText, Glass, Header, IconButton, Keyboard } from '../ui';

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

const Bubble = memo(function Bubble({
  m,
  mine,
  now,
  onJoin,
  onRetry,
}: {
  m: LocalMessage;
  mine: boolean;
  now: number;
  onJoin: (m: LocalMessage) => void;
  onRetry: (m: LocalMessage) => void;
}) {
  const ink = mine ? colors.accentInk : colors.fg;
  const soft = mine ? 'rgba(26,19,7,0.6)' : colors.muted;
  let content;
  if (m.kind === 'call_invite') {
    const video = m.callMedia === 'video';
    const ringing = callInviteState(m, now) === 'ringing';
    content = (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Ionicons
          name={ringing ? (video ? 'videocam' : 'call') : 'call-outline'}
          size={22}
          color={ringing ? ink : colors.danger}
        />
        <Text style={{ color: ink, fontSize: 16, flexShrink: 1 }}>
          {ringing ? (video ? 'Video call' : 'Voice call') : 'Missed call'}
        </Text>
        {ringing ? (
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
  return (
    <Pressable
      disabled={m.status !== 'failed'}
      onPress={() => onRetry(m)}
      accessibilityLabel={m.status === 'failed' ? 'Message not sent. Retry' : undefined}
      style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '82%' }}
    >
      {mine ? (
        <LinearGradient
          colors={['rgba(246,222,168,0.92)', 'rgba(205,160,80,0.82)']}
          style={[{ borderRadius: 18, borderBottomRightRadius: 4 }, pad]}
        >
          {content}
          {meta}
        </LinearGradient>
      ) : (
        <Glass style={[{ borderRadius: 18, borderBottomLeftRadius: 4 }, pad]}>
          {content}
          {meta}
        </Glass>
      )}
    </Pressable>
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
  const [text, setText] = useState('');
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

  function send() {
    const value = text.trim();
    if (!value) return;
    dm.send(conversation, value);
    setText('');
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
        onJoin={(m) => void calls.joinInvite(m, peer.displayName)}
        onRetry={(m) => dm.retry(conversation, m.clientId)}
      />
    );

  return (
    <Backdrop>
      <SafeAreaView style={{ flex: 1 }}>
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
            contentContainerStyle={{ padding: 12, gap: 6 }}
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
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 10 }}>
            <Glass style={{ flex: 1, borderRadius: 24 }}>
              <TextInput
                value={text}
                onChangeText={setText}
                placeholder="Message"
                placeholderTextColor="#6d6d78"
                accessibilityLabel="Message"
                multiline
                maxLength={DM_TEXT_MAX}
                style={{
                  color: colors.fg,
                  fontSize: 16,
                  paddingHorizontal: 16,
                  paddingVertical: 10,
                  maxHeight: 120,
                }}
              />
            </Glass>
            <IconButton
              icon="send"
              label="Send"
              tone="gold"
              size={48}
              disabled={!text.trim()}
              onPress={send}
            />
          </View>
        </Keyboard>
      </SafeAreaView>
    </Backdrop>
  );
}
