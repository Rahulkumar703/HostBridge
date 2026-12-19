import { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import {
  SOUND_UNAVAILABLE_HINT,
  shareMessage,
  soundCheckboxState,
  type ShareResult,
} from '../lib/screenShare';
import { colors, radius } from '../theme';
import { GlassButton, GoldButton } from '../ui';
import { Checkbox } from './Checkbox';

/**
 * Asks how to share. What is shared (whole screen or one app) is chosen in the Android system
 * dialog that opens next; Android 14 and newer offer "A single app" or "Entire screen".
 */
export function ShareDialog({
  visible,
  sharing,
  onStart,
  onStop,
  onClose,
}: {
  visible: boolean;
  sharing: boolean;
  onStart: (opts: { audio: boolean }) => Promise<ShareResult>;
  onStop: () => void;
  onClose: () => void;
}) {
  const [wantSound, setWantSound] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const sound = soundCheckboxState(wantSound);

  async function start() {
    setBusy(true);
    setMessage(null);
    const result = await onStart({ audio: sound.checked });
    setBusy(false);
    if (result === 'started') onClose();
    else setMessage(shareMessage(result));
  }

  return (
    <Modal transparent animationType="fade" visible={visible} onRequestClose={onClose}>
      <Pressable
        accessibilityLabel="Close"
        onPress={onClose}
        style={{
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.6)',
          justifyContent: 'center',
          padding: 20,
        }}
      >
        <Pressable
          onPress={() => undefined}
          style={{
            backgroundColor: colors.surface,
            borderRadius: radius.card,
            borderWidth: 1,
            borderColor: colors.glassBorder,
            padding: 20,
            gap: 14,
          }}
        >
          <Text style={{ color: colors.fg, fontSize: 20, fontWeight: '700' }}>
            {sharing ? 'You are sharing your screen' : 'Share your screen'}
          </Text>
          {sharing ? (
            <GlassButton label="Stop sharing" icon="stop-circle" danger onPress={onStop} />
          ) : (
            <>
              <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 20 }}>
                Next, Android asks what to share. On Android 14 and newer you can pick “A single
                app” or “Entire screen”; older versions share the entire screen. Everyone in the
                call can see it, including notifications that appear.
              </Text>
              <Checkbox
                label="Share sound"
                hint={
                  sound.disabled ? SOUND_UNAVAILABLE_HINT : 'Everyone watching hears this phone.'
                }
                checked={sound.checked}
                disabled={sound.disabled}
                onChange={setWantSound}
              />
              {message ? (
                <Text style={{ color: colors.danger, fontSize: 14 }}>{message}</Text>
              ) : null}
              <GoldButton label="Start sharing" icon="share-outline" busy={busy} onPress={start} />
            </>
          )}
          <View>
            <GlassButton label="Close" onPress={onClose} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
