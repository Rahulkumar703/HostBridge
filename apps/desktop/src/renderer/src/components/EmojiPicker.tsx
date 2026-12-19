import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { SmileIcon } from './Icons';

/** Fixed set of common emoji (no library): [character, spoken name]. */
export const EMOJI: readonly (readonly [string, string])[] = [
  ['😀', 'grinning face'],
  ['😂', 'laughing with tears'],
  ['🙂', 'smiling face'],
  ['😉', 'winking face'],
  ['😍', 'heart eyes'],
  ['😎', 'sunglasses'],
  ['🤔', 'thinking face'],
  ['😢', 'crying face'],
  ['😮', 'surprised face'],
  ['😴', 'sleepy face'],
  ['🙄', 'rolling eyes'],
  ['😅', 'nervous laugh'],
  ['👍', 'thumbs up'],
  ['👎', 'thumbs down'],
  ['👋', 'waving hand'],
  ['👏', 'clapping hands'],
  ['🙏', 'folded hands'],
  ['💪', 'strong arm'],
  ['🤝', 'handshake'],
  ['🎉', 'party popper'],
  ['❤️', 'red heart'],
  ['🔥', 'fire'],
  ['✨', 'sparkles'],
  ['💯', 'one hundred'],
  ['✅', 'check mark'],
  ['❌', 'cross mark'],
  ['👀', 'eyes'],
  ['☕', 'coffee'],
];

interface EmojiPickerProps {
  onPick(emoji: string): void;
  disabled?: boolean;
}

export function EmojiPicker({ onPick, disabled = false }: EmojiPickerProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    box.current?.querySelector('button')?.focus();
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!box.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Escape') return;
    event.stopPropagation(); // Escape closes only the picker (not a maximized tile)
    setOpen(false);
    button.current?.focus();
  }

  return (
    <div className="relative" onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((current) => !current)}
        disabled={disabled}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label="Add emoji"
        title="Add emoji"
        className="ctl-glass h-9 w-9"
      >
        <SmileIcon />
      </button>
      {open && !disabled && (
        <div
          ref={box}
          id={panelId}
          role="group"
          aria-label="Emoji"
          className="glass-popover emoji-blur absolute right-0 bottom-full z-50 mb-2 grid max-h-[min(18rem,60vh)] w-max max-w-[calc(100vw-1rem)] grid-cols-7 gap-1 overflow-x-hidden overflow-y-auto p-2"
        >
          {EMOJI.map(([emoji, name]) => (
            <button
              key={name}
              type="button"
              aria-label={name}
              title={name}
              onClick={() => {
                setOpen(false);
                onPick(emoji);
              }}
              className="grid size-11 place-items-center rounded-full text-2xl transition hover:bg-white/10 focus-visible:bg-white/10"
            >
              {emoji}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
