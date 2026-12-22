import { useMemo, useState } from 'react';
import { EMOJI, EMOJI_CATEGORIES, searchEmoji } from '@hostbridge/shared';
import { ComposerPopup } from './ComposerPopup';
import { SmileIcon } from './Icons';

// The emoji data is shared with the phone app (packages/shared/src/emoji.ts).
export { EMOJI };

/** The emoji search, category chips and grid (the content of the "Emoji" tab). */
export function EmojiGrid({
  onPick,
  dense = false,
}: {
  onPick(emoji: string): void;
  dense?: boolean;
}) {
  const [categoryId, setCategoryId] = useState(EMOJI_CATEGORIES[0]?.id ?? 'common');
  const [query, setQuery] = useState('');
  const searching = query.trim().length > 0;
  const shown = useMemo(
    () =>
      searching
        ? searchEmoji(query)
        : (EMOJI_CATEGORIES.find((c) => c.id === categoryId) ?? EMOJI_CATEGORIES[0])?.emoji,
    [searching, query, categoryId],
  );

  return (
    <>
      <input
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
                c.id === categoryId ? 'bg-white/15 font-semibold' : 'text-muted hover:bg-white/10'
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
        className={`grid max-h-[min(14rem,40vh)] gap-1 overflow-x-hidden overflow-y-auto ${
          dense ? 'grid-cols-[repeat(auto-fill,minmax(2.25rem,1fr))]' : 'grid-cols-7'
        }`}
      >
        {shown?.length === 0 && (
          <p className="col-span-full px-2 py-3 text-sm text-muted">No emoji found.</p>
        )}
        {shown?.map(([emoji, name]) => (
          <button
            key={`${emoji}-${name}`}
            type="button"
            aria-label={name}
            title={name}
            onClick={() => onPick(emoji)}
            className={`grid place-items-center rounded-full transition hover:bg-white/10 focus-visible:bg-white/10 ${
              dense ? 'h-9 min-w-0 text-xl' : 'size-11 text-2xl'
            }`}
          >
            {emoji}
          </button>
        ))}
      </div>
    </>
  );
}

/** Emoji-only popup (direct messages): the shared popup with one tab, closing after a pick. */
export function EmojiPicker({
  onPick,
  disabled = false,
}: {
  onPick(emoji: string): void;
  disabled?: boolean;
}) {
  return (
    <ComposerPopup
      triggerLabel="Add emoji"
      triggerIcon={<SmileIcon />}
      disabled={disabled}
      tabs={[
        {
          id: 'emoji',
          label: 'Emoji',
          icon: <SmileIcon />,
          content: ({ close }) => (
            <EmojiGrid
              onPick={(emoji) => {
                close();
                onPick(emoji);
              }}
            />
          ),
        },
      ]}
    />
  );
}
