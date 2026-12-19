import Ionicons from '@expo/vector-icons/Ionicons';
import { Text, View } from 'react-native';
import { colors } from '../theme';

/** Avatar of a room chat: initials of the first two members, overlapping. */
export function GroupAvatar({
  initials,
  size = 46,
}: {
  initials: readonly string[];
  size?: number;
}) {
  const small = Math.round(size * 0.68);
  if (initials.length === 0) {
    return (
      <View
        style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}
        importantForAccessibility="no-hide-descendants"
      >
        <Ionicons name="people" size={size * 0.5} color={colors.accent} />
      </View>
    );
  }
  return (
    <View style={{ width: size, height: size }} importantForAccessibility="no-hide-descendants">
      {initials.slice(0, 2).map((text, i) => (
        <View
          key={i}
          style={{
            position: 'absolute',
            ...(i === 0 ? { left: 0, top: 0 } : { right: 0, bottom: 0 }),
            width: small,
            height: small,
            borderRadius: small / 2,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: i === 0 ? 'rgba(60,60,72,0.95)' : 'rgba(232,201,135,0.22)',
            borderWidth: 1,
            borderColor: 'rgba(232,201,135,0.4)',
          }}
        >
          <Text style={{ color: colors.accent, fontSize: small * 0.4, fontWeight: '700' }}>
            {text}
          </Text>
        </View>
      ))}
    </View>
  );
}
