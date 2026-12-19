import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurTargetView, BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  type ComponentProps,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { colors, radius } from './theme';

/** Widest the content gets: a compact, centred column on every screen size. */
export const MAX_WIDTH = 520;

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

export type IconName = ComponentProps<typeof Ionicons>['name'];

// ---------------------------------------------------------------- backdrop and blur

/** The blur target: glass surfaces blur what is painted behind them inside it (the glow blobs). */
type BlurTarget = RefObject<ComponentRef<typeof View> | null> | null;
const BlurCtx = createContext<BlurTarget>(null);

/** A soft glow: a few stacked circles stand in for a radial gradient (the blur softens the rest). */
function Blob({
  size,
  rgb,
  alpha,
  style,
}: {
  size: number;
  rgb: string;
  alpha: number;
  style: ViewStyle;
}) {
  return (
    <View pointerEvents="none" style={[{ position: 'absolute', width: size, height: size }, style]}>
      {[1, 0.78, 0.56, 0.36].map((k) => (
        <View
          key={k}
          style={{
            position: 'absolute',
            width: size * k,
            height: size * k,
            left: (size * (1 - k)) / 2,
            top: (size * (1 - k)) / 2,
            borderRadius: size,
            backgroundColor: `rgba(${rgb},${alpha})`,
          }}
        />
      ))}
    </View>
  );
}

/**
 * Full-screen dark background with soft gold and cool glow blobs for the glass to refract.
 * The blobs live in a BlurTargetView (required by expo-blur on Android); content sits above it.
 */
export function Backdrop({ children }: { children: ReactNode }) {
  const target = useRef<ComponentRef<typeof View> | null>(null);
  return (
    <BlurCtx.Provider value={target}>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <BlurTargetView ref={target} pointerEvents="none" style={StyleSheet.absoluteFill}>
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]} />
          <Blob size={420} rgb="232,201,135" alpha={0.07} style={{ top: -160, right: -150 }} />
          <Blob size={360} rgb="110,150,255" alpha={0.06} style={{ bottom: -150, left: -140 }} />
          <Blob size={260} rgb="170,120,255" alpha={0.05} style={{ top: '38%', left: -120 }} />
          <Blob size={240} rgb="232,201,135" alpha={0.05} style={{ bottom: 60, right: -110 }} />
        </BlurTargetView>
        {children}
      </View>
    </BlurCtx.Provider>
  );
}

/** A screen body: safe areas, then one compact column centred on wide screens. */
export function Page({
  children,
  edges = ['top', 'bottom'],
  style,
}: {
  children: ReactNode;
  edges?: Edge[];
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Backdrop>
      <SafeAreaView style={{ flex: 1 }} edges={edges}>
        <View style={[{ flex: 1, width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' }, style]}>
          {children}
        </View>
      </SafeAreaView>
    </Backdrop>
  );
}

// ---------------------------------------------------------------- glass surfaces

const GLASS_TINT = 'rgba(34,34,42,0.38)';
const GLASS_TINT_STRONG = 'rgba(26,26,33,0.52)';
// Without a real blur the surface needs more fill to stay readable.
const GLASS_FLAT = 'rgba(34,34,42,0.78)';
const GLASS_FLAT_STRONG = 'rgba(26,26,33,0.9)';

/**
 * A glass surface like the desktop's `.glass`: real blur of the backdrop, a translucent tint, a
 * lit rim (bright top-left, dim bottom-right), a diagonal sheen, a specular line and a layered
 * drop shadow. `blur={false}` (list rows, anything in a Modal) uses a cheap translucent fill.
 */
export function Glass({
  children,
  style,
  strong,
  blur = true,
  intensity = 45,
}: {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  strong?: boolean;
  blur?: boolean;
  intensity?: number;
}) {
  const target = useContext(BlurCtx);
  const real = blur && target !== null;
  const tint = real
    ? strong
      ? GLASS_TINT_STRONG
      : GLASS_TINT
    : strong
      ? GLASS_FLAT_STRONG
      : GLASS_FLAT;
  return (
    <View style={[styles.glass, style]}>
      {real ? (
        <BlurView
          blurTarget={target}
          blurMethod="dimezisBlurViewSdk31Plus"
          tint="dark"
          intensity={intensity}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: tint }]} />
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(255,255,255,0.10)', 'rgba(255,255,255,0)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.8, y: 0.7 }}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(255,255,255,0)', 'rgba(255,255,255,0.38)', 'rgba(255,255,255,0)']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.specular}
      />
      {children}
    </View>
  );
}

/** Header or tab bar: a floating glass pill-bar with the same blur. */
export function GlassBar({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Glass strong style={[{ borderRadius: radius.bar }, style]}>
      {children}
    </Glass>
  );
}

