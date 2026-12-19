import { useEffect, useRef, useState } from 'react';
import { FlatList, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import type { ChatItem } from '../lib/chat';
import { colors, nameColor } from '../theme';
import { Glass, IconButton, Keyboard } from '../ui';

const time = (at: number) =>
  new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** WhatsApp-style conversation: my bubbles right in gold glass, others left in dark glass. */
export function ChatPanel({
  items,
  onSend,
  onClose,
}: {
  items: ChatItem[];
  onSend: (text: string) => boolean;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const list = useRef<FlatList<ChatItem>>(null);

  useEffect(() => {
    list.current?.scrollToEnd({ animated: true });
  }, [items.length]);

  function send() {
    if (text.trim() && onSend(text)) setText('');
  }

  return (
    <Keyboard style={{ backgroundColor: 'rgba(11,11,13,0.96)' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12 }}>
        <IconButton icon="arrow-back" label="Back to call" tone="plain" onPress={onClose} />
        <Text style={{ color: colors.fg, fontSize: 18, fontWeight: '700', marginLeft: 'auto' }}>
          Chat
        </Text>
      </View>
      <FlatList
        ref={list}
        data={items}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ padding: 12, gap: 6 }}
        ListEmptyComponent={
          <Text style={{ color: colors.muted, textAlign: 'center', marginTop: 40 }}>
            Messages are only kept during the call.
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
                backgroundColor: 'rgba(255,255,255,0.07)',
              }}
            >
              <Text style={{ color: colors.muted, fontSize: 12 }}>{item.text}</Text>
            </View>
          ) : (
            <View style={{ alignSelf: item.mine ? 'flex-end' : 'flex-start', maxWidth: '82%' }}>
              {item.mine ? (
                <LinearGradient
                  colors={['rgba(246,222,168,0.92)', 'rgba(205,160,80,0.82)']}
                  style={{
                    borderRadius: 18,
                    borderBottomRightRadius: 4,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                  }}
                >
                  <Text style={{ color: colors.accentInk, fontSize: 16 }}>{item.text}</Text>
                  <Text style={{ color: 'rgba(26,19,7,0.6)', fontSize: 11, textAlign: 'right' }}>
                    {time(item.at)}
                  </Text>
                </LinearGradient>
              ) : (
                <Glass
                  style={{
                    borderRadius: 18,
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
                  <Text style={{ color: colors.fg, fontSize: 16 }}>{item.text}</Text>
                  <Text style={{ color: colors.muted, fontSize: 11, textAlign: 'right' }}>
                    {time(item.at)}
                  </Text>
                </Glass>
              )}
            </View>
          )
        }
      />
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, padding: 10 }}>
        <Glass style={{ flex: 1, borderRadius: 24 }}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Message"
            placeholderTextColor="#6d6d78"
            multiline
            maxLength={500}
            style={{
              color: colors.fg,
              fontSize: 16,
              paddingHorizontal: 16,
              paddingVertical: 10,
              maxHeight: 120,
            }}
          />
        </Glass>
        <IconButton icon="send" label="Send" tone="gold" size={48} onPress={send} />
      </View>
    </Keyboard>
  );
}
