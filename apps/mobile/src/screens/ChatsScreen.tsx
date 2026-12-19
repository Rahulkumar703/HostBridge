import type { Conversation } from '@hostbridge/shared';
import Ionicons from '@expo/vector-icons/Ionicons';
import { memo, useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { callInviteState, listTime, unreadLabel } from '../lib/dm';
import { useDm } from '../state/dm';
import { useStore } from '../state/store';
import { colors, nameColor } from '../theme';
import {
  Avatar,
  Backdrop,
  CountBadge,
  EmptyState,
  GoldButton,
  Header,
  IconButton,
  SearchBox,
} from '../ui';

function preview(
  c: Conversation,
  myId: string,
): { icon?: 'call' | 'videocam' | 'call-outline'; text: string } {
  const m = c.lastMessage;
  if (!m) return { text: 'Say hello' };
  const mine = m.senderId === myId;
  if (m.kind === 'call_invite') {
    const video = m.callMedia === 'video';
    const missed = !mine && callInviteState(m, Date.now()) === 'missed';
    return {
      icon: video ? 'videocam' : 'call',
      text: missed ? 'Missed call' : video ? 'Video call' : 'Voice call',
    };
  }
  return { text: `${mine ? 'You: ' : ''}${m.text ?? ''}` };
}

const Row = memo(function Row({
  c,
  myId,
  onOpen,
}: {
  c: Conversation;
  myId: string;
  onOpen: (c: Conversation) => void;
}) {
  const p = preview(c, myId);
  const count = unreadLabel(c.unread);
  return (
    <Pressable
      onPress={() => onOpen(c)}
      accessibilityRole="button"
      accessibilityLabel={`${c.peer.displayName}. ${p.text}${count ? `. ${count} unread` : ''}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        paddingHorizontal: 16,
        paddingVertical: 12,
        backgroundColor: pressed ? 'rgba(255,255,255,0.05)' : 'transparent',
      })}
    >
      <Avatar name={c.peer.displayName} size={52} color={nameColor(c.peer.id)} />
      <View style={{ flex: 1, gap: 3 }}>
        <Text numberOfLines={1} style={{ color: colors.fg, fontSize: 17, fontWeight: '600' }}>
          {c.peer.displayName}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          {p.icon ? <Ionicons name={p.icon} size={14} color={colors.muted} /> : null}
          <Text
            numberOfLines={1}
            style={{ color: c.unread ? colors.fg : colors.muted, fontSize: 14, flex: 1 }}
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

/** The conversation list: the home of the app. */
export function ChatsScreen({
  onOpen,
  onNew,
}: {
  onOpen: (c: Conversation) => void;
  onNew: () => void;
}) {
  const dm = useDm();
  const store = useStore();
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const myId = store.session?.user.id ?? '';

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? dm.conversations.filter((c) => c.peer.displayName.toLowerCase().includes(q))
      : dm.conversations;
  }, [dm.conversations, query]);

  async function refresh() {
    setRefreshing(true);
    await dm.refresh();
    setRefreshing(false);
  }

  return (
    <Backdrop>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <Header
          title="Chats"
          right={
            <IconButton
              icon={searching ? 'close' : 'search'}
              label={searching ? 'Close search' : 'Search chats'}
              tone="plain"
              onPress={() => {
                setSearching((s) => !s);
                setQuery('');
              }}
            />
          }
        />
        {searching ? (
          <View style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
            <SearchBox value={query} onChangeText={setQuery} placeholder="Search chats" autoFocus />
          </View>
        ) : null}
        {dm.error && dm.conversations.length === 0 ? (
          <EmptyState icon="cloud-offline" title="Cannot load chats" hint={dm.error}>
            <GoldButton label="Try again" icon="refresh" onPress={() => void dm.refresh()} />
          </EmptyState>
        ) : (
          <FlatList
            data={rows}
            keyExtractor={(c) => c.id}
            renderItem={({ item }) => <Row c={item} myId={myId} onOpen={onOpen} />}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => void refresh()}
                tintColor={colors.accent}
                colors={[colors.accent]}
                progressBackgroundColor={colors.surface2}
              />
            }
            contentContainerStyle={{ paddingBottom: 96, flexGrow: 1 }}
            ListEmptyComponent={
              dm.loaded ? (
                <EmptyState
                  icon="chatbubbles-outline"
                  title={query ? 'No chats match' : 'No chats yet'}
                  hint={query ? undefined : 'Find someone in People to start a conversation.'}
                >
                  {query ? null : <GoldButton icon="people" label="Find people" onPress={onNew} />}
                </EmptyState>
              ) : undefined
            }
          />
        )}
        <View style={{ position: 'absolute', right: 20, bottom: 20 }}>
          <IconButton icon="create" label="New chat" tone="gold" size={60} onPress={onNew} />
        </View>
      </SafeAreaView>
    </Backdrop>
  );
}
