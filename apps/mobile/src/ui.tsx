import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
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

export function GoldButton({
  label,
  onPress,
  busy,
  disabled,
  style,
}: {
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
          <Text style={styles.goldText}>{label}</Text>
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
}: {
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
      <Text style={[styles.ghostText, danger && { color: colors.danger }]}>{label}</Text>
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
  error: { color: colors.danger, fontSize: 14 },
  title: { color: colors.fg, fontSize: 28, fontWeight: '700' },
  sub: { color: colors.muted, fontSize: 15 },
});
