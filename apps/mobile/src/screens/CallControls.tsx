import { useState } from 'react';
import { Text, View } from 'react-native';
import { SHARE_STALLED_HINT, shareMessage } from '../lib/screenShare';
import type { useCall } from '../lib/useCall';
import { colors } from '../theme';
import { Glass, IconButton } from '../ui';

type Call = ReturnType<typeof useCall>;

/**
 * Bottom control bar of the call screen: one round icon button per action.
 * To add a button (for example screen share) add one <IconButton> inside the row below.
 */
export function CallControls({
  call,
  onOpenChat,
  onLeave,
  onOpenQuality,
  selfHidden,
  onToggleSelf,
  stageMode,
  stripCollapsed,
  onToggleStrip,
  isOwner,
  onOpenAdmin,
}: {
  call: Call;
  onOpenChat: () => void;
  onLeave: () => void;
  onOpenQuality: () => void;
  selfHidden: boolean;
  onToggleSelf: () => void;
  /** A tile is on the stage, so the camera strip exists and can be collapsed. */
  stageMode: boolean;
  stripCollapsed: boolean;
  onToggleStrip: () => void;
  /** Only the room's owner gets the Room controls entry. */
  isOwner: boolean;
  onOpenAdmin: () => void;
}) {
  const [toast, setToast] = useState<string | null>(null);
  const toggleShare = () => {
    if (call.sharing) {
      call.stopShare();
      return;
    }
    setToast(null);
    // Straight to Android's own screen-capture dialog; no sound option (ADR-0027).
    void call.startShare({ audio: false }).then((r) => setToast(shareMessage(r)));
  };
  const hint = call.sharing && call.shareStalled ? SHARE_STALLED_HINT : toast;
  return (
    <Glass strong style={{ margin: 8, padding: 8, borderRadius: 32 }}>
      {hint ? (
        <Text style={{ color: colors.danger, textAlign: 'center', paddingBottom: 6 }}>{hint}</Text>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10 }}>
        <IconButton
          icon={call.micOn ? 'mic' : 'mic-off'}
          label={call.micOn ? 'Mute microphone' : 'Unmute microphone'}
          size={44}
          active={call.micOn}
          onPress={call.toggleMic}
        />
        <IconButton
          icon={call.camOn ? 'videocam' : 'videocam-off'}
          label={call.camOn ? 'Turn camera off' : 'Turn camera on'}
          size={44}
          active={call.camOn}
          onPress={call.toggleCam}
        />
        {call.camOn ? (
          <IconButton
            icon="camera-reverse"
            label="Flip camera"
            size={44}
            onPress={call.flipCamera}
          />
        ) : null}
        <IconButton
          icon={call.speakerOn ? 'volume-high' : 'ear'}
          label={call.speakerOn ? 'Use the earpiece' : 'Use the speaker'}
          size={44}
          active={call.speakerOn}
          onPress={call.toggleSpeaker}
        />
        <IconButton
          icon={call.sharing ? 'stop-circle' : 'share-outline'}
          label={call.sharing ? 'Stop sharing your screen' : 'Share your screen'}
          size={44}
          active={call.sharing}
          onPress={toggleShare}
        />
        {call.camOn ? (
          <IconButton
            icon={selfHidden ? 'eye-off' : 'eye'}
            label={selfHidden ? 'Show my video' : 'Hide my video'}
            size={44}
            active={!selfHidden}
            onPress={onToggleSelf}
          />
        ) : null}
        {stageMode ? (
          <IconButton
            icon={stripCollapsed ? 'albums-outline' : 'albums'}
            label={stripCollapsed ? 'Show camera strip' : 'Hide camera strip'}
            size={44}
            onPress={onToggleStrip}
          />
        ) : null}
        <IconButton icon="options" label="Call quality" size={44} onPress={onOpenQuality} />
        {isOwner ? (
          <IconButton
            icon="shield-checkmark"
            label="Room controls"
            size={44}
            onPress={onOpenAdmin}
          />
        ) : null}
        <IconButton
          icon="chatbubble"
          label="Call chat"
          size={44}
          badge={call.unread}
          onPress={onOpenChat}
        />
        <IconButton
          icon="call"
          label="Leave the call"
          tone="danger"
          size={44}
          style={{ transform: [{ rotate: '135deg' }] }}
          onPress={onLeave}
        />
      </View>
    </Glass>
  );
}
