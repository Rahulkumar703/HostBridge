import { Fragment, useCallback, useEffect, useState } from 'react';
import { SubtitleTermsEditor } from './SubtitleTermsEditor';
import type {
  SubtitleModelEntry,
  SubtitleModelId,
  SubtitleModelsState,
  SubtitlesApi,
} from '@hostbridge/shared';

/** The part of the subtitles bridge this page uses (tests pass a fake). */
export type SubtitleModelApi = Pick<
  SubtitlesApi,
  | 'listModels'
  | 'selectModel'
  | 'downloadModel'
  | 'cancelDownload'
  | 'removeModel'
  | 'onModelInfo'
  | 'getTerms'
  | 'setTerms'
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
  missing: 'Not installed',
  downloading: 'Downloading',
  ready: 'Ready',
  error: 'Error',
};

/** Card titles used in the chooser (the engine's own labels may be longer). */
const TITLE: Record<SubtitleModelId, string> = {
  'parakeet-110m': 'Parakeet 110M',
  'parakeet-0.6b': 'Parakeet 0.6B (most accurate, heavy)',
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
        className="h-2 overflow-hidden rounded-full border border-line bg-bg"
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
  selected: boolean;
  anyDownloading: boolean;
  subtitlesRunning: boolean;
  onSelect(): void;
  onDownload(): void;
  onCancel(): void;
  onRemove(): void;
}

