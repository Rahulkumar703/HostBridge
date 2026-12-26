import type { SubtitlesApi } from '../hooks/useSubtitles';
import { CaptionsIcon, CloudIcon } from './Icons';

/** The header control: one button turns subtitles on or off. They show as captions. */
export function SubtitleToggle({ subtitles }: { subtitles: SubtitlesApi }) {
  if (!subtitles.available) return null;
  const label = subtitles.enabled ? 'Turn subtitles off' : 'Turn subtitles on';
  // Sound leaves this PC with cloud subtitles, so that is always shown.
  const cloud =
    subtitles.enabled && subtitles.status.state === 'on' && subtitles.status.engine === 'cloud';
  return (
    <button
      type="button"
      onClick={() => subtitles.setEnabled(!subtitles.enabled)}
      aria-pressed={subtitles.enabled}
      aria-label={label}
      title={cloud ? `${label}. Cloud subtitles (AssemblyAI)` : label}
      className={`relative h-11 w-11 ${subtitles.enabled ? 'ctl-glass-on' : 'ctl-glass'}`}
    >
      <CaptionsIcon />
      {cloud && (
        <span
          aria-hidden
          data-testid="cloud-badge"
          className="absolute -top-1 -right-1 text-warn [&_svg]:size-4"
        >
          <CloudIcon />
        </span>
      )}
    </button>
  );
}
