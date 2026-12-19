import type { SubtitleCard } from '@hostbridge/shared';
import Ionicons from '@expo/vector-icons/Ionicons';
import { memo, useState } from 'react';
import { Clipboard, Pressable, Text, View } from 'react-native';
import { formatAtMs, sourceLabel, subtitleCopyText, subtitleHeader } from '../lib/subtitles';
import { colors, nameColor } from '../theme';

const MAX_HEIGHT = 320;

/** A subtitle card like the rows of the desktop subtitle window: speaker, source icon, text, m:ss. */
export const SubtitleCardView = memo(function SubtitleCardView({
  card,
  time,
  ink,
  soft,
}: {
  card: SubtitleCard;
  /** Clock time of the message, shown in the header. */
  time: string;
  ink: string;
  soft: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const header = subtitleHeader(card, time);
  const copy = () => {
    Clipboard.setString(subtitleCopyText(card));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <Pressable onLongPress={copy} accessibilityHint="Long press to copy all text">
      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="chatbox-ellipses-outline" size={16} color={ink} />
          <Text style={{ color: ink, fontSize: 13, fontWeight: '700', flexShrink: 1 }}>
            {header}
          </Text>
          <Pressable
            onPress={copy}
            accessibilityRole="button"
            accessibilityLabel="Copy all subtitle text"
            hitSlop={8}
            style={{ marginLeft: 'auto' }}
          >
            <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={18} color={ink} />
          </Pressable>
        </View>
        <View style={{ maxHeight: expanded ? undefined : MAX_HEIGHT, overflow: 'hidden', gap: 6 }}>
          {card.lines.map((l, i) => (
            <View key={i} style={{ gap: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                {l.source ? (
                  <Ionicons
                    name={l.source === 'screen' ? 'desktop-outline' : 'mic-outline'}
                    size={12}
                    color={soft}
                    accessibilityLabel={sourceLabel(l.source)}
                  />
                ) : null}
                <Text
                  numberOfLines={1}
                  style={{
                    color: ink === colors.fg ? nameColor(l.speaker) : ink,
                    fontSize: 12,
                    fontWeight: '700',
                    flexShrink: 1,
                  }}
                >
                  {l.speaker}
                </Text>
                <Text style={{ color: soft, fontSize: 11 }}>{formatAtMs(l.atMs)}</Text>
              </View>
              <Text selectable style={{ color: ink, fontSize: 15 }}>
                {l.text}
              </Text>
            </View>
          ))}
        </View>
        {card.lines.length > 4 ? (
          <Pressable
            onPress={() => setExpanded((v) => !v)}
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            hitSlop={8}
          >
            <Text style={{ color: ink, fontSize: 13, fontWeight: '700' }}>
              {expanded ? 'Show less' : 'Show all'}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </Pressable>
  );
});
