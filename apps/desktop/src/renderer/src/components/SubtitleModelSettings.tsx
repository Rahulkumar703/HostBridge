import { Skeleton } from './ui/Skeleton';
import { useCallback, useEffect, useState } from 'react';
import { CheckIcon, CloseIcon, DownloadIcon, MicIcon, TrashIcon } from './Icons';
import { IconButton } from './IconButton';
import { SubtitleHistoryToggles } from './SubtitlePrefToggles';
import type {
  HistoryApi,
  SubtitleModelEntry,
  SubtitleModelId,
  SubtitleModelsState,
  SubtitlesApi,
} from '@hostbridge/shared';

/** The part of the subtitles bridge this page uses (tests pass a fake). */
export type SubtitleModelApi = Pick<
  SubtitlesApi,
  'listModels' | 'downloadModel' | 'cancelDownload' | 'removeModel' | 'onModelInfo'
>;

/** 1536000 -> "1.5 MB". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 100 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

const BADGE: Record<SubtitleModelEntry['state'], string> = {
  missing: 'Not downloaded',
  downloading: 'Downloading',
  ready: 'Ready',
  error: 'Error',
};

/** Card titles used in the chooser (the engine's own labels may be longer). */
const TITLE: Record<SubtitleModelId, string> = {
  'parakeet-110m': 'Parakeet 110M',
};

function ProgressBar({ entry }: { entry: SubtitleModelEntry }) {
  const percent = Math.round(Math.min(100, Math.max(0, entry.percent)));
  return (
    <div className="grid gap-1">
      <div
        role="progressbar"
        aria-label={`${TITLE[entry.id]} download`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${percent}%`}
        className="h-1.5 overflow-hidden rounded-full row-glass"
      >
        <div
          className="h-full origin-left rounded-full bg-accent transition-transform"
          // Set through the CSSOM (CSP-safe, like FitCell), not an inline style attribute.
          ref={(el) => el?.style.setProperty('transform', `scaleX(${percent / 100})`)}
        />
      </div>
      <p className="flex justify-between gap-3 text-xs text-muted tabular-nums">
        <span>
          {percent}% · {formatBytes(entry.downloadedBytes)} of {formatBytes(entry.totalBytes)}
        </span>
        <span className="min-w-0 truncate">{entry.currentFile}</span>
      </p>
    </div>
  );
}

interface CardProps {
  entry: SubtitleModelEntry;
  anyDownloading: boolean;
  subtitlesRunning: boolean;
  onDownload(): void;
  onCancel(): void;
  onRemove(): void;
}

function ModelCard({
  entry,
  anyDownloading,
  subtitlesRunning,
  onDownload,
  onCancel,
  onRemove,
}: CardProps) {
  const [confirming, setConfirming] = useState(false);
  const downloading = entry.state === 'downloading';
  const ready = entry.state === 'ready';
  const failed = entry.state === 'error';
  const canRemove = entry.installed && !downloading && !anyDownloading && !subtitlesRunning;
  const title = TITLE[entry.id];

  return (
    <div
      role="group"
      aria-label={title}
      data-model={entry.id}
      className="grid gap-2 row-glass rounded-field p-3"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span
          aria-hidden
          className="grid size-8 shrink-0 place-items-center rounded-full bg-white/10 text-accent [&_svg]:size-4"
        >
          <MicIcon />
        </span>
        <div className="min-w-48 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
            {title}
            <span className="pill-glass text-muted">{entry.downloadMb} MB</span>
          </p>
          <p className="text-xs text-muted">{entry.description}</p>
        </div>
        <span
          className={`pill-glass shrink-0 whitespace-nowrap ${ready ? 'text-accent' : failed ? 'border-warn text-warn' : 'text-muted'}`}
        >
          <span aria-hidden className="dot bg-current" />
          {BADGE[entry.state]}
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          {downloading ? (
            <IconButton label="Cancel" onClick={onCancel}>
              <CloseIcon />
            </IconButton>
          ) : !ready ? (
            <IconButton
              label={`${failed ? 'Retry' : 'Download'} ${title}`}
              tone="primary"
              disabled={anyDownloading}
              onClick={onDownload}
            >
              <DownloadIcon />
            </IconButton>
          ) : null}
          {entry.installed && !confirming && (
            <IconButton
              label={`Remove ${title}`}
              tone="danger"
              disabled={!canRemove}
              onClick={() => setConfirming(true)}
            >
              <TrashIcon />
            </IconButton>
          )}
        </div>
      </div>

      {downloading && <ProgressBar entry={entry} />}

      {failed && (
        <p role="alert" className="alert-glass alert-glass-warn px-3 py-2 text-xs">
          The download failed. Check your internet connection and try again.
        </p>
      )}

      <p className="text-xs text-muted">
        About +{entry.approxExtraMemoryMb} MB of memory while subtitles are on.
        {entry.installed && !canRemove && !confirming && (
          <> {downloading || anyDownloading ? 'Wait for the download to end.' : 'In use now.'}</>
        )}
      </p>

      {confirming && (
        <div
          role="alertdialog"
          aria-label={`Remove ${title}?`}
          className="flex flex-wrap items-center gap-2 row-glass rounded-field p-2"
        >
          <p className="min-w-0 flex-1 text-sm">Remove this model from this PC?</p>
          <IconButton
            label="Yes, remove"
            tone="danger"
            onClick={() => {
              setConfirming(false);
              onRemove();
            }}
          >
            <CheckIcon />
          </IconButton>
          <IconButton label="Keep it" onClick={() => setConfirming(false)}>
            <CloseIcon />
          </IconButton>
        </div>
      )}
    </div>
  );
}

/** The local speech model panel, shown inside the "On this PC" engine card. */
export function SubtitleModelSettings({
  api,
  subtitlesRunning,
  history,
}: {
  api: SubtitleModelApi;
  /** Subtitles are on in a call: models in use cannot be removed now. */
  subtitlesRunning: boolean;
  /** Copy and history switches; left out when not given (tests). */
  history?: HistoryApi;
}) {
  const [state, setState] = useState<SubtitleModelsState | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    const off = api.onModelInfo((next) => current && setState(next));
    api
      .listModels()
      .then((first) => current && setState((prev) => prev ?? first))
      .catch(() => current && setFailed('Could not read the subtitle models. Try again.'));
    return () => {
      current = false;
      off();
    };
  }, [api]);

  const run = useCallback(
    async (action: () => Promise<void>, message: string) => {
      setFailed(null);
      try {
        await action();
        setState(await api.listModels());
      } catch {
        setFailed(message);
      }
    },
    [api],
  );

  if (!state) {
    return failed ? (
      <p role="alert" className="alert-glass alert-glass-warn p-3 text-sm">
        {failed}
      </p>
    ) : (
      <Skeleton label="Loading" />
    );
  }

  const anyDownloading = state.models.some((m) => m.state === 'downloading');

  return (
    <div className="grid gap-2">
      {history && <SubtitleHistoryToggles api={history} />}
      {failed && (
        <p role="alert" className="alert-glass p-3 text-sm">
          {failed}
        </p>
      )}
      {state.models.map((entry) => (
        <ModelCard
          key={entry.id}
          entry={entry}
          anyDownloading={anyDownloading}
          subtitlesRunning={subtitlesRunning}
          onDownload={() =>
            void run(() => api.downloadModel(entry.id), 'Could not start the download. Try again.')
          }
          onCancel={() => void run(() => api.cancelDownload(), 'Could not cancel. Try again.')}
          onRemove={() =>
            void run(() => api.removeModel(entry.id), 'Could not remove the model. Try again.')
          }
        />
      ))}
    </div>
  );
}