/** Press feedback shared by every button: a small, quick scale (no animation library). */
function PressScale({
  children,
  onPress,
  disabled,
  style,
  label,
  selected,
  role = 'button',
  hitSlop,
}: {
  children: ReactNode;
  onPress: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  label?: string;
  selected?: boolean;
  role?: 'button' | 'tab' | 'checkbox';
  hitSlop?: number;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = useCallback(
    (value: number) =>
      Animated.timing(scale, { toValue: value, duration: 90, useNativeDriver: true }).start(),
    [scale],
  );
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={hitSlop}
      onPressIn={() => to(0.95)}
      onPressOut={() => to(1)}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      style={[style, { opacity: disabled ? 0.45 : 1 }]}
    >
      <Animated.View style={{ transform: [{ scale }], flex: 1 }}>{children}</Animated.View>
    </Pressable>
  );
}

/** Gold glass: translucent gold gel, lit border and a gloss on the upper half (desktop accent-glass). */
function GoldFill({ round }: { round?: boolean }) {
  return (
    <>
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(246,222,168,0.95)', 'rgba(205,160,80,0.85)']}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        pointerEvents="none"
        colors={['rgba(255,255,255,0.32)', 'rgba(255,255,255,0)']}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 0.55 }}
        style={[StyleSheet.absoluteFill, round ? { borderRadius: 999 } : null]}
      />
    </>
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
  const fg = tone === 'danger' ? '#fff' : gold ? colors.accentInk : colors.fg;
  return (
    <PressScale
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
      label={label}
      selected={active}
      style={[{ width: size, height: size }, style]}
    >
      <View
        style={[
          styles.iconFace,
          { borderRadius: size / 2 },
          tone === 'plain'
            ? { backgroundColor: 'transparent', borderWidth: 0, elevation: 0 }
            : tone === 'danger'
              ? { backgroundColor: colors.danger }
              : gold
                ? styles.iconGold
                : { backgroundColor: 'rgba(40,40,50,0.7)' },
        ]}
      >
        {gold && tone !== 'plain' ? <GoldFill round /> : null}
        {tone === 'danger' ? (
          <LinearGradient
            pointerEvents="none"
            colors={['rgba(255,255,255,0.28)', 'rgba(255,255,255,0)']}
            end={{ x: 0.5, y: 0.55 }}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        <Ionicons name={icon} size={size * 0.48} color={fg} />
      </View>
      <CountBadge count={badge ?? 0} />
    </PressScale>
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

/** Top bar: floating glass bar with optional back arrow, title (and sub line), right actions. */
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
    <GlassBar style={styles.headerBar}>
      <View style={styles.header}>
        {onBack ? (
          <IconButton icon="arrow-back" label="Back" tone="plain" onPress={onBack} />
        ) : null}
        {left}
        <View style={{ flex: 1, paddingLeft: onBack || left ? 0 : 10 }}>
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
    </GlassBar>
  );
}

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
    <Glass strong style={{ borderRadius: radius.pill }}>
      <View style={styles.search}>
        <Ionicons name="search" size={18} color={colors.muted} />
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
          style={{ flex: 1, color: colors.fg, fontSize: 15, paddingVertical: 8 }}
        />
        {value ? (
          <Pressable
            onPress={() => onChangeText('')}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
          >
            <Ionicons name="close-circle" size={18} color={colors.muted} />
          </Pressable>
        ) : null}
      </View>
    </Glass>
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
    <View style={{ alignItems: 'center', gap: 8, padding: 24 }}>
      <View style={styles.emptyIcon}>
        <Ionicons name={icon} size={30} color={colors.accent} />
      </View>
      <Text style={{ color: colors.fg, fontSize: 17, fontWeight: '700', textAlign: 'center' }}>
        {title}
      </Text>
      {hint ? (
        <Text style={{ color: colors.muted, fontSize: 14, textAlign: 'center' }}>{hint}</Text>
      ) : null}
      {children}
    </View>
  );
}

/** Main action: gold glass with a gloss. */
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
  return (
    <PressScale
      onPress={onPress}
      disabled={disabled || busy}
      label={label}
      style={[{ minHeight: 48 }, style]}
    >
      <View style={[styles.buttonFace, styles.goldFace]}>
        <GoldFill />
        {busy ? (
          <ActivityIndicator color={colors.accentInk} />
        ) : (
          <View style={styles.buttonRow}>
            {icon ? <Ionicons name={icon} size={19} color={colors.accentInk} /> : null}
            <Text style={styles.goldText}>{label}</Text>
          </View>
        )}
      </View>
    </PressScale>
  );
}

/** Quiet action: blurred glass with a lit rim. */
export function GlassButton({
  label,
  onPress,
  danger,
  style,
  icon,
  disabled,
}: {
  icon?: IconName;
  label: string;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <PressScale
      onPress={onPress}
      disabled={disabled}
      label={label}
      style={[{ minHeight: 48 }, style]}
    >
      <Glass
        style={[
          { flex: 1, borderRadius: radius.pill, justifyContent: 'center' },
          danger && { borderColor: 'rgba(255,90,82,0.5)' },
        ]}
      >
        <View style={styles.buttonRow}>
          {icon ? (
            <Ionicons name={icon} size={19} color={danger ? colors.danger : colors.fg} />
          ) : null}
          <Text style={[styles.ghostText, danger && { color: colors.danger }]}>{label}</Text>
        </View>
      </Glass>
    </PressScale>
  );
}

