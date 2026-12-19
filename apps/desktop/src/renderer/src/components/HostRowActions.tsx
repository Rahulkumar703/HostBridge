import { useState } from 'react';
import { CameraIcon, MicIcon, UserMinusIcon } from './Icons';
import { IconButton } from './IconButton';
import { ConfirmDialog } from './ui/ConfirmDialog';

interface HostRowActionsProps {
  name: string;
  /** Microphone not allowed for this person. */
  micOff: boolean;
  /** Camera not allowed for this person. */
  cameraOff: boolean;
  busy?: boolean;
  onToggleMic(): void;
  onToggleCamera(): void;
  onRemove(): void;
  /** Always visible (the settings panel) instead of on hover or focus (the sidebar). */
  alwaysVisible?: boolean;
}

/** Host-only row actions: microphone and camera permission, and a Remove (kick) icon that asks in a popup first. */
export function HostRowActions({
  name,
  micOff,
  cameraOff,
  busy = false,
  onToggleMic,
  onToggleCamera,
  onRemove,
  alwaysVisible = false,
}: HostRowActionsProps) {
  const [confirming, setConfirming] = useState(false);
  const reveal = alwaysVisible
    ? ''
    : 'opacity-0 transition group-focus-within:opacity-100 group-hover:opacity-100';
  return (
    <>
      <span className={`flex shrink-0 items-center gap-1 ${reveal}`}>
        <IconButton
          label={micOff ? `Allow microphone for ${name}` : `Turn off microphone for ${name}`}
          disabled={busy}
          onClick={onToggleMic}
        >
          <MicIcon off={micOff} />
        </IconButton>
        <IconButton
          label={cameraOff ? `Allow camera for ${name}` : `Turn off camera for ${name}`}
          disabled={busy}
          onClick={onToggleCamera}
        >
          <CameraIcon off={cameraOff} />
        </IconButton>
        <IconButton
          label={`Remove ${name} from the room`}
          tone="danger"
          disabled={busy}
          onClick={() => setConfirming(true)}
        >
          <UserMinusIcon />
        </IconButton>
      </span>
      {confirming && (
        <ConfirmDialog
          title={`Remove ${name} from the room?`}
          tone="danger"
          confirmLabel="Remove"
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            onRemove();
          }}
        >
          {name} is taken out of the call right away. They can come back only if the room is not
          locked.
        </ConfirmDialog>
      )}
    </>
  );
}
