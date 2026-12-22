import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

/**
 * The one on/off control of the phone app, a copy of the desktop Toggle (ui/Toggle.tsx): label and
 * one-line hint on the left, a pill on the right with a 20 px round knob and the words On/Off.
 * On = gold glass (gradient, lit border, gloss); Off = faint glass with a ring on the knob.
 * Role is "checkbox" (what the share dialog already announces); state is also shown by the words.
 */
export function Checkbox({
  label,
  hint,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View style={[styles.row, { opacity: disabled ? 0.4 : 1 }]}>
      <View style={{ flex: 1 }}>
        <Text style={styles.label}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={label}
        accessibilityHint={hint}
        accessibilityState={{ checked, disabled }}
        disabled={disabled}
        hitSlop={8}
        onPress={() => onChange(!checked)}
        style={({ pressed }) => [
          styles.pill,
          checked ? styles.pillOn : styles.pillOff,
          pressed && { opacity: 0.85 },
        ]}
      >
        {checked ? (
          <>
            <LinearGradient
              pointerEvents="none"
              colors={['rgba(246,222,168,0.92)', 'rgba(205,160,80,0.8)']}
              style={StyleSheet.absoluteFill}
            />
            <LinearGradient
              pointerEvents="none"
              colors={['rgba(255,255,255,0.28)', 'rgba(255,255,255,0)']}
              end={{ x: 0.5, y: 0.5 }}
              style={StyleSheet.absoluteFill}
            />
          </>
        ) : null}
        <View style={[styles.knob, !checked && styles.knobOff]} />
        <Text
          style={{
            fontSize: 14,
            fontWeight: '600',
            color: checked ? colors.accentInk : colors.muted,
          }}
        >
          {checked ? 'On' : 'Off'}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    paddingVertical: 8,
  },
  label: { color: colors.fg, fontSize: 16, fontWeight: '500' },
  hint: { color: colors.muted, fontSize: 14 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 4,
    paddingRight: 12,
    borderRadius: 999,
    borderWidth: 1,
    overflow: 'hidden',
  },
  pillOn: { borderColor: 'rgba(255,240,200,0.3)', elevation: 3 },
  pillOff: { borderColor: 'rgba(255,255,255,0.12)', backgroundColor: 'rgba(255,255,255,0.05)' },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.fg },
  knobOff: { borderWidth: 2, borderColor: colors.line },
});
