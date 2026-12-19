import { toneOf } from '../subtitles/subtitleCard';
import { MicIcon, ScreenIcon } from './Icons';

/**
 * One transcript line styled like a row of the subtitle window: a round speaker badge (microphone or
 * shared screen) on the first line of a run, the speaker name in its colour, then the text.
 */
export function SubtitleRow({
  speaker,
  source,
  text,
  time,
  same,
}: {
  speaker: string;
  source: 'microphone' | 'screen' | null;
  text: string;
  /** Relative time text, for example "0:32". */
  time?: string;
  /** The previous row has the same speaker and source: no badge and no name. */
  same: boolean;
}) {
  const share = source === 'screen';
  const tone = toneOf(speaker, share);
  return (
    <li className={`flex gap-2 ${same ? '' : 'mt-2 first:mt-0'}`}>
      <span
        role={same ? undefined : 'img'}
        aria-hidden={same ? true : undefined}
        aria-label={same ? undefined : share ? 'Shared screen' : 'Microphone'}
        title={share ? 'Shared screen' : 'Microphone'}
        className={`${tone} mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-white/10 [&_svg]:size-4 ${same ? 'invisible' : ''}`}
      >
        {share ? <ScreenIcon /> : <MicIcon />}
      </span>
      <div className="min-w-0 flex-1">
        {!same && (
          <p className={`${tone} text-xs leading-tight font-semibold`}>
            {speaker}
            <span className="font-normal text-muted">
              {' '}
              · {share ? 'shared screen' : 'microphone'}
            </span>
          </p>
        )}
        <p className="px-1 text-base leading-snug break-words text-fg select-text">
          {time !== undefined && <span className="mr-2 text-xs text-muted">{time}</span>}
          {text}
        </p>
      </div>
    </li>
  );
}
