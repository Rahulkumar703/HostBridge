import { useEffect, useRef, useState } from 'react';
import type { CaptureSource } from '@hostbridge/shared';

interface SourcePickerProps {
  /** Called after the person chose a source and the one-time selection was stored. */
  onChosen(): void;
  onClose(): void;
}

/** When some previews were missing, the list is asked for once more after this long (ms). */
const PREVIEW_RETRY_MS = 6000;

type PickerTab = CaptureSource['kind'];

const TABS: Array<{ id: PickerTab; label: string; empty: string }> = [
  { id: 'screen', label: 'Entire screen', empty: 'No screens were found.' },
  {
    id: 'window',
    label: 'App windows',
    empty:
      'No app windows were found. Minimized windows and windows on other desktops are not listed. Open the window, then press Refresh.',
  },
];

/** The app's own screen/window picker. Capture only ever starts from a choice made here. */
export function SourcePicker({ onChosen, onClose }: SourcePickerProps) {
  const [sources, setSources] = useState<CaptureSource[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<PickerTab>('screen');
  /** Pressing Refresh asks main for the list again (a window opened or restored since). */
  const [reload, setReload] = useState(0);
  const autoRetries = useRef(0);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    window.hostbridge
      .listCaptureSources()
      .then((list) => {
        if (!cancelled) {
          setSources(list);
          setFailed(false);
          // Window previews may still be loading in the background: look again once, shortly.
          if (list.some((s) => s.thumbnail.length < 200) && autoRetries.current < 1) {
            autoRetries.current += 1;
            retryTimer = setTimeout(() => setReload((n) => n + 1), PREVIEW_RETRY_MS);
          }
        }
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
    };
  }, [reload]);

  const shown = (sources ?? []).filter((source) => source.kind === tab);

  async function choose(id: string) {
    try {
      const ok = await window.hostbridge.selectCaptureSource(id);
      if (ok) onChosen();
      else setFailed(true);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Choose what to share"
      className="fixed inset-x-0 top-9 bottom-0 z-50 grid place-items-center bg-black/70 p-3 backdrop-blur-sm sm:p-6"
    >
      <div className="card grid max-h-full w-full max-w-3xl animate-rise gap-4 overflow-y-auto p-4 [scrollbar-width:none] sm:p-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="eyebrow">Share</p>
            <h3 className="text-2xl font-semibold tracking-tight">Choose what to share</h3>
          </div>
          <button type="button" onClick={onClose} className="btn btn-secondary">
            Cancel
          </button>
        </div>
        {failed && (
          <p
            role="alert"
            className="rounded-field border border-danger/50 bg-danger/10 p-3 text-sm"
          >
            Could not start sharing. Close this and try again.
          </p>
        )}
        {sources === null && !failed && (
          <p className="text-muted">Looking for screens and windows…</p>
        )}
        <div className="flex items-center justify-between gap-2">
          <div role="tablist" aria-label="What to share" className="flex gap-2">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`share-tab-${item.id}`}
                aria-selected={tab === item.id}
                aria-controls="share-tab-panel"
                onClick={() => setTab(item.id)}
                className={`rounded-field px-4 py-2 transition ${tab === item.id ? 'bg-surface-2 font-semibold text-accent shadow-raised' : 'text-muted hover:text-fg'}`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setReload((n) => n + 1)}
            className="btn btn-secondary px-4 py-1.5"
          >
            Refresh
          </button>
        </div>
        {shown.length === 0 && sources !== null && (
          <p className="text-muted">{TABS.find((item) => item.id === tab)?.empty}</p>
        )}
        <ul
          id="share-tab-panel"
          role="tabpanel"
          aria-labelledby={`share-tab-${tab}`}
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {shown.map((source) => (
            <li key={source.id}>
              <button
                type="button"
                onClick={() => void choose(source.id)}
                className="group grid w-full gap-2 rounded-field border border-line bg-bg p-2 text-left transition hover:border-accent"
              >
                <img
                  src={source.thumbnail}
                  alt=""
                  className="aspect-video w-full rounded-lg bg-surface-2 object-cover"
                />
                <span className="truncate px-1 text-sm">{source.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
