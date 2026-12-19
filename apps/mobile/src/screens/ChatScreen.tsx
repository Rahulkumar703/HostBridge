import type { AnyConversation } from '@hostbridge/shared';
import { DM_TEXT_MAX, formatCallDuration } from '@hostbridge/shared';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { buildRows, lastIncomingId, type ChatRow, type LocalMessage } from '../lib/dm';
import { callCardView, elapsedSeconds } from '../lib/callCard';
import { conversationTitle, roomAvatarInitials, senderName } from '../lib/conversations';
import { GroupAvatar } from '../components/GroupAvatar';
import { groupPlaces, type GroupPlace } from '../lib/bubbleGroups';
import type { JoinRequest } from '../lib/join';
import { StartFailureNotice } from '../components/StartFailureNotice';
import { useCallActions } from '../lib/useCallActions';
import { useDm } from '../state/dm';
import { useStore } from '../state/store';
import { BUBBLE_MAX, colors, nameColor, radius, space } from '../theme';
import { Composer } from '../components/Composer';
import { bigEmojiStyle } from '../lib/emojiMessage';
import { SubtitleCardView } from '../components/SubtitleCardView';
import { Avatar, Glass, Header, IconButton, Keyboard, Page } from '../ui';

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** Row 2 of an ongoing call card: the time and a live timer. Only mounted rows tick. */
function OngoingSub({ time, since, color }: { time: string; since: number; color: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <Text style={{ color, fontSize: 12 }}>
      {`${time} \u00b7 ${formatCallDuration(elapsedSeconds(since, now))}`}
    </Text>
  );
}

