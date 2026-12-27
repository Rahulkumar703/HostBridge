import type { FloatLive } from '@hostbridge/shared';
import { CameraIcon, MicIcon, ScreenIcon, ShieldIcon } from './Icons';

/**
 * What is live now and whether screen sharing shows this window. One component for the title bar,
 * the browser's own window, and the view with nothing else on screen.
 */
export function CallStates({
  mic,
  camera,
  sharing,
  hidden = null,
}: FloatLive & {
  /** Hidden from screen share; null leaves it out. */
  hidden?: boolean | null;
}) {
  const shield = hidden ? 'Hidden from screen share' : 'Visible in screen share';
  return (
    <>
      {mic && (
        <span role="img" aria-label="Microphone is on" className="text-accent">
          <MicIcon />
        </span>
      )}
      {camera && (
        <span role="img" aria-label="Camera is on" className="text-accent">
          <CameraIcon />
        </span>
      )}
      {sharing && (
        <span role="img" aria-label="Sharing your screen" className="text-accent">
          <ScreenIcon />
        </span>
      )}
      {hidden !== null && (
        <span
          role="img"
          aria-label={shield}
          title={shield}
          className={hidden ? 'text-ok' : 'text-danger'}
        >
          <ShieldIcon off={!hidden} />
        </span>
      )}
    </>
  );
}

/** The same in a small pill, for a title bar. */
export function CallStatesPill(props: Parameters<typeof CallStates>[0]) {
  return (
    <div
      data-testid="locked-pill"
      className="pill-glass h-7 gap-1.5 px-1.5 py-0 text-xs [&_svg]:size-4"
    >
      <CallStates {...props} />
    </div>
  );
}
