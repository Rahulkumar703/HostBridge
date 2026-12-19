import Ionicons from '@expo/vector-icons/Ionicons';
import { useRef, useState } from 'react';
import { FlatList, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { Backdrop, GoldButton, Logo, type IconName } from '../ui';

const SLIDES: { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'chatbubbles',
    title: 'Chat with your people',
    text: 'Find friends on your server and keep every conversation, like any messenger.',
  },
  {
    icon: 'videocam',
    title: 'Call from any chat',
    text: 'Tap the phone or camera in a chat to ring them. Voice or video, nothing to set up.',
  },
  {
    icon: 'shield-checkmark',
    title: 'Private by design',
    text: 'You pick the server. It runs on your own PC and is reached over Tailscale, not the open internet.',
  },
];

/** First run only: three swipeable slides, then on to choosing a server. */
export function OnboardingScreen({ onDone }: { onDone: () => void }) {
  const { width } = useWindowDimensions();
  const [index, setIndex] = useState(0);
  const list = useRef<FlatList<(typeof SLIDES)[number]>>(null);
  const last = index === SLIDES.length - 1;

  function next() {
    if (last) return onDone();
    list.current?.scrollToIndex({ index: index + 1, animated: true });
  }

  return (
    <Backdrop>
      <SafeAreaView style={{ flex: 1 }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: 16,
            minHeight: 64,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Logo size={40} />
            <Text style={{ color: colors.fg, fontSize: 18, fontWeight: '700' }}>HostBridge</Text>
          </View>
          {last ? null : (
            <Text
              onPress={onDone}
              accessibilityRole="button"
              style={{ color: colors.muted, fontSize: 16, padding: 8 }}
            >
              Skip
            </Text>
          )}
        </View>
        <FlatList
          ref={list}
          data={SLIDES}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          keyExtractor={(s) => s.title}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
          renderItem={({ item }) => (
            <View
              style={{
                width,
                paddingHorizontal: 32,
                alignItems: 'center',
                gap: 18,
                paddingTop: 48,
              }}
            >
              <View
                style={{
                  width: 148,
                  height: 148,
                  borderRadius: 74,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: 'rgba(232,201,135,0.12)',
                  borderWidth: 1,
                  borderColor: 'rgba(232,201,135,0.35)',
                }}
              >
                <Ionicons name={item.icon} size={68} color={colors.accent} />
              </View>
              <Text
                accessibilityRole="header"
                style={{ color: colors.fg, fontSize: 28, fontWeight: '700', textAlign: 'center' }}
              >
                {item.title}
              </Text>
              <Text
                style={{ color: colors.muted, fontSize: 16, textAlign: 'center', lineHeight: 23 }}
              >
                {item.text}
              </Text>
            </View>
          )}
        />
        <View style={{ padding: 24, gap: 22 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8 }}>
            {SLIDES.map((s, i) => (
              <View
                key={s.title}
                style={{
                  height: 8,
                  width: i === index ? 24 : 8,
                  borderRadius: 4,
                  backgroundColor: i === index ? colors.accent : colors.line,
                }}
              />
            ))}
          </View>
          <GoldButton
            icon={last ? 'rocket' : 'arrow-forward'}
            label={last ? 'Get started' : 'Next'}
            onPress={next}
          />
        </View>
      </SafeAreaView>
    </Backdrop>
  );
}
