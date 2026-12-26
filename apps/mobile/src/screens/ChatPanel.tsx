import { useEffect, useRef } from 'react';
import { FlatList, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { CHAT_MAX_TEXT } from '@hostbridge/shared';
import type { ChatItem } from '../lib/chat';
import { BUBBLE_MAX, colors, nameColor, radius, space } from '../theme';
import { Composer } from '../components/Composer';
import { bigEmojiStyle } from '../lib/emojiMessage';
import { SubtitleCardView } from '../components/SubtitleCardView';
import { Glass, IconButton, Keyboard } from '../ui';

const time = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** WhatsApp-style conversation: my bubbles right in gold glass, others left in dark glass. */
function big(m: { kind?: string; text: string }) {
  return m.kind === 'subtitle' ? null : bigEmojiStyle(m.text);
}

export function ChatPanel({
  items,
  onSend,
  onClose,
  notice,
}: {
  items: ChatItem[];
  /** Whether messages are saved (signed in) or live only (guest). */
  notice: string;
  onSend: (text: string) => boolean;
  onClose: () => void;
}) {
  const list = useRef<FlatList<ChatItem>>(null);

  useEffect(() => {
    list.current?.scrollToEnd({ animated: true });
  }, [items.length]);

  function send(value: string) {
    return onSend(value);
  }

  return (
    <Keyboard style={{ backgroundColor: 'rgba(11,11,13,0.96)' }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: space.gutter,
          paddingVertical: space.sm,
          gap: space.md,
        }}
      >
        <IconButton icon="arrow-back" label="Back to call" tone="plain" onPress={onClose} />
        <Text style={{ color: colors.fg, fontSize: 18, fontWeight: '700', marginLeft: 'auto' }}>
          Chat
        </Text>
      </View>
      <Text
        style={{
          color: colors.muted,
          fontSize: 12,
          textAlign: 'center',
          paddingHorizontal: space.gutter,
        }}
      >
        {notice}
      </Text>
      <FlatList
        ref={list}
        data={items}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{
          paddingHorizontal: space.gutter,
          paddingVertical: space.sm,
          gap: 6,
        }}
        ListEmptyComponent={
          <Text style={{ color: colors.muted, textAlign: 'center', marginTop: 40 }}>
            No messages yet.
          </Text>
        }
        renderItem={({ item }) =>
          item.kind === 'system' ? (
            <View
              style={{
                alignSelf: 'center',
                paddingVertical: 4,
                paddingHorizontal: 12,
                borderRadius: 12,
                backgroundColor: 'rgba(255,255,255,0.08)',
                borderWidth: 1,
                borderColor: colors.glassBorder,
              }}
            >
              <Text style={{ color: colors.muted, fontSize: 12 }}>{item.text}</Text>
            </View>
          ) : (
            <View
              style={{ alignSelf: item.mine ? 'flex-end' : 'flex-start', maxWidth: BUBBLE_MAX }}
            >
              {big(item) ? (
                <View style={{ paddingHorizontal: 8 }} accessibilityLabel={item.text}>
                  {item.mine ? null : (
                    <Text
                      style={{ color: nameColor(item.identity), fontSize: 13, fontWeight: '700' }}
                    >
                      {item.name}
                    </Text>
                  )}
                  <Text style={{ color: colors.fg, ...big(item) }}>{item.text}</Text>
                  <Text style={{ color: colors.muted, fontSize: 11, textAlign: 'right' }}>
                    {time(item.at)}
                  </Text>
                </View>
              ) : item.mine ? (
                <LinearGradient
                  colors={['rgba(246,222,168,0.92)', 'rgba(205,160,80,0.82)']}
                  style={{
                    borderRadius: radius.bubble,
                    borderBottomRightRadius: 4,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                  }}
                >
                  {item.kind === 'subtitle' && item.subtitle ? (
                    <SubtitleCardView
                      card={item.subtitle}
                      time={time(item.at)}
                      ink={colors.accentInk}
                      soft="rgba(26,19,7,0.6)"
                    />
                  ) : (
                    <Text style={{ color: colors.accentInk, fontSize: 16 }}>{item.text}</Text>
                  )}
                  <Text style={{ color: 'rgba(26,19,7,0.6)', fontSize: 11, textAlign: 'right' }}>
                    {time(item.at)}
                  </Text>
                </LinearGradient>
              ) : (
                <Glass
                  blur={false}
                  style={{
                    borderRadius: radius.bubble,
                    borderBottomLeftRadius: 4,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                  }}
                >
                  <Text
                    style={{ color: nameColor(item.identity), fontSize: 13, fontWeight: '700' }}
                  >
                    {item.name}
                  </Text>
                  {item.kind === 'subtitle' && item.subtitle ? (
                    <SubtitleCardView
                      card={item.subtitle}
                      time={time(item.at)}
                      ink={colors.fg}
                      soft={colors.muted}
                    />
                  ) : (
                    <Text style={{ color: colors.fg, fontSize: 16 }}>{item.text}</Text>
                  )}
                  <Text style={{ color: colors.muted, fontSize: 11, textAlign: 'right' }}>
                    {time(item.at)}
                  </Text>
                </Glass>
              )}
            </View>
          )
        }
      />
      <Composer onSend={send} maxLength={CHAT_MAX_TEXT} />
    </Keyboard>
  );
}
