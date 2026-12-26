import type { CaptionRow } from '@hostbridge/shared';

/**
 * Film-style captions, drawn twice from this one file: in the app page and in the small view main
 * puts over the website. So there are no classes here that depend on the window size (no `short:`,
 * no `max-[..]`, no vw or vh): `compact` says which size to use.
 */
export function CaptionRows({ rows, compact }: { rows: CaptionRow[]; compact: boolean }) {
  if (rows.length === 0) return null;
  return (
    <div className="mx-auto flex w-fit max-w-full flex-col items-center gap-1 select-none">
      {rows.map((row, index) => (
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
      ))}
    </div>
  );
}