function ModelCard({
  entry,
  selected,
  anyDownloading,
  subtitlesRunning,
  onSelect,
  onDownload,
  onCancel,
  onRemove,
}: CardProps) {
  const [confirming, setConfirming] = useState(false);
  const downloading = entry.state === 'downloading';
  const ready = entry.state === 'ready';
  const failed = entry.state === 'error';
  const inUse = selected && subtitlesRunning;
  const canRemove = entry.installed && !downloading && !anyDownloading && !inUse;
  const needsDownload = !entry.installed;

  return (
    <div
      role="radio"
      aria-checked={selected}
      aria-label={TITLE[entry.id]}
      tabIndex={selected ? 0 : -1}
      data-model={entry.id}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === ' ' || e.key === 'Enter')) {
          e.preventDefault();
          onSelect();
        }
      }}
      className={`grid cursor-pointer gap-2 rounded-field border p-3 shadow-inset focus-visible:outline-2 focus-visible:outline-accent ${selected ? 'border-accent bg-bg' : 'border-line bg-bg/50'}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2">
          <span
            aria-hidden
            className={`mt-1 size-3.5 shrink-0 rounded-full border-2 ${selected ? 'border-accent bg-accent' : 'border-muted'}`}
          />
          <div className="min-w-0">
            <p className="text-sm font-medium">
              {TITLE[entry.id]}
              {entry.id === 'parakeet-110m' && (
                <span className="pill ml-2 text-accent">Recommended</span>
              )}
            </p>
            <p className="text-xs text-muted">{entry.description}</p>
          </div>
        </div>
        <span
          className={`pill shrink-0 whitespace-nowrap ${ready ? 'text-accent' : failed ? 'border-warn text-warn' : 'text-muted'}`}
        >
          <span aria-hidden className="dot bg-current" />
          {BADGE[entry.state]}
        </span>
      </div>

      <p className="text-xs text-muted">
        Download {entry.downloadMb} MB · about +{entry.approxExtraMemoryMb} MB while subtitles are
        on
      </p>

      {entry.id === 'parakeet-0.6b' && (
        <p role="note" className="text-xs text-warn">
          Heavy: about +~{entry.approxExtraMemoryMb} MB memory. It may stress small PCs.
        </p>
      )}

      {selected && needsDownload && !ready && !downloading && (
        <p className="text-xs">
          Will download first ({entry.downloadMb} MB) when you turn subtitles on.
        </p>
      )}

      {downloading && <ProgressBar entry={entry} />}

      {failed && (
        <p role="alert" className="text-xs text-warn">
          The download failed. Check your internet connection and try again.
        </p>
      )}

      {/* Buttons stop the click reaching the card, so they never change the selection. */}
      <div className="flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
        {downloading ? (
          <button type="button" onClick={onCancel} className="btn btn-secondary">
            Cancel
          </button>
        ) : !ready ? (
          <button
            type="button"
            onClick={onDownload}
            disabled={anyDownloading}
            aria-label={`${failed ? 'Retry' : selected && needsDownload ? 'Download now' : 'Download'} ${TITLE[entry.id]}`}
            className={`btn ${selected && needsDownload ? 'btn-primary' : 'btn-secondary'}`}
          >
            {failed ? 'Retry' : selected && needsDownload ? 'Download now' : 'Download'}
          </button>
        ) : null}
        {entry.installed && !confirming && (
          <button
            type="button"
            disabled={!canRemove}
            onClick={() => setConfirming(true)}
            aria-label={`Remove ${TITLE[entry.id]}`}
            className="btn btn-secondary"
          >
            Remove
          </button>
        )}
        {entry.installed && !canRemove && !confirming && (
          <span className="text-xs text-muted">
            {downloading || anyDownloading ? 'Wait for the download to end.' : 'In use now.'}
          </span>
        )}
      </div>

      {confirming && (
        <div
          role="alertdialog"
          aria-label={`Remove ${TITLE[entry.id]}?`}
          className="grid gap-2 rounded-field border border-line p-3"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="text-sm">Remove this model from this PC? You can download it again.</p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
                onRemove();
              }}
              className="btn btn-danger"
            >
              Yes, remove
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="btn btn-secondary"
            >
              Keep it
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Settings page "Subtitles": choose the speech model; download and remove the files. */
export function SubtitleModelSettings({
  api,
  subtitlesRunning,
}: {
  api: SubtitleModelApi;
  /** Subtitles are on in a call: models in use cannot be removed now. */
  subtitlesRunning: boolean;
}) {
  const [state, setState] = useState<SubtitleModelsState | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [heavyAsk, setHeavyAsk] = useState(false);
  const [heavyOk, setHeavyOk] = useState(false);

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
      <p role="alert" className="text-sm text-warn">
        {failed}
      </p>
    ) : (
      <p className="text-muted">Loading…</p>
    );
  }

  const anyDownloading = state.models.some((m) => m.state === 'downloading');
  const choose = (id: SubtitleModelId) => {
    if (id === state.selected) return;
    if (id === 'parakeet-0.6b' && !heavyOk) {
      setHeavyAsk(true);
      return;
    }
    void run(() => api.selectModel(id), 'Could not save your choice. Try again.');
  };

  return (
    <>
      <p className="text-sm text-muted">
        Subtitles are made on this PC. Models are downloaded once.{' '}
        {subtitlesRunning
          ? 'Applies next time you turn subtitles on.'
          : 'Your choice applies the next time subtitles start.'}
      </p>

      {failed && (
        <p role="alert" className="rounded-field border border-danger/50 bg-danger/10 p-3 text-sm">
          {failed}
        </p>
      )}

      <div role="radiogroup" aria-label="Subtitle model" className="grid gap-2">
        {state.models.map((entry) => (
          <Fragment key={entry.id}>
            <ModelCard
              entry={entry}
              selected={entry.id === state.selected}
              anyDownloading={anyDownloading}
              subtitlesRunning={subtitlesRunning}
              onSelect={() => choose(entry.id)}
              onDownload={() =>
                void run(
                  () => api.downloadModel(entry.id),
                  'Could not start the download. Try again.',
                )
              }
              onCancel={() => void run(() => api.cancelDownload(), 'Could not cancel. Try again.')}
              onRemove={() =>
                void run(() => api.removeModel(entry.id), 'Could not remove the model. Try again.')
              }
            />
            {entry.id === 'parakeet-0.6b' && heavyAsk && (
              <div
                role="alertdialog"
                aria-label="Use the heavy model?"
                ref={(el) => el?.scrollIntoView?.({ block: 'nearest' })}
                className="grid gap-2 rounded-field border border-warn p-3"
              >
                <p className="text-sm">
                  Parakeet 0.6B uses about {entry.approxExtraMemoryMb} MB more memory. It may stress
                  a small PC. Use it anyway?
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => {
                      setHeavyAsk(false);
                      setHeavyOk(true);
                      void run(
                        () => api.selectModel('parakeet-0.6b'),
                        'Could not save your choice.',
                      );
                    }}
                  >
                    Use it
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setHeavyAsk(false)}
                  >
                    Not now
                  </button>
                </div>
              </div>
            )}
          </Fragment>
        ))}
      </div>

      <SubtitleTermsEditor api={api} />
    </>
  );
}
