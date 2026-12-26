import { useEffect, useState } from 'react';
import { IconButton } from './IconButton';
import { PencilIcon } from './Icons';
import { SettingsGroup } from './settings/SettingsGroup';
import { Switch } from './ui/Toggle';
import {
  acceleratorFromKeyEvent,
  DEFAULT_KEYMAP,
  formatAccelerator,
  type KeyEnabled,
  type Keymap,
  type KeymapAction,
  type SetShortcutResult,
} from '@hostbridge/shared';

const LABELS: Record<KeymapAction, { name: string; hint?: string }> = {
  toggleMicrophone: { name: 'Microphone on or off' },
  toggleCamera: { name: 'Camera on or off' },
  toggleSubtitles: { name: 'Subtitles on or off' },
  toggleLock: { name: 'Lock or unlock the view' },
  browserScrollUp: { name: 'Scroll up in the browser' },
  browserScrollDown: { name: 'Scroll down in the browser' },
  browserSendScreen: {
    name: 'Send a screenshot to ChatGPT',
    hint: 'The screen your mouse is on, without HostBridge. ChatGPT must be open in the browser.',
  },
  toggleWindow: { name: 'Hide or show the window' },
  moveToCorner: { name: 'Move to the next corner' },
  cycleSize: { name: 'Switch window size', hint: 'Small, medium, large.' },
  nudgeLeft: { name: 'Move window left' },
  nudgeRight: { name: 'Move window right' },
  nudgeUp: { name: 'Move window up' },
  nudgeDown: { name: 'Move window down' },
  opacityUp: { name: 'Window more solid', hint: 'Steps of 10%.' },
  opacityDown: { name: 'Window more transparent', hint: 'Steps of 10%, down to 30%.' },
  toggleClickThrough: {
    name: 'Click through the window on or off',
    hint: 'Mouse clicks pass to the window behind.',
  },
  toggleCaptureVisibility: { name: 'Show or hide this window in screen share' },
  pauseOnTopForScreenshot: {
    name: 'Screenshot over this window',
    hint: 'Lets you screenshot over HostBridge: lowers it for 30 seconds. Press again to restore.',
  },
};

/** The most used first: the call keys, the browser keys, then the window keys (in the order of LABELS). */
const IN_CALL: readonly KeymapAction[] = [
  'toggleMicrophone',
  'toggleCamera',
  'toggleSubtitles',
  'toggleLock',
];
const IN_BROWSER: readonly KeymapAction[] = [
  'browserScrollUp',
  'browserScrollDown',
  'browserSendScreen',
];
const GROUPS = [
  { title: 'In a call', actions: IN_CALL },
  { title: 'Browser (works from any app)', actions: IN_BROWSER },
  {
    title: 'Window (works from any app)',
    actions: (Object.keys(LABELS) as KeymapAction[]).filter(
      (action) => !IN_CALL.includes(action) && !IN_BROWSER.includes(action),
    ),
  },
];

const PROBLEMS: Record<'invalid' | 'duplicate' | 'unavailable', string> = {
  invalid: 'That key is not allowed. Use Ctrl or Alt with a letter, number or symbol.',
  duplicate: 'Another action already uses that key.',
  unavailable: 'Another app is using that key. Try a different one.',
};

const UNAVAILABLE_ON = 'That key is used by another app. Pick a different key, then turn it on.';

interface KeyMappingProps {
  keymap: Keymap;
  set(action: KeymapAction, accelerator: string | null): Promise<SetShortcutResult>;
  onChanged(keymap: Keymap): void;
  enabled: KeyEnabled;
  setEnabled(action: KeymapAction, enabled: boolean): Promise<{ ok: boolean }>;
  onEnabledChanged(): void;
}

function Keys({ accelerator }: { accelerator: string }) {
  return (
    <span className="flex flex-wrap gap-1">
      {formatAccelerator(accelerator)
        .split(' + ')
        .map((part, index) => (
          <kbd key={`${part}-${index}`} className="kbd-glass">
            {part}
          </kbd>
        ))}
    </span>
  );
}

/** Every shortcut in one place, each one changeable. Press Esc while changing to cancel. */
export function KeyMapping({
  keymap,
  set,
  onChanged,
  enabled,
  setEnabled,
  onEnabledChanged,
}: KeyMappingProps) {
  const [capturing, setCapturing] = useState<KeymapAction | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function apply(action: KeymapAction, accelerator: string | null) {
    setProblem(null);
    try {
      const result = await set(action, accelerator);
      if (result.ok) onChanged(result.keymap);
      else setProblem(PROBLEMS[result.reason]);
    } catch {
      setProblem('Could not change that key. Try again.');
    }
  }

  async function toggle(action: KeymapAction) {
    setProblem(null);
    try {
      const result = await setEnabled(action, !enabled[action]);
      if (!result.ok) setProblem(UNAVAILABLE_ON);
    } catch {
      setProblem('Could not change that key. Try again.');
    }
    onEnabledChanged();
  }

  useEffect(() => {
    if (!capturing) return;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        setCapturing(null);
        return;
      }
      const accelerator = acceleratorFromKeyEvent(event);
      if (!accelerator) return; // only a modifier so far: keep waiting
      const action = capturing;
      setCapturing(null);
      void apply(action, accelerator);
    };
    // Capture phase, so the dialog's own Esc handling and the app's shortcuts never see the key.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [capturing]);

  return (
    <>
      <p className="px-1 text-sm text-muted">
        Press the pencil, then the keys you want: Ctrl or Alt with a letter, number or symbol.
      </p>
      {problem && (
        <p role="alert" className="alert-glass p-3 text-sm">
          {problem}
        </p>
      )}
      {GROUPS.map((group) => (
        <SettingsGroup key={group.title} title={group.title}>
          {group.actions.map((action) => (
            <div
              key={action}
              className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 py-2.5 short:py-1.5"
            >
              <div className={`min-w-40 flex-1 ${enabled[action] ? '' : 'opacity-60'}`}>
                <p className="font-medium">{LABELS[action].name}</p>
                {LABELS[action].hint && <p className="text-sm text-muted">{LABELS[action].hint}</p>}
              </div>
              <div className="flex items-center gap-2">
                {keymap[action] !== DEFAULT_KEYMAP[action] && (
                  <button
                    type="button"
                    onClick={() => void apply(action, null)}
                    aria-label={`Reset key for ${LABELS[action].name}`}
                    className="text-sm text-muted hover:text-fg"
                  >
                    Reset
                  </button>
                )}
                {capturing === action ? (
                  <span className="text-sm text-accent">Press the new keys… (Esc to cancel)</span>
                ) : (
                  <span className={enabled[action] ? '' : 'opacity-60'}>
                    <Keys accelerator={keymap[action]} />
                  </span>
                )}
                <IconButton
                  label={`Change key for ${LABELS[action].name}`}
                  onClick={() => setCapturing(capturing === action ? null : action)}
                >
                  <PencilIcon />
                </IconButton>
              </div>
              <Switch
                aria-label={LABELS[action].name}
                checked={enabled[action]}
                onChange={() => void toggle(action)}
              />
            </div>
          ))}
        </SettingsGroup>
      ))}
    </>
  );
}
