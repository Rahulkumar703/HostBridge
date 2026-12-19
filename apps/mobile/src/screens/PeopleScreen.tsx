import type { DmPeer } from '@hostbridge/shared';
import { useEffect, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { ApiFailure } from '../lib/api';
import { SEARCH_DEBOUNCE_MS, searchQuery } from '../lib/dm';
import { dm as dmApi } from '../lib/messaging';
import { useDm } from '../state/dm';
import { useStore } from '../state/store';
import { colors, nameColor } from '../theme';
import { Avatar, EmptyState, ErrorText, Header, Page, SearchBox } from '../ui';
import type { AnyConversation } from '@hostbridge/shared';

/** Find other people on this server (they must be discoverable) and open a chat. */
export function PeopleScreen({ onOpen }: { onOpen: (c: AnyConversation) => void }) {
  const dm = useDm();
  const { withAuth, session } = useStore();
  const [text, setText] = useState('');
  const [results, setResults] = useState<DmPeer[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const q = searchQuery(text);

  // Debounced search; a newer keystroke cancels the older request's result.
  useEffect(() => {
    if (!q) {
      setResults([]);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      withAuth((u, t) => dmApi.searchUsers(u, t, q))
        .then((list) => {
          if (cancelled) return;
          setResults(list.filter((p) => p.id !== session?.user.id));
          setError(null);
        })
        .catch(
          (e) => !cancelled && setError(e instanceof ApiFailure ? e.message : 'Search failed.'),
        )
        .finally(() => !cancelled && setLoading(false));
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q, withAuth, session?.user.id]);

  async function pick(p: DmPeer) {
    setOpening(p.id);
    try {
      onOpen(await dm.open(p));
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : 'Could not open the chat.');
    } finally {
      setOpening(null);
    }
  }

  return (
    <Page edges={['top']}>
      <Header title="People" />
      <View style={{ paddingHorizontal: 10, paddingBottom: 6, gap: 6 }}>
        <SearchBox value={text} onChangeText={setText} placeholder="Search by name" />
        <ErrorText>{error}</ErrorText>
      </View>
      <FlatList
        data={results}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: 84 }}
        renderItem={({ item }) => (
          <Pressable
            onPress={() => void pick(item)}
            accessibilityRole="button"
            accessibilityLabel={`Chat with ${item.displayName}`}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              marginHorizontal: 10,
              marginVertical: 2,
              paddingHorizontal: 10,
              paddingVertical: 8,
              borderRadius: 18,
              backgroundColor: pressed ? 'rgba(255,255,255,0.10)' : 'rgba(34,34,42,0.30)',
            })}
          >
            <Avatar name={item.displayName} size={44} color={nameColor(item.id)} />
            <Text style={{ color: colors.fg, fontSize: 17, flex: 1 }} numberOfLines={1}>
              {item.displayName}
            </Text>
            {opening === item.id ? <ActivityIndicator color={colors.accent} /> : null}
          </Pressable>
        )}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator color={colors.accent} style={{ marginTop: 32 }} />
          ) : q ? (
            <EmptyState
              icon="person-outline"
              title="Nobody found"
              hint="People only appear if they turned on Discoverable in Settings."
            />
          ) : (
            <EmptyState
              icon="people-outline"
              title="Find people"
              hint="Type at least 2 letters of a name to search this server."
            />
          )
        }
      />
    </Page>
  );
}
