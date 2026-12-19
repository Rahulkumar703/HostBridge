import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import type { ComponentProps, ReactNode } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { colors, radius } from './theme';

/** The HostBridge logo: the same picture as the desktop app icon (assets/splash-icon.png). */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Metro needs require() for images
const LOGO = require('../assets/splash-icon.png') as number;

export function Logo({ size = 96 }: { size?: number }) {
  return (
    <Image
      accessibilityLabel="HostBridge logo"
      source={LOGO}
      style={{ width: size, height: size, borderRadius: size * 0.22 }}
    />
  );
}

/** Full-screen dark background with the soft gold glow of the desktop app. */
export function Backdrop({ children }: { children: ReactNode }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View pointerEvents="none" style={styles.glowA} />
      <View pointerEvents="none" style={styles.glowB} />
      {children}
    </View>
  );
}

/** A glass surface: translucent fill, lit rim, soft drop shadow. */
export function Glass({
  children,
  style,
  strong,
}: {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  strong?: boolean;
}) {
  return (
    <View style={[styles.glass, strong && { backgroundColor: colors.glassStrong }, style]}>
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(255,255,255,0.10)', 'rgba(255,255,255,0)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.8, y: 0.7 }}
        style={StyleSheet.absoluteFill}
      />
      {children}
    </View>
  );
}

export type IconName = ComponentProps<typeof Ionicons>['name'];

/** Moves content above the Android keyboard (the app is edge-to-edge, so padding is needed). */
export function Keyboard({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <KeyboardAvoidingView behavior="padding" style={[{ flex: 1 }, style]}>
      {children}
    </KeyboardAvoidingView>
  );
}

/** Round icon button. `tone` gold = main action, danger = red, glass = quiet. */
export function IconButton({
  icon,
  label,
  onPress,
  tone = 'glass',
  size = 44,
  active,
  disabled,
  badge,
  style,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  tone?: 'glass' | 'gold' | 'danger' | 'plain';
  size?: number;
  active?: boolean;
  disabled?: boolean;
  badge?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const gold = tone === 'gold' || active;
  const bg =
    tone === 'danger'
      ? colors.danger
      : gold
        ? 'rgba(232,201,135,0.92)'
        : tone === 'plain'
          ? 'transparent'
          : colors.glassStrong;
  const fg = tone === 'danger' ? '#fff' : gold ? colors.accentInk : colors.fg;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active, disabled }}
      style={({ pressed }) => [
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: bg,
          borderWidth: tone === 'plain' ? 0 : 1,
          borderColor: colors.glassBorder,
          opacity: disabled ? 0.4 : pressed ? 0.75 : 1,
        },
        style,
      ]}
    >
      <Ionicons name={icon} size={size * 0.5} color={fg} />
      <CountBadge count={badge ?? 0} />
    </Pressable>
  );
}

/** Small gold count bubble ("99+" when large). Hidden for 0. */
export function CountBadge({ count, style }: { count: number; style?: StyleProp<ViewStyle> }) {
  if (count <= 0) return null;
  return (
    <View style={[styles.badge, style]}>
      <Text style={styles.badgeText}>{count >= 99 ? '99+' : count}</Text>
    </View>
  );
}

