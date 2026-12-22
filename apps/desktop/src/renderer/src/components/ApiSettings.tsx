import { useEffect, useRef, useState } from 'react';
import { useScrollFade } from '../hooks/useScrollFade';
import { ServerSettings } from './ServerSettings';
import { SubtitleCloudSettings } from './SubtitleCloudSettings';
import { SegmentedTabs } from './ui/SegmentedTabs';

const PAGES = [
  { id: 'servers', label: 'Servers' },
  { id: 'subtitles', label: 'Subtitles (AssemblyAI)' },
] as const;
type Page = (typeof PAGES)[number]['id'];

/** Settings > APIs & keys: servers and AssemblyAI (the AI keys live in the AI tab). */
export function ApiSettings({ subtitlesRunning }: { subtitlesRunning: boolean }) {
  const [page, setPage] = useState<Page>('servers');
  const bridge = window.hostbridge;
  const stripRef = useRef<HTMLDivElement>(null);
  useScrollFade(stripRef);
  // Keep the selected page tab visible in the scrolling strip.
  useEffect(() => {
    stripRef.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [page]);
  return (
    <div className="grid gap-4 short:gap-2">
      <div
        ref={stripRef}
        className="scroll-fade -mx-1 overflow-x-auto px-1 py-1 short:py-0.5 [scrollbar-width:none]"
      >
        <SegmentedTabs label="APIs and keys pages" tabs={PAGES} value={page} onChange={setPage} />
      </div>
      {page === 'servers' && <ServerSettings api={bridge} />}
      {page === 'subtitles' && (
        <SubtitleCloudSettings
          api={bridge.subtitles}
          answers={bridge.answers}
          subtitlesRunning={subtitlesRunning}
        />
      )}
    </div>
  );
}
