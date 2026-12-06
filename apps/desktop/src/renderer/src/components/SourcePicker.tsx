import { Skeleton } from './ui/Skeleton';
import { Toggle } from './ui/Toggle';
import { useEffect, useRef, useState } from 'react';
import type { CaptureSource } from '@hostbridge/shared';
import { useDialog } from '../hooks/useDialog';
import { useTabKeys } from '../hooks/useTabKeys';

interface SourcePickerProps {
  /**
   * Called after the person chose a source and the one-time selection was stored.
   * `withAudio` is the state of the "Share computer sound" switch (on by default).
   */
  onChosen(withAudio: boolean): void;
  onClose(): void;
}

/** While some window previews are still loading, the list is asked for again this often (ms)... */
const PREVIEW_RETRY_MS = 2000;
/** ...at most this many times (about 6 seconds). After that the previews are not coming. */
const MAX_PREVIEW_RETRIES = 3;

type PickerTab = CaptureSource['kind'];

const TAB_IDS = ['screen', 'window'] as const;
const tabDomId = (id: PickerTab) => `share-tab-${id}`;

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
  const dialog = useDialog<HTMLDivElement>(onClose);
  const onTabKeys = useTabKeys(TAB_IDS, tab, setTab, tabDomId);
  /** No window preview could be taken, even after looking again. */
  const [noPreviews, setNoPreviews] = useState(false);
  /** Computer sound is shared by default; the person can switch it off before sharing. */
  const [withAudio, setWithAudio] = useState(true);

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
          const windows = list.filter((s) => s.kind === 'window');
          const blank = windows.filter((s) => s.thumbnail.length < 200);
          if (blank.length > 0 && autoRetries.current < MAX_PREVIEW_RETRIES) {
            autoRetries.current += 1;
            retryTimer = setTimeout(() => setReload((n) => n + 1), PREVIEW_RETRY_MS);
          }
          setNoPreviews(
            windows.length > 0 &&
              blank.length === windows.length &&
              autoRetries.current >= MAX_PREVIEW_RETRIES,
          );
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
      if (ok) onChosen(withAudio);
      else setFailed(true);
    } catch {
      setFailed(true);
    }
  }

  return (
    <div
      ref={dialog.ref}
      {...dialog.props}
      role="dialog"
      aria-modal="true"
      aria-label="Choose what to share"
      className="fixed inset-x-0 top-9 bottom-0 z-50 grid place-items-center bg-scrim/70 p-3 sm:p-6"
    >
      <div className="glass-strong grid max-h-full rounded-card w-full max-w-3xl animate-rise gap-4 overflow-y-auto p-4 [scrollbar-width:none] sm:p-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="eyebrow">Share</p>
            <h3 className="text-2xl font-semibold tracking-tight">Choose what to share</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn btn-secondary-glass"
            data-autofocus
          >
            Cancel
          </button>
        </div>
        {failed && (
          <p role="alert" className="alert-glass p-3 text-sm">
            Could not start sharing. Close this and try again.
          </p>
        )}
        {sources === null && !failed && (
          <Skeleton label="Looking for screens and windows" rows={2} rowClass="h-24" />
        )}
        <div className="flex items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="What to share"
            onKeyDown={onTabKeys}
            className="flex gap-2"
          >
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`share-tab-${item.id}`}
                aria-selected={tab === item.id}
                tabIndex={tab === item.id ? 0 : -1}
                aria-controls="share-tab-panel"
                onClick={() => setTab(item.id)}
                className={`rounded-field px-4 py-2 transition ${tab === item.id ? 'row-glass font-semibold text-accent' : 'text-muted hover:text-fg'}`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              autoRetries.current = 0;
              setNoPreviews(false);
              setReload((n) => n + 1);
            }}
            className="btn btn-secondary-glass px-4 py-1.5"
          >
            Refresh
          </button>
        </div>
        <div className="row-glass rounded-field px-3">
          <Toggle
            label="Share computer sound"
            description="Everyone watching hears what plays on this PC."
            checked={withAudio}
            onChange={setWithAudio}
          />
        </div>
        {tab === 'window' && noPreviews && shown.length > 0 && (
          <p className="row-glass rounded-field p-3 text-sm text-muted">
            Window previews are not available right now, but you can still pick a window by its
            name. If two HostBridge windows are open on this PC, turn off “Hide from screen capture”
            in the other one (Settings, Window, Privacy), then press Refresh.
          </p>
        )}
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
                className="group grid w-full gap-2 row-glass rounded-field p-2 text-left transition hover:border-accent"
              >
                <img
                  src={source.thumbnail}
                  alt=""
                  className="aspect-video w-full rounded-lg bg-white/10 object-cover"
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