/** A tappable list line: round icon, title, optional sub line, chevron. Cheap fill, no blur. */
export function MenuRow({
  icon,
  title,
  sub,
  onPress,
  right,
}: {
  icon: IconName;
  title: string;
  sub?: string;
  onPress?: () => void;
  right?: ReactNode;
}) {
  const body = (
    <View style={styles.menuRow}>
      <View style={styles.menuIcon}>
        <Ionicons name={icon} size={20} color={colors.accent} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.fg, fontSize: 16, fontWeight: '600' }}>{title}</Text>
        {sub ? <Text style={{ color: colors.muted, fontSize: 13 }}>{sub}</Text> : null}
      </View>
      {right ??
        (onPress ? <Ionicons name="chevron-forward" size={18} color={colors.muted} /> : null)}
    </View>
  );
  return onPress ? (
    <PressScale onPress={onPress} label={sub ? `${title}. ${sub}` : title}>
      {body}
    </PressScale>
  ) : (
    body
  );
}

export function Field(props: TextInputProps & { label: string }) {
  const { label, style, ...rest } = props;
  return (
    <View style={{ gap: 5 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor="#6d6d78"
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel={label}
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

// ---------------------------------------------------------------- sheets

/**
 * A bottom sheet in glass (like the desktop Dialog). It opens in its own Android window, which a
 * blur cannot reach, so it uses the cheap strong fill.
 */
export function GlassSheet({
  visible,
  onClose,
  title,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.sheetWrap}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close"
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View style={styles.sheetBox}>
          <Glass strong blur={false} style={{ padding: 18, gap: 12, borderRadius: radius.sheet }}>
            <Text
              accessibilityRole="header"
              style={{ color: colors.fg, fontSize: 18, fontWeight: '700' }}
            >
              {title}
            </Text>
            {children}
          </Glass>
        </View>
      </View>
    </Modal>
  );
}

/** Yes/no question in a glass sheet; use instead of Alert. */
export function ConfirmSheet({
  visible,
  title,
  message,
  confirmLabel,
  danger,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <GlassSheet visible={visible} onClose={onCancel} title={title}>
      {message ? <Text style={{ color: colors.muted, fontSize: 14 }}>{message}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <GlassButton style={{ flex: 1 }} label="Cancel" onPress={onCancel} />
        {danger ? (
          <GlassButton style={{ flex: 1 }} danger label={confirmLabel} onPress={onConfirm} />
        ) : (
          <GoldButton style={{ flex: 1 }} label={confirmLabel} onPress={onConfirm} />
        )}
      </View>
    </GlassSheet>
  );
}

const styles = StyleSheet.create({
  glass: {
    borderRadius: radius.card,
    borderWidth: 1,
    // Lit rim: bright on the top-left edges, dim on the bottom-right.
    borderTopColor: 'rgba(255,255,255,0.22)',
    borderLeftColor: 'rgba(255,255,255,0.12)',
    borderRightColor: 'rgba(255,255,255,0.05)',
    borderBottomColor: 'rgba(255,255,255,0.04)',
    overflow: 'hidden',
    // Layered drop shadow (Android elevation; iOS shadow).
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
  },
  specular: { position: 'absolute', top: 0, left: 12, right: 12, height: 1 },
  iconFace: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    elevation: 3,
  },
  iconGold: { borderColor: 'rgba(255,240,200,0.3)' },
  buttonFace: {
    flex: 1,
    paddingHorizontal: 22,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
  },
  goldFace: { borderColor: 'rgba(255,240,200,0.3)', elevation: 5 },
  buttonRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  goldText: { color: colors.accentInk, fontWeight: '700', fontSize: 16 },
  ghostText: { color: colors.fg, fontWeight: '600', fontSize: 15 },
  label: { color: colors.muted, fontSize: 12, marginLeft: 4 },
  input: {
    color: colors.fg,
    backgroundColor: 'rgba(0,0,0,0.32)',
    borderRadius: radius.field,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 14,
    paddingVertical: 11,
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
  headerBar: { marginHorizontal: 10, marginTop: 6, marginBottom: 6 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 6,
    minHeight: 52,
  },
  headerTitle: { color: colors.fg, fontSize: 18, fontWeight: '700' },
  headerSub: { color: colors.muted, fontSize: 12 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(232,201,135,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(232,201,135,0.3)',
  },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  menuIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(232,201,135,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(232,201,135,0.25)',
  },
  error: { color: colors.danger, fontSize: 14 },
  title: { color: colors.fg, fontSize: 26, fontWeight: '700' },
  sub: { color: colors.muted, fontSize: 14 },
  sheetWrap: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  sheetBox: { width: '100%', maxWidth: MAX_WIDTH, padding: 12 },
});
