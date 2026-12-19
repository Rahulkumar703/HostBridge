import type { ReactNode } from 'react';

interface RoomTileProps {
  icon: ReactNode;
  label: string;
  /** Short state words (for example Locked or Open); shown with the filled or outlined shape. */
  state: string;
  /** True when the restriction is active (filled tile). */
  pressed: boolean;
  disabled?: boolean;
  /** Longer explanation, as a tooltip only. */
  hint?: string;
  onClick(): void;
}

/** A square host tile: icon on top, short label, then the state in words. Filled = active, outlined = not. */
export function RoomTile({
  icon,
  label,
  state,
  pressed,
  disabled = false,
  hint,
  onClick,
}: RoomTileProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={hint ?? label}
      disabled={disabled}
      onClick={onClick}
      className={`flex min-h-20 min-w-0 flex-col items-center justify-center gap-1 rounded-field border px-2 py-2 text-center transition focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 [&_svg]:size-5 ${
        pressed
          ? 'border-(--accent-glass-border) bg-(image:--accent-glass) text-accent-ink shadow-(--shadow-accent-glass)'
          : 'row-glass text-fg hover:bg-line'
      }`}
    >
      {icon}
      <span className="w-full truncate text-xs font-medium">{label}</span>
      <span className={`w-full truncate text-[0.7rem] ${pressed ? 'font-semibold' : 'text-muted'}`}>
        {pressed ? `■ ${state}` : `○ ${state}`}
      </span>
    </button>
  );
}
