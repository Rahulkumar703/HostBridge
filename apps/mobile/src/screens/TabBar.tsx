import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius } from '../theme';
import { CountBadge, GlassBar, MAX_WIDTH, type IconName } from '../ui';

export type Tab = 'home' | 'chats' | 'people' | 'settings';

const TABS: { id: Tab; label: string; icon: IconName; iconOn: IconName }[] = [
  { id: 'home', label: 'Home', icon: 'home-outline', iconOn: 'home' },
  { id: 'chats', label: 'Chats', icon: 'chatbubbles-outline', iconOn: 'chatbubbles' },
  { id: 'people', label: 'People', icon: 'people-outline', iconOn: 'people' },
  { id: 'settings', label: 'Settings', icon: 'settings-outline', iconOn: 'settings' },
];

/** Floating glass tab bar: icon plus a small label per tab, unread count on Chats. */
export function TabBar({
  tab,
  onChange,
  unread,
}: {
  tab: Tab;
  onChange: (tab: Tab) => void;
  unread: number;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View
      style={{
        width: '100%',
        maxWidth: MAX_WIDTH,
        alignSelf: 'center',
        paddingHorizontal: 10,
        paddingBottom: Math.max(insets.bottom, 8),
        paddingTop: 4,
      }}
    >
      <GlassBar style={{ borderRadius: radius.bar }}>
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', padding: 4 }}>
          {TABS.map((t) => {
            const on = tab === t.id;
            return (
              <Pressable
                key={t.id}
                onPress={() => onChange(t.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                accessibilityLabel={
                  t.id === 'chats' && unread ? `${t.label}, ${unread} unread` : t.label
                }
                style={{
                  flex: 1,
                  alignItems: 'center',
                  paddingVertical: 6,
                  gap: 1,
                  borderRadius: radius.bar - 6,
                  backgroundColor: on ? 'rgba(232,201,135,0.16)' : 'transparent',
                  borderWidth: 1,
                  borderColor: on ? 'rgba(255,240,200,0.22)' : 'transparent',
                }}
              >
                <View>
                  <Ionicons
                    name={on ? t.iconOn : t.icon}
                    size={22}
                    color={on ? colors.accent : colors.muted}
                  />
                  {t.id === 'chats' ? <CountBadge count={unread} /> : null}
                </View>
                <Text
                  style={{
                    color: on ? colors.accent : colors.muted,
                    fontSize: 10.5,
                    fontWeight: '600',
                  }}
                >
                  {t.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </GlassBar>
    </View>
  );
}
