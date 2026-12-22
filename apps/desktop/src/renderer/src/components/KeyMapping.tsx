import { useEffect, useState } from 'react';
import { CheckIcon, CloseIcon, PencilIcon } from './Icons';
import {
  acceleratorFromKeyEvent,
  DEFAULT_KEYMAP,
  formatAccelerator,
  KEYMAP_ACTIONS,
  type KeyEnabled,
  type Keymap,
  type KeymapAction,
  type SetShortcutResult,
} from '@hostbridge/shared';

const LABELS: Record<KeymapAction, { name: string; hint: string }> = {
  toggleWindow: { name: 'Hide or show the window', hint: 'Works from any app.' },
  toggleMicrophone: { name: 'Microphone on or off', hint: 'While in a call.' },
  toggleCamera: { name: 'Camera on or off', hint: 'While in a call.' },
  toggleLock: { name: 'Lock or unlock the view', hint: 'While in a call.' },
  answerLatest: {
    name: 'Answer the newest line',
    hint: 'Answers the latest line from others. While in a call with answers on.',
  },
  toggleSubtitles: { name: 'Subtitles on or off', hint: 'While in a call.' },
  previousQuestion: {
    name: 'Previous question and answer',
    hint: 'Scrolls the subtitle list up to the question before. While in a call with subtitles on.',
  },
  nextQuestion: {
    name: 'Next question and answer',
    hint: 'Scrolls the subtitle list down to the next question. While in a call with subtitles on.',
  },
  moveToCorner: { name: 'Move to the next corner', hint: 'Works from any app.' },
  cycleSize: { name: 'Switch window size', hint: 'Small, medium, large. Works from any app.' },
  nudgeLeft: { name: 'Move window left', hint: 'Works from any app.' },
  nudgeRight: { name: 'Move window right', hint: 'Works from any app.' },
  nudgeUp: { name: 'Move window up', hint: 'Works from any app.' },
  nudgeDown: { name: 'Move window down', hint: 'Works from any app.' },
  opacityUp: { name: 'Window more solid', hint: 'Steps of 10%. Works from any app.' },
  toggleClickThrough: {
    name: 'Click through the window on or off',
    hint: 'Mouse clicks pass to the window behind. Works from any app.',
  },
  toggleCaptureVisibility: {
    name: 'Show or hide this window in screen share',
    hint: 'Works from any app.',
  },
  pauseOnTopForScreenshot: {
    name: 'Screenshot over this window',
    hint: 'Lets you screenshot over HostBridge: lowers it for 30 seconds. Press again to restore. Works from any app.',
  },
  opacityDown: {
    name: 'Window more transparent',
    hint: 'Steps of 10%, down to 30%. Works from any app.',
  },
};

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
    <section aria-label="Key mapping" className="grid gap-4">
      <p className="text-sm text-muted">
        Press Change, then the keys you want. Use Ctrl or Alt with a letter, number or symbol.
      </p>
      {problem && (
        <p role="alert" className="alert-glass p-3 text-sm">
          {problem}
        </p>
      )}
      <ul className="grid gap-3">
        {KEYMAP_ACTIONS.map((action) => (
          <li
            key={action}
            className="flex flex-wrap items-center justify-between gap-3 row-glass rounded-field p-4"
          >
            <div className={enabled[action] ? '' : 'opacity-60'}>
              <p className="font-medium">{LABELS[action].name}</p>
              <p className="text-sm text-muted">{LABELS[action].hint}</p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                role="switch"
                aria-checked={enabled[action]}
                aria-label={LABELS[action].name}
                onClick={() => void toggle(action)}
                className="btn-secondary-glass btn-sm"
              >
                {enabled[action] ? <CheckIcon /> : <CloseIcon />}
                {enabled[action] ? 'On' : 'Off'}
              </button>
              {capturing === action ? (
                <span className="text-accent">Press the new keys… (Esc to cancel)</span>
              ) : (
                <span className={enabled[action] ? '' : 'opacity-60'}>
                  <Keys accelerator={keymap[action]} />
                </span>
              )}
              <button
                type="button"
                onClick={() => setCapturing(capturing === action ? null : action)}
                aria-label={`Change key for ${LABELS[action].name}`}
                className="btn-secondary-glass btn-sm"
              >
                <PencilIcon />
                Change
              </button>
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
            </div>
          </li>
        ))}
        <li className="flex flex-wrap items-center justify-between gap-3 row-glass rounded-field p-4 text-muted">
          <span>Leave full window, close a dialog or list</span>
          <kbd className="kbd-glass">Esc</kbd>
        </li>
      </ul>
    </section>
  );
}
