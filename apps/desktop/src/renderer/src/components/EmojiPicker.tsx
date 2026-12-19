import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { EMOJI, EMOJI_CATEGORIES, searchEmoji } from '@hostbridge/shared';
import { SmileIcon } from './Icons';

// The emoji data is shared with the phone app (packages/shared/src/emoji.ts).
export { EMOJI };

interface EmojiPickerProps {
  onPick(emoji: string): void;
  disabled?: boolean;
}

export function EmojiPicker({ onPick, disabled = false }: EmojiPickerProps) {
  const [open, setOpen] = useState(false);
  const [categoryId, setCategoryId] = useState(EMOJI_CATEGORIES[0]?.id ?? 'common');
  const [query, setQuery] = useState('');
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!box.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const searching = query.trim().length > 0;
  const shown = useMemo(
    () =>
      searching
        ? searchEmoji(query)
        : (EMOJI_CATEGORIES.find((c) => c.id === categoryId) ?? EMOJI_CATEGORIES[0])?.emoji,
    [searching, query, categoryId],
  );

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
          className="glass-popover emoji-blur absolute right-0 bottom-full z-50 mb-2 flex w-max max-w-[calc(100vw-1rem)] flex-col gap-1 p-2"
        >
          <input
            ref={search}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search emoji"
            placeholder="Search emoji"
            className="field-glass !h-9 text-sm"
          />
          {!searching && (
            <div className="flex flex-wrap gap-1">
              {EMOJI_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={c.id === categoryId}
                  onClick={() => setCategoryId(c.id)}
                  className={`rounded-full px-2 py-0.5 text-xs focus-visible:outline-2 focus-visible:outline-accent ${
                    c.id === categoryId
                      ? 'bg-white/15 font-semibold'
                      : 'text-muted hover:bg-white/10'
                  }`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}
          <div
            role="group"
            aria-label="Emoji"
            className="grid max-h-[min(14rem,45vh)] grid-cols-7 gap-1 overflow-x-hidden overflow-y-auto"
          >
            {shown?.length === 0 && (
              <p className="col-span-7 px-2 py-3 text-sm text-muted">No emoji found.</p>
            )}
            {shown?.map(([emoji, name]) => (
              <button
                key={`${emoji}-${name}`}
                type="button"
                aria-label={name}
                title={name}
                onClick={() => {
                  setOpen(false);
                  setQuery('');
                  onPick(emoji);
                }}
                className="grid size-11 place-items-center rounded-full text-2xl transition hover:bg-white/10 focus-visible:bg-white/10"
              >
                {emoji}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
