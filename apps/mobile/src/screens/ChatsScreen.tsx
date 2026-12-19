import type { AnyConversation } from '@hostbridge/shared';
import Ionicons from '@expo/vector-icons/Ionicons';
import { memo, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { callCardView } from '../lib/callCard';
import { filterConversations } from '../lib/chatSearch';
import { conversationTitle, roomAvatarInitials, senderName } from '../lib/conversations';
import { listTime, unreadLabel } from '../lib/dm';
import { GroupAvatar } from '../components/GroupAvatar';
import { useDm } from '../state/dm';
import { useStore } from '../state/store';
import { colors, nameColor } from '../theme';
import {
  Avatar,
  CountBadge,
  EmptyState,
  GoldButton,
  Header,
  Page,
  IconButton,
  SearchBox,
} from '../ui';

function preview(
  c: AnyConversation,
  myId: string,
): { icon?: 'call' | 'videocam' | 'call-outline'; text: string } {
  const m = c.lastMessage;
  if (!m) return { text: 'Say hello' };
  const mine = m.senderId === myId;
  if (m.kind === 'call_invite') {
    const video = m.callMedia === 'video';
    return { icon: video ? 'videocam' : 'call', text: callCardView(m, '', Date.now()).title };
  }
  // In a room several people talk, so say who.
  const who = mine ? 'You: ' : c.kind === 'room' ? `${senderName(c, m.senderId)}: ` : '';
  return { text: `${who}${m.text ?? ''}` };
}

const Row = memo(function Row({
  c,
  myId,
  onOpen,
}: {
  c: AnyConversation;
  myId: string;
  onOpen: (c: AnyConversation) => void;
}) {
  const p = preview(c, myId);
  const count = unreadLabel(c.unread);
  const title = conversationTitle(c);
  return (
    <Pressable
      onPress={() => onOpen(c)}
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${p.text}${count ? `. ${count} unread` : ''}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        marginHorizontal: 10,
        marginVertical: 2,
        paddingHorizontal: 10,
        paddingVertical: 9,
        borderRadius: 18,
        backgroundColor: pressed ? 'rgba(255,255,255,0.10)' : 'rgba(34,34,42,0.30)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.05)',
      })}
    >
      {c.kind === 'room' ? (
        <GroupAvatar initials={roomAvatarInitials(c)} size={46} />
      ) : (
        <Avatar name={c.peer.displayName} size={46} color={nameColor(c.peer.id)} />
      )}
      <View style={{ flex: 1, gap: 3 }}>
        <Text numberOfLines={1} style={{ color: colors.fg, fontSize: 16, fontWeight: '600' }}>
          {title}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          {p.icon ? <Ionicons name={p.icon} size={14} color={colors.muted} /> : null}
          <Text
            numberOfLines={1}
            style={{ color: c.unread ? colors.fg : colors.muted, fontSize: 13.5, flex: 1 }}
          >
            {p.text}
          </Text>
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6, minWidth: 48 }}>
        <Text style={{ color: c.unread ? colors.accent : colors.muted, fontSize: 12 }}>
          {listTime(c.lastMessageAt, new Date())}
        </Text>
        {count ? (
          <CountBadge count={c.unread} style={{ position: 'relative', top: 0, right: 0 }} />
        ) : (
          <View style={{ height: 20 }} />
        )}
      </View>
    </Pressable>
  );
});

/** The conversation list with a search box over names and message previews. */
export function ChatsScreen({
  onOpen,
  onNew,
}: {
  onOpen: (c: AnyConversation) => void;
  onNew: () => void;
}) {
  const dm = useDm();
  const store = useStore();
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const myId = store.session?.user.id ?? '';

  const rows = useMemo(
    () => filterConversations(dm.conversations, query),
    [dm.conversations, query],
  );

  async function refresh() {
    setRefreshing(true);
    await dm.refresh();
    setRefreshing(false);
  }

  return (
    <Page edges={['top']}>
      <Header title="Chats" />
      <View style={{ paddingHorizontal: 10, paddingBottom: 6 }}>
        <SearchBox value={query} onChangeText={setQuery} placeholder="Search chats" />
      </View>
      {dm.error && dm.conversations.length === 0 ? (
        <EmptyState icon="cloud-offline" title="Cannot load chats" hint={dm.error}>
          <GoldButton label="Try again" icon="refresh" onPress={() => void dm.refresh()} />
        </EmptyState>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(c) => c.id}
          renderItem={({ item }) => <Row c={item} myId={myId} onOpen={onOpen} />}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refresh()}
              tintColor={colors.accent}
              colors={[colors.accent]}
              progressBackgroundColor={colors.surface2}
            />
          }
          contentContainerStyle={{ paddingBottom: 84, flexGrow: 1 }}
          ListEmptyComponent={
            dm.loaded ? (
              <EmptyState
                icon="chatbubbles-outline"
                title={query ? 'No chats match' : 'No chats yet'}
                hint={query ? undefined : 'Tap the pencil to find someone and start a chat.'}
              />
            ) : undefined
          }
        />
      )}
      <View style={{ position: 'absolute', right: 14, bottom: 12 }}>
        <IconButton icon="create" label="New chat" tone="gold" size={56} onPress={onNew} />
      </View>
    </Page>
  );
}
