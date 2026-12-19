import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { CountBadge, type IconName } from '../ui';

export type Tab = 'chats' | 'people' | 'settings';

const TABS: { id: Tab; label: string; icon: IconName; iconOn: IconName }[] = [
  { id: 'chats', label: 'Chats', icon: 'chatbubbles-outline', iconOn: 'chatbubbles' },
  { id: 'people', label: 'People', icon: 'people-outline', iconOn: 'people' },
  { id: 'settings', label: 'Settings', icon: 'settings-outline', iconOn: 'settings' },
];

/** Bottom bar: icon plus a small label per tab, with the unread count on Chats. */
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
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        backgroundColor: colors.glassStrong,
        borderTopWidth: 1,
        borderTopColor: colors.glassBorder,
        paddingBottom: insets.bottom,
      }}
    >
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
            style={{ flex: 1, alignItems: 'center', paddingVertical: 8, gap: 2 }}
          >
            <View>
              <Ionicons
                name={on ? t.iconOn : t.icon}
                size={24}
                color={on ? colors.accent : colors.muted}
              />
              {t.id === 'chats' ? <CountBadge count={unread} /> : null}
            </View>
            <Text
              style={{ color: on ? colors.accent : colors.muted, fontSize: 11, fontWeight: '600' }}
            >
              {t.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