const Bubble = memo(function Bubble({
  m,
  mine,
  now,
  place,
  senderName: name,
  senderColor,
  showName,
  busy,
  onJoin,
  onRetry,
  onCallBack,
}: {
  m: LocalMessage;
  mine: boolean;
  now: number;
  place: GroupPlace;
  /** Who sent it (the other person, or a room member). */
  senderName: string;
  senderColor: string;
  /** Rooms: a small name label above the first bubble of a run. */
  showName: boolean;
  busy: boolean;
  onJoin: (m: LocalMessage) => void;
  onRetry: (m: LocalMessage) => void;
  onCallBack: (m: LocalMessage) => void;
}) {
  const ink = mine ? colors.accentInk : colors.fg;
  const soft = mine ? 'rgba(26,19,7,0.6)' : colors.muted;
  const big =
    m.kind === 'call_invite' || m.kind === 'subtitle' ? null : bigEmojiStyle(m.text ?? '');
  let content;
  let missed = false;
  let joinable = false;
  if (m.kind === 'call_invite') {
    const video = m.callMedia === 'video';
    const card = callCardView(m, clock(m.createdAt), now);
    const title = card.title;
    missed = card.state === 'missed';
    joinable = (card.state === 'ringing' && !mine) || card.state === 'ongoing';
    content = (
      <View
        accessible={!missed}
        accessibilityLabel={`${title}, ${card.subtitle}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
      >
        <View
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: !missed
              ? mine
                ? 'rgba(26,19,7,0.12)'
                : 'rgba(255,255,255,0.1)'
              : 'rgba(255,90,90,0.16)',
          }}
        >
          <Ionicons
            name={video ? 'videocam' : 'call'}
            size={20}
            color={missed ? colors.danger : ink}
          />
        </View>
        <View style={{ flexShrink: 1 }}>
          <Text style={{ color: ink, fontSize: 16 }}>{title}</Text>
          {card.ongoingSince !== null ? (
            <OngoingSub time={clock(m.createdAt)} since={card.ongoingSince} color={soft} />
          ) : (
            <Text style={{ color: soft, fontSize: 12 }}>{card.subtitle}</Text>
          )}
        </View>
        {joinable ? (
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
  } else if (m.kind === 'subtitle' && m.subtitle) {
    content = (
      <SubtitleCardView card={m.subtitle} time={clock(m.createdAt)} ink={ink} soft={soft} />
    );
  } else {
    content = <Text style={{ color: ink, fontSize: 16, ...(big ?? {}) }}>{m.text}</Text>;
  }
  const meta =
    m.kind === 'call_invite' ? null : (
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
      {big ? (
        <View style={pad} accessibilityLabel={m.text ?? undefined}>
          {content}
          {meta}
        </View>
      ) : mine ? (
        <LinearGradient
          colors={['rgba(246,222,168,0.92)', 'rgba(205,160,80,0.82)']}
          style={[
            { borderRadius: radius.bubble, borderBottomRightRadius: tail ? 4 : radius.bubble },
            pad,
          ]}
        >
          {content}
          {meta}
        </LinearGradient>
      ) : (
        <Glass
          blur={false}
          style={[
            { borderRadius: radius.bubble, borderBottomLeftRadius: tail ? 4 : radius.bubble },
            pad,
          ]}
        >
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
        maxWidth: BUBBLE_MAX,
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 6,
        marginTop: place.first ? space.sm : 2,
      }}
    >
      {mine ? null : (
        <View style={{ width: 28 }} importantForAccessibility="no-hide-descendants">
          {tail ? <Avatar name={name} size={28} color={senderColor} /> : null}
        </View>
      )}
      <View style={{ flexShrink: 1 }}>
        {showName ? (
          <Text
            numberOfLines={1}
            style={{ color: senderColor, fontSize: 12, fontWeight: '700', marginLeft: 6 }}
          >
            {name}
          </Text>
        ) : null}
        {bubble}
      </View>
    </View>
  );
});

/** One conversation: history, composer, and voice/video call buttons. */
export function ChatScreen({
  conversation: opened,
  onBack,
  onJoin,
  onManageRooms,
}: {
  conversation: AnyConversation;
  onBack: () => void;
  onJoin: (join: JoinRequest) => void;
  /** Leaves the chat for Home, where the open rooms can be ended. */
  onManageRooms: () => void;
}) {
  const dm = useDm();
  const store = useStore();
  const calls = useCallActions(onJoin);
  const myId = store.session?.user.id ?? '';
  const id = opened.id;
  // The list holds the newest copy (new member count, closed room); the opened one is a fallback.
  const conversation = dm.conversations.find((c) => c.id === id) ?? opened;
  const room = conversation.kind === 'room' ? conversation : null;
  const title = conversationTitle(conversation);
  const list = dm.messages[id];
  const [now, setNow] = useState(Date.now());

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
          backgroundColor: 'rgba(255,255,255,0.08)',
          borderWidth: 1,
          borderColor: colors.glassBorder,
          marginVertical: space.sm,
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
        senderName={senderName(conversation, item.message.senderId)}
        senderColor={nameColor(item.message.senderId)}
        showName={
          room !== null &&
          item.message.senderId !== myId &&
          (places.get(item.message.id)?.first ?? true)
        }
        busy={calls.busy}
        onCallBack={(m) =>
          room
            ? void calls.joinCode(room.code, title, m.callMedia ?? 'voice')
            : void calls.start(id, title, m.callMedia ?? 'voice')
        }
        onJoin={(m) =>
          room
            ? void calls.joinCode(room.code, title, m.callMedia ?? 'voice')
            : void calls.joinInvite(m, title)
        }
        onRetry={(m) => dm.retry(conversation, m.clientId)}
      />
    );

  return (
    <Page edges={['top']}>
      <Keyboard safeBottom>
        <Header
          onBack={onBack}
          title={title}
          left={
            room ? (
              <GroupAvatar initials={roomAvatarInitials(room)} size={40} />
            ) : (
              <Avatar
                name={title}
                size={40}
                color={nameColor(conversation.kind === 'direct' ? conversation.peer.id : id)}
              />
            )
          }
          right={
            room ? (
              room.closed ? null : (
                <IconButton
                  icon="call"
                  label="Join call"
                  tone="gold"
                  disabled={calls.busy}
                  onPress={() => void calls.joinCode(room.code, title, 'voice')}
                />
              )
            ) : (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <IconButton
                  icon="call"
                  label="Voice call"
                  disabled={calls.busy}
                  onPress={() => void calls.start(id, title, 'voice')}
                />
                <IconButton
                  icon="videocam"
                  label="Video call"
                  disabled={calls.busy}
                  onPress={() => void calls.start(id, title, 'video')}
                />
              </View>
            )
          }
        />
        {calls.error ? (
          <View style={{ paddingHorizontal: space.gutter + 4 }}>
            <StartFailureNotice
              failure={calls.failure}
              onManageRooms={() => {
                calls.clearError();
                onManageRooms();
              }}
            />
          </View>
        ) : null}
        <FlatList
          inverted
          data={rows}
          keyExtractor={(r) => r.key}
          renderItem={renderItem}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: space.gutter, paddingVertical: space.sm }}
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
