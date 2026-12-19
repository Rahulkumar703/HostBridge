import { useRef, useState, type ComponentRef } from 'react';
import { Keyboard as RNKeyboard, TextInput, View } from 'react-native';
import { insertAtCursor, type Selection } from '../lib/textEdit';
import { colors, space } from '../theme';
import { Glass, IconButton } from '../ui';
import { EmojiPanel } from './EmojiPanel';

/**
 * Message box with an emoji button (inserts at the cursor) and a send button. Used by the chat
 * and by the in-call chat. `onSend` may return false to keep the text (for example when offline).
 */
export function Composer({
  onSend,
  maxLength,
  placeholder = 'Message',
}: {
  onSend: (text: string) => boolean | void;
  maxLength: number;
  placeholder?: string;
}) {
  const [text, setText] = useState('');
  const [selection, setSelection] = useState<Selection>({ start: 0, end: 0 });
  const [emojiOpen, setEmojiOpen] = useState(false);
  const input = useRef<ComponentRef<typeof TextInput>>(null);

  function send() {
    const value = text.trim();
    if (!value) return;
    if (onSend(value) === false) return;
    setText('');
    setSelection({ start: 0, end: 0 });
  }

  function addEmoji(emoji: string) {
    const next = insertAtCursor(text, selection, emoji, maxLength);
    setText(next.text);
    setSelection(next.selection);
  }

  return (
    <View
      style={{
        paddingHorizontal: space.gutter,
        paddingTop: space.sm,
        paddingBottom: space.sm,
        gap: space.sm,
      }}
    >
      {emojiOpen ? <EmojiPanel onPick={addEmoji} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.sm }}>
        <Glass
          strong
          style={{ flex: 1, borderRadius: 24, flexDirection: 'row', alignItems: 'flex-end' }}
        >
          <IconButton
            icon={emojiOpen ? 'keypad' : 'happy-outline'}
            label={emojiOpen ? 'Show keyboard' : 'Add emoji'}
            tone="plain"
            size={42}
            onPress={() => {
              if (!emojiOpen) RNKeyboard.dismiss();
              else input.current?.focus();
              setEmojiOpen((v) => !v);
            }}
          />
          <TextInput
            ref={input}
            value={text}
            onChangeText={setText}
            selection={selection}
            onSelectionChange={(e) => setSelection(e.nativeEvent.selection)}
            onFocus={() => setEmojiOpen(false)}
            placeholder={placeholder}
            placeholderTextColor="#6d6d78"
            accessibilityLabel={placeholder}
            multiline
            maxLength={maxLength}
            style={{
              flex: 1,
              color: colors.fg,
              fontSize: 16,
              paddingRight: 14,
              paddingVertical: 11,
              maxHeight: 110,
            }}
          />
        </Glass>
        <IconButton
          icon="send"
          label="Send"
          tone="gold"
          size={46}
          disabled={!text.trim()}
          onPress={send}
        />
      </View>
    </View>
  );
}
