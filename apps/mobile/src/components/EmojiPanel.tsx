import { EMOJI_CATEGORIES, searchEmoji, type EmojiEntry } from '@hostbridge/shared';
import { memo, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { loadRecents, rememberEmoji } from '../lib/emojiRecents';
import { colors } from '../theme';
import { Glass, SearchBox } from '../ui';

const COLUMNS = 8;
const RECENT = 'recent';

const Cell = memo(function Cell({
  entry,
  onPick,
}: {
  entry: EmojiEntry;
  onPick: (emoji: string) => void;
}) {
  return (
    <Pressable
      onPress={() => onPick(entry[0])}
      accessibilityRole="button"
      accessibilityLabel={entry[1]}
      style={({ pressed }) => ({
        width: `${100 / COLUMNS}%`,
        aspectRatio: 1,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 12,
        backgroundColor: pressed ? 'rgba(255,255,255,0.12)' : 'transparent',
      })}
    >
      <Text style={{ fontSize: 26 }}>{entry[0]}</Text>
    </Pressable>
  );
});

/** Emoji picker: recents, categories and a name search. Same emoji data as the desktop. */
export function EmojiPanel({ onPick }: { onPick: (emoji: string) => void }) {
  const [recent, setRecent] = useState<string[]>([]);
  const [category, setCategory] = useState<string>('common');
  const [query, setQuery] = useState('');

  useEffect(() => {
    void loadRecents().then((list) => {
      setRecent(list);
      if (list.length > 0) setCategory(RECENT);
    });
  }, []);

  const data = useMemo<EmojiEntry[]>(() => {
    if (query.trim()) return searchEmoji(query);
    if (category === RECENT) return recent.map((e) => [e, 'recent emoji'] as const);
    return [...(EMOJI_CATEGORIES.find((c) => c.id === category)?.emoji ?? [])];
  }, [query, category, recent]);

  function pick(emoji: string) {
    onPick(emoji);
    void rememberEmoji(recent, emoji).then(setRecent);
  }

  const tabs = [
    ...(recent.length > 0 ? [{ id: RECENT, label: 'Recent', glyph: '🕘' }] : []),
    ...EMOJI_CATEGORIES.map((c) => ({ id: c.id, label: c.label, glyph: c.emoji[0]?.[0] ?? '' })),
  ];

  return (
    <Glass strong style={{ height: 270, borderRadius: 22, padding: 8, gap: 6 }}>
      <SearchBox value={query} onChangeText={setQuery} placeholder="Search emoji" />
      {query.trim() ? null : (
        <View
          accessibilityRole="tablist"
          style={{ flexDirection: 'row', justifyContent: 'space-between' }}
        >
          {tabs.map((t) => (
            <Pressable
              key={t.id}
              onPress={() => setCategory(t.id)}
              accessibilityRole="tab"
              accessibilityLabel={t.label}
              accessibilityState={{ selected: category === t.id }}
              style={{
                flex: 1,
                alignItems: 'center',
                paddingVertical: 5,
                borderBottomWidth: 2,
                borderBottomColor: category === t.id ? colors.accent : 'transparent',
              }}
            >
              <Text style={{ fontSize: 20 }}>{t.glyph}</Text>
            </Pressable>
          ))}
        </View>
      )}
      <FlatList
        data={data}
        numColumns={COLUMNS}
        keyExtractor={(e) => e[0]}
        keyboardShouldPersistTaps="always"
        renderItem={({ item }) => <Cell entry={item} onPick={pick} />}
        ListEmptyComponent={
          <Text style={{ color: colors.muted, textAlign: 'center', marginTop: 24 }}>
            No emoji found.
          </Text>
        }
      />
    </Glass>
  );
}
