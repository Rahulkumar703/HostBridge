import { useEffect, useId, useRef, useState } from 'react';
import type { SubtitlesApi } from '../hooks/useSubtitles';
import type { SubtitleStatus } from '../subtitles/types';
import { CaptionsIcon, CheckIcon, CopyIcon } from './Icons';

function Switch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange(next: boolean): void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3">
      <span id={id} className="text-sm">
        {label}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={id}
        onClick={() => onChange(!checked)}
        className={`flex h-6 shrink-0 items-center rounded-full border px-2 text-xs font-semibold transition ${
          checked
            ? 'border-transparent bg-accent text-accent-ink'
            : 'border-line bg-surface-2 text-muted'
        }`}
      >
        {checked ? 'On' : 'Off'}
      </button>
    </div>
  );
}

/** The header control: one button turns subtitles on or off, a second opens the two switches. */
export function SubtitleToggle({ subtitles }: { subtitles: SubtitlesApi }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const popoverId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  if (!subtitles.available) return null;
  const label = subtitles.enabled ? 'Turn subtitles off' : 'Turn subtitles on';
  return (
    <div ref={rootRef} className="relative flex items-center gap-1">
      <button
        type="button"
        onClick={() => subtitles.setEnabled(!subtitles.enabled)}
        aria-pressed={subtitles.enabled}
        aria-label={label}
        title={label}
        className={`ctl h-11 w-11 ${subtitles.enabled ? 'ctl-on' : ''}`}
      >
        <CaptionsIcon />
      </button>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-controls={popoverId}
        aria-label="Subtitle sources"
        title="Subtitle sources"
        className="grid h-6 w-5 place-items-center rounded-full text-muted transition hover:text-fg"
      >
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M7 10l5 5 5-5" />
        </svg>
      </button>
      {open && (
        <div
          id={popoverId}
          role="group"
          aria-label="Subtitle sources"
          className="card absolute top-full right-0 z-50 mt-2 grid w-60 gap-2 p-3"
        >
          <Switch
            label="Shared screen sound"
            checked={subtitles.shareSound}
            onChange={subtitles.setShareSound}
          />
          <Switch
            label="People's voices"
            checked={subtitles.voices}
            onChange={subtitles.setVoices}
          />
        </div>
      )}
    </div>
  );
}

/** One short plain sentence for each state that is not "on". */
export function describeSubtitleStatus(status: SubtitleStatus): string | null {
  switch (status.state) {
    case 'downloading':
      return `Downloading subtitle model… ${Math.round(Math.min(100, Math.max(0, status.percent)))}%`;
    case 'loading':
      return 'Getting subtitles ready…';
    case 'error':
      return 'Subtitles stopped. Turn them off and on to try again.';
    default:
      return null;
  }
}

/**
 * The bar over the video: an always-visible "Subtitles on" indicator with a stop button, the
 * engine status, and the last lines with a copy button each. Speaker names come from the call.
 */
export function SubtitleBar({
  subtitles,
  nameOf,
  className = '',
}: {
  subtitles: SubtitlesApi;
  nameOf(sourceId: string): string;
  className?: string;
}) {
  const [copied, setCopied] = useState<number | 'all' | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!subtitles.enabled) return null;

  const flash = (key: number | 'all', done: Promise<boolean>) => {
    void done.then((ok) => {
      if (!ok) return;
      setCopied(key);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(null), 1500);
    });
  };
  const note = describeSubtitleStatus(subtitles.status);
  const failed = subtitles.status.state === 'error';
  const lines = subtitles.lines;

  return (
    <section
      aria-label="Subtitles"
      className={`card pointer-events-auto grid gap-1 rounded-card px-3 py-2 ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <p role="status" className="flex items-center gap-1.5 text-xs font-semibold">
          <span aria-hidden className="dot" />
          Subtitles on
          {note && (
            <span
              role={failed ? 'alert' : undefined}
              className={`font-normal ${failed ? 'text-warn' : 'text-muted'}`}
            >
              {' '}
              · {note}
            </span>
          )}
        </p>
        <div className="flex shrink-0 items-center gap-1">
          {lines.length > 0 && (
            <button
              type="button"
              onClick={() => flash('all', subtitles.copyAll())}
              aria-label={copied === 'all' ? 'All subtitles copied' : 'Copy all subtitles'}
              title="Copy all subtitles"
              className="grid h-6 w-6 place-items-center rounded-full text-muted transition hover:text-fg"
            >
              {copied === 'all' ? <CheckIcon /> : <CopyIcon />}
            </button>
          )}
          <button
            type="button"
            onClick={() => subtitles.setEnabled(false)}
            className="rounded-full border border-line px-2 py-0.5 text-xs text-muted transition hover:text-fg"
          >
            Stop
          </button>
        </div>
      </div>
      {lines.length === 0 && subtitles.status.state === 'on' && (
        <p className="text-xs text-muted">Listening…</p>
      )}
      <ul className="grid gap-0.5">
        {lines.map((line, index) => {
          // Small windows keep only the last three lines so nothing overflows.
          const old = index < lines.length - 3;
          return (
            <li
              key={line.id}
              className={`flex items-start gap-2 text-sm ${old ? 'max-[700px]:hidden short:hidden' : ''}`}
            >
              <p className={`min-w-0 flex-1 break-words ${line.final ? '' : 'text-muted'}`}>
                <span className="font-semibold">{nameOf(line.sourceId)}: </span>
                {line.text}
              </p>
              <button
                type="button"
                onClick={() => flash(line.id, subtitles.copyLine(line))}
                aria-label={`Copy line from ${nameOf(line.sourceId)}`}
                title="Copy this line"
                className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-muted transition hover:text-fg"
              >
                {copied === line.id ? <CheckIcon /> : <CopyIcon />}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
