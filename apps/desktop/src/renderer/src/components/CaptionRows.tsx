import { useRef } from 'react';
import type { CaptionRow } from '@hostbridge/shared';
import { AttachIcon, ExternalLinkIcon, ListeningIcon, MicIcon, ScreenIcon } from './Icons';

/**
 * Film-style captions, drawn twice from this one file: in the app page and in the small view main
 * puts over the website. So there are no classes here that depend on the window size (no `short:`,
 * no `max-[..]`, no vw or vh): `compact` says which size to use.
 */
export function CaptionRows({
  rows,
  compact,
  button = null,
  onButton,
  buttonFocus = true,
}: {
  rows: CaptionRow[];
  compact: boolean;
  /** A small button beside them: into a window of their own, or back into HostBridge. */
  button?: 'detach' | 'attach' | null;
  onButton?(): void;
  /** False for the copy under the website: the keyboard would land where nothing shows it. */
  buttonFocus?: boolean;
}) {
  const pressedAt = useRef<number | null>(null);
  if (rows.length === 0) return null;
  const lines = (
    <div className="mx-auto flex w-fit max-w-full min-w-0 flex-col items-center gap-1 select-none">
      {rows.map((row, index) =>
        row.listening ? (
          <div
            key={index}
            data-testid="caption-listening"
            role="img"
            aria-label="Listening"
            className={`flex items-center gap-1.5 caption-bg rounded-full text-white ${compact ? 'px-2 py-0.5 [&_svg]:size-3.5' : 'px-2.5 py-1 [&_svg]:size-4.5'}`}
          >
            {row.listening.map((input) =>
              input === 'mic' ? <MicIcon key={input} /> : <ScreenIcon key={input} />,
            )}
            <ListeningIcon />
          </div>
        ) : (
          <div
            key={index}
            data-testid="caption-row"
            className={`max-w-full caption-bg rounded-lg text-center text-white ${compact ? 'px-2 py-0.5 text-sm' : 'px-3 py-1 text-xl'}`}
          >
            {row.name && (
              <p
                className={`sub-c${row.tone} truncate leading-tight font-semibold ${compact ? 'text-[0.65rem]' : 'text-xs'}`}
              >
                {row.name}
              </p>
            )}
            {/* Two lines at most; a longer text is cut at the top, so the newest words show. */}
            <div className="flex max-h-[2lh] flex-col justify-end overflow-hidden leading-snug">
              <p className="shrink-0 break-words">{row.text}</p>
            </div>
          </div>
        ),
      )}
    </div>
  );
  if (!button) return lines;
  const label =
    button === 'attach' ? 'Put captions back into HostBridge' : 'Captions in their own window';
  return (
    // In their own window it sits below them, in the middle of the bottom edge: beside them it would
    // jump away from the mouse with every new word.
    <div
      className={`mx-auto flex w-fit max-w-full gap-1 ${button === 'attach' ? 'flex-col items-center' : 'items-end'}`}
    >
      {lines}
      <button
        type="button"
        aria-label={label}
        title={label}
        tabIndex={buttonFocus ? 0 : -1}
        // The words can change between press and release, and move the button away: the press counts,
        // wherever the release is. Not after a drag. A click without a mouse is the keyboard's.
        onPointerDown={(event) => {
          event.stopPropagation();
          if (event.button !== 0) return;
          pressedAt.current = event.screenY;
          event.currentTarget.setPointerCapture?.(event.pointerId);
        }}
        onPointerUp={(event) => {
          const from = pressedAt.current;
          pressedAt.current = null;
          if (from !== null && Math.abs(event.screenY - from) <= 3) onButton?.();
        }}
        onPointerCancel={() => (pressedAt.current = null)}
        onClick={(event) => {
          if (event.detail === 0) onButton?.();
        }}
        className={`titlebar-nodrag grid shrink-0 cursor-pointer place-items-center caption-bg rounded-full text-white/70 hover:text-white focus-visible:outline-2 focus-visible:outline-accent ${compact ? 'size-6 [&_svg]:size-3.5' : 'size-7 [&_svg]:size-4'}`}
      >
        {button === 'attach' ? <AttachIcon /> : <ExternalLinkIcon />}
      </button>
    </div>
  );
}