/** Top bar: optional back arrow, title (with optional sub line), actions on the right. */
export function Header({
  title,
  sub,
  onBack,
  left,
  right,
}: {
  title: string;
  sub?: string;
  onBack?: () => void;
  left?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <View style={styles.header}>
      {onBack ? <IconButton icon="arrow-back" label="Back" tone="plain" onPress={onBack} /> : null}
      {left}
      <View style={{ flex: 1 }}>
        <Text style={styles.headerTitle} numberOfLines={1} accessibilityRole="header">
          {title}
        </Text>
        {sub ? (
          <Text style={styles.headerSub} numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
      {right}
    </View>
  );
}

/** Rounded glass search box with a magnifier and a clear button. */
export function SearchBox({
  value,
  onChangeText,
  placeholder,
  autoFocus,
}: {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  autoFocus?: boolean;
}) {
  return (
    <View style={styles.search}>
      <Ionicons name="search" size={20} color={colors.muted} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#6d6d78"
        accessibilityLabel={placeholder}
        autoFocus={autoFocus}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        style={{ flex: 1, color: colors.fg, fontSize: 16, paddingVertical: 10 }}
      />
      {value ? (
        <Pressable onPress={() => onChangeText('')} hitSlop={10} accessibilityLabel="Clear search">
          <Ionicons name="close-circle" size={20} color={colors.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Centered icon, title and hint, for empty lists. */
export function EmptyState({
  icon,
  title,
  hint,
  children,
}: {
  icon: IconName;
  title: string;
  hint?: string;
  children?: ReactNode;
}) {
  return (
    <View style={{ alignItems: 'center', gap: 10, padding: 32 }}>
      <View style={styles.emptyIcon}>
        <Ionicons name={icon} size={36} color={colors.accent} />
      </View>
      <Text style={{ color: colors.fg, fontSize: 18, fontWeight: '700', textAlign: 'center' }}>
        {title}
      </Text>
      {hint ? (
        <Text style={{ color: colors.muted, fontSize: 14, textAlign: 'center' }}>{hint}</Text>
      ) : null}
      {children}
    </View>
  );
}

export function GoldButton({
  label,
  onPress,
  busy,
  disabled,
  style,
  icon,
}: {
  icon?: IconName;
  label: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const off = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [styles.goldWrap, { opacity: off ? 0.5 : pressed ? 0.85 : 1 }, style]}
    >
      <LinearGradient
        colors={['rgba(246,222,168,0.95)', 'rgba(205,160,80,0.85)']}
        style={styles.gold}
      >
        {busy ? (
          <ActivityIndicator color={colors.accentInk} />
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {icon ? <Ionicons name={icon} size={20} color={colors.accentInk} /> : null}
            <Text style={styles.goldText}>{label}</Text>
          </View>
        )}
      </LinearGradient>
    </Pressable>
  );
}

export function GlassButton({
  label,
  onPress,
  danger,
  style,
  icon,
}: {
  icon?: IconName;
  label: string;
  onPress: () => void;
  danger?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.ghost,
        { opacity: pressed ? 0.7 : 1 },
        danger && { borderColor: 'rgba(255,90,82,0.5)' },
        style,
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {icon ? (
          <Ionicons name={icon} size={20} color={danger ? colors.danger : colors.fg} />
        ) : null}
        <Text style={[styles.ghostText, danger && { color: colors.danger }]}>{label}</Text>
      </View>
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label: string }) {
  const { label, style, ...rest } = props;
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor="#6d6d78"
        autoCapitalize="none"
        autoCorrect={false}
        {...rest}
        style={[styles.input, style]}
      />
    </View>
  );
}

export function Avatar({
  name,
  size = 44,
  color,
}: {
  name: string;
  size?: number;
  color?: string;
}) {
  const letter = Array.from(name.trim())[0]?.toUpperCase() ?? '?';
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'rgba(232,201,135,0.16)',
        borderWidth: 1,
        borderColor: color ?? 'rgba(232,201,135,0.4)',
      }}
    >
      <Text style={{ color: color ?? colors.accent, fontSize: size * 0.42, fontWeight: '700' }}>
        {letter}
      </Text>
    </View>
  );
}

export function ErrorText({ children }: { children?: string | null }) {
  return children ? <Text style={styles.error}>{children}</Text> : null;
}

export function Title({ children, sub }: { children: string; sub?: string }) {
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.title}>{children}</Text>
      {sub ? <Text style={styles.sub}>{sub}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  glowA: {
    position: 'absolute',
    top: -140,
    right: -120,
    width: 380,
    height: 380,
    borderRadius: 190,
    backgroundColor: 'rgba(232,201,135,0.16)',
  },
  glowB: {
    position: 'absolute',
    bottom: -160,
    left: -140,
    width: 340,
    height: 340,
    borderRadius: 170,
    backgroundColor: 'rgba(120,150,255,0.07)',
  },
  glass: {
    backgroundColor: colors.glass,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    overflow: 'hidden',
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.4,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  goldWrap: { borderRadius: radius.pill, overflow: 'hidden' },
  gold: { paddingVertical: 15, paddingHorizontal: 24, alignItems: 'center' },
  goldText: { color: colors.accentInk, fontWeight: '700', fontSize: 16 },
  ghost: {
    paddingVertical: 14,
    paddingHorizontal: 20,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    backgroundColor: colors.glass,
    alignItems: 'center',
  },
  ghostText: { color: colors.fg, fontWeight: '600', fontSize: 15 },
  label: { color: colors.muted, fontSize: 13, marginLeft: 4 },
  input: {
    color: colors.fg,
    backgroundColor: 'rgba(0,0,0,0.35)',
    borderRadius: radius.field,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    paddingHorizontal: 16,
    paddingVertical: 13,
    fontSize: 16,
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: 10,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: colors.accentInk, fontSize: 11, fontWeight: '800' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  headerTitle: { color: colors.fg, fontSize: 20, fontWeight: '700' },
  headerSub: { color: colors.muted, fontSize: 13 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(0,0,0,0.35)',
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  emptyIcon: {
    width: 76,
    height: 76,
    borderRadius: 38,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(232,201,135,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(232,201,135,0.3)',
  },
  error: { color: colors.danger, fontSize: 14 },
  title: { color: colors.fg, fontSize: 28, fontWeight: '700' },
  sub: { color: colors.muted, fontSize: 15 },
});
