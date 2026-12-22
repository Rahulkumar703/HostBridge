import type { AnyConversation } from '@hostbridge/shared';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { DmPeer } from '@hostbridge/shared';
import { memo, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { ApiFailure } from '../lib/api';
import { dm as dmApi } from '../lib/messaging';
import { callCardView } from '../lib/callCard';
import { subtitlePreviewText } from '../lib/subtitles';
import { filterConversations, knownPeerIds, newPeople } from '../lib/chatSearch';
import { conversationTitle, roomAvatarInitials, senderName } from '../lib/conversations';
import { SEARCH_DEBOUNCE_MS, listTime, searchQuery, unreadLabel } from '../lib/dm';
import { GroupAvatar } from '../components/GroupAvatar';
import { useDm } from '../state/dm';
import { useStore } from '../state/store';
import { colors } from '../theme';
import {
  Avatar,
  CountBadge,
  EmptyState,
  ErrorText,
  GoldButton,
  Header,
  Keyboard,
  Page,
  SearchBox,
} from '../ui';

function preview(
  c: AnyConversation,
  myId: string,
): { icon?: 'call' | 'videocam' | 'call-outline' | 'chatbox-ellipses-outline'; text: string } {
  const m = c.lastMessage;
  if (!m) return { text: 'No messages yet' };
  const mine = m.senderId === myId;
  if (m.kind === 'call_invite') {
    const video = m.callMedia === 'video';
    return { icon: video ? 'videocam' : 'call', text: callCardView(m, '', Date.now()).title };
  }
  // In a room several people talk, so say who.
  const who = mine ? 'You: ' : c.kind === 'room' ? `${senderName(c, m.senderId)}: ` : '';
  if (m.kind === 'subtitle') {
    return {
      icon: 'chatbox-ellipses-outline',
      text: `${who}${subtitlePreviewText(m.text, m.subtitle)}`,
    };
  }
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
        marginHorizontal: 12,
        marginVertical: 2,
        paddingHorizontal: 10,
        paddingVertical: 9,
        borderRadius: 18,
        backgroundColor: pressed ? 'rgba(255,255,255,0.15)' : 'rgba(36,36,46,0.46)',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.09)',
      })}
    >
      {c.kind === 'room' ? (
        <GroupAvatar initials={roomAvatarInitials(c)} size={46} />
      ) : (
        <Avatar name={c.peer.displayName} size={46} />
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

type PeopleState = { kind: 'loading' } | { kind: 'done'; users: DmPeer[] } | { kind: 'error' };

/** The "People" section under the conversations: server results for 2+ characters (debounced). */
function PeopleResults({
  query,
  known,
  myId,
  onMessage,
  opening,
}: {
  query: string;
  known: ReadonlySet<string>;
  myId: string;
  onMessage: (p: DmPeer) => void;
  opening: string | null;
}) {
  const { withAuth } = useStore();
  const [state, setState] = useState<PeopleState>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    setState({ kind: 'loading' });
    const timer = setTimeout(() => {
      withAuth((u, t) => dmApi.searchUsers(u, t, query)).then(
        (users) => !cancelled && setState({ kind: 'done', users }),
        () => !cancelled && setState({ kind: 'error' }),
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, withAuth]);

  const users = state.kind === 'done' ? newPeople(state.users, known, myId) : [];
  return (
    <View accessibilityLabel="People" style={{ marginTop: 8 }}>
      <Text
        accessibilityRole="header"
        style={{
          color: colors.muted,
          fontSize: 12,
          fontWeight: '600',
          letterSpacing: 0.6,
          textTransform: 'uppercase',
          paddingHorizontal: 20,
          paddingBottom: 4,
        }}
      >
        People
      </Text>
      {state.kind === 'loading' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20 }}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={{ color: colors.muted, fontSize: 14 }}>Searching…</Text>
        </View>
      ) : null}
      {state.kind === 'error' ? (
        <ErrorText>Could not search right now. Check your connection, then try again.</ErrorText>
      ) : null}
      {state.kind === 'done' && users.length === 0 ? (
        <Text style={{ color: colors.muted, fontSize: 14, paddingHorizontal: 20 }}>
          No people found
        </Text>
      ) : null}
      {users.map((u) => (
        <Pressable
          key={u.id}
          onPress={() => onMessage(u)}
          accessibilityRole="button"
          accessibilityLabel={`Message ${u.displayName}`}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            marginHorizontal: 12,
            marginVertical: 2,
            paddingHorizontal: 10,
            paddingVertical: 9,
            borderRadius: 18,
            backgroundColor: pressed ? 'rgba(255,255,255,0.15)' : 'rgba(36,36,46,0.46)',
            borderWidth: 1,
            borderColor: 'rgba(255,255,255,0.09)',
          })}
        >
          <Avatar name={u.displayName} size={46} />
          <Text
            numberOfLines={1}
            style={{ color: colors.fg, fontSize: 16, fontWeight: '600', flex: 1 }}
          >
            {u.displayName}
          </Text>
          {opening === u.id ? (
            <ActivityIndicator color={colors.accent} />
          ) : (
            <Ionicons name="chatbubble-ellipses-outline" size={20} color={colors.accent} />
          )}
        </Pressable>
      ))}
    </View>
  );
}

/** Conversations with one search field: filters them, and from 2+ characters also finds people. */
export function ChatsScreen({ onOpen }: { onOpen: (c: AnyConversation) => void }) {
  const dm = useDm();
  const store = useStore();
  const [query, setQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const myId = store.session?.user.id ?? '';
  const needle = query.trim();
  const people = searchQuery(query);

  const rows = useMemo(
    () => filterConversations(dm.conversations, query),
    [dm.conversations, query],
  );
  const known = useMemo(() => knownPeerIds(dm.conversations), [dm.conversations]);

  async function refresh() {
    setRefreshing(true);
    await dm.refresh();
    setRefreshing(false);
  }

  async function message(p: DmPeer) {
    setOpening(p.id);
    try {
      const c = await dm.open(p);
      setOpenError(null);
      setQuery('');
      onOpen(c);
    } catch (e) {
      setOpenError(e instanceof ApiFailure ? e.message : 'Could not open the conversation.');
    } finally {
      setOpening(null);
    }
  }

  return (
    <Page edges={['top']}>
      <Keyboard>
        <Header title="Chats" />
        <View style={{ paddingHorizontal: 10, paddingBottom: 6 }}>
          <SearchBox
            value={query}
            onChangeText={setQuery}
            placeholder="Find or start a conversation"
          />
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
            contentContainerStyle={{ paddingBottom: 16, flexGrow: 1 }}
            ListHeaderComponent={<ErrorText>{openError}</ErrorText>}
            ListEmptyComponent={
              dm.loaded && !needle ? (
                <EmptyState
                  icon="chatbubbles-outline"
                  title="No conversations yet"
                  hint="Search for a name above to start one."
                />
              ) : dm.loaded && !people ? (
                <Text style={{ color: colors.muted, fontSize: 14, paddingHorizontal: 20 }}>
                  No conversations match
                </Text>
              ) : undefined
            }
            ListFooterComponent={
              people ? (
                <>
                  {rows.length === 0 && dm.loaded ? (
                    <Text style={{ color: colors.muted, fontSize: 14, paddingHorizontal: 20 }}>
                      No conversations match
                    </Text>
                  ) : null}
                  <PeopleResults
                    query={people}
                    known={known}
                    myId={myId}
                    opening={opening}
                    onMessage={(p) => void message(p)}
                  />
                </>
              ) : undefined
            }
          />
        )}
      </Keyboard>
    </Page>
  );
}
