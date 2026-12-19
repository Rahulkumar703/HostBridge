import {
  CAMERA_QUALITIES,
  CAMERA_QUALITY_LABEL,
  SCREEN_QUALITIES,
  SCREEN_QUALITY_LABEL,
  VIEWER_QUALITIES,
  VIEWER_QUALITY_LABEL,
  type ViewerQuality,
} from '@hostbridge/shared';
import { Pressable, ScrollView, Text, View } from 'react-native';
import type { CallPrefs } from '../lib/callQuality';
import { colors } from '../theme';
import { GlassSheet } from '../ui';

function Group<T extends string>({
  title,
  note,
  options,
  labels,
  value,
  onPick,
}: {
  title: string;
  note?: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T;
  onPick: (v: T) => void;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: colors.fg, fontWeight: '600' }}>{title}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {options.map((o) => {
          const on = o === value;
          return (
            <Pressable
              key={o}
              accessibilityRole="button"
              accessibilityLabel={`${title}: ${labels[o]}`}
              accessibilityState={{ selected: on }}
              onPress={() => onPick(o)}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 14,
                backgroundColor: on ? colors.accent : colors.controlFill,
              }}
            >
              <Text style={{ color: on ? colors.accentInk : colors.fg, fontSize: 13 }}>
                {labels[o]}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {note ? <Text style={{ color: colors.muted, fontSize: 12 }}>{note}</Text> : null}
    </View>
  );
}

/** Quality choices for the call: what I send (camera, screen) and what I want to receive. */
export function CallQualitySheet({
  visible,
  onClose,
  prefs,
  onChange,
  sharing,
  stageName,
  stageOverride,
  onOverride,
}: {
  visible: boolean;
  onClose: () => void;
  prefs: CallPrefs;
  onChange: (patch: Partial<CallPrefs>) => void;
  sharing: boolean;
  /** Name of the remote tile on the stage (pinned or newest share), if any. */
  stageName: string | null;
  stageOverride: ViewerQuality | null;
  onOverride: (q: ViewerQuality | null) => void;
}) {
  const overrideLabels = { ...VIEWER_QUALITY_LABEL, auto: 'Same as default' };
  return (
    <GlassSheet visible={visible} onClose={onClose} title="Quality">
      <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 14 }}>
        <Group
          title="My camera"
          note="Restarts your camera when changed."
          options={CAMERA_QUALITIES}
          labels={CAMERA_QUALITY_LABEL}
          value={prefs.camera}
          onPick={(camera) => onChange({ camera })}
        />
        <Group
          title="My screen share"
          note={sharing ? 'Applies to the next share.' : 'Applies when you start sharing.'}
          options={SCREEN_QUALITIES}
          labels={SCREEN_QUALITY_LABEL}
          value={prefs.screen}
          onPick={(screen) => onChange({ screen })}
        />
        <Group
          title="Viewing quality"
          note="What you receive from others. Small tiles always use low."
          options={VIEWER_QUALITIES}
          labels={VIEWER_QUALITY_LABEL}
          value={prefs.viewer}
          onPick={(viewer) => onChange({ viewer })}
        />
        {stageName ? (
          <Group
            title={`For ${stageName} (main view)`}
            options={VIEWER_QUALITIES}
            labels={overrideLabels}
            value={stageOverride ?? 'auto'}
            onPick={(q) => onOverride(q === 'auto' ? null : q)}
          />
        ) : null}
      </ScrollView>
    </GlassSheet>
  );
}
