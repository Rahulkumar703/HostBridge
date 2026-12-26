import { useEffect, useState, type ReactNode } from 'react';
import type { WindowControl } from '@hostbridge/shared';
import appIcon from '../assets/app-icon.png';
import { MaximizeIcon, MinimizeIcon, RestoreIcon, SendIcon, TitleCloseIcon } from './Icons';

const button =
  'titlebar-nodrag grid h-full w-12 place-items-center text-muted transition-colors hover:bg-fg/10 hover:text-fg';

/**
 * The window's own title bar (the system frame is off, D-24): app icon and name on the left, which
 * also drags the window (double-click maximizes), and minimize, maximize or restore, and close on
 * the right. It stays above every dialog and the full-window video, so the window can always be
 * moved and closed.
 */
export function TitleBar({
  clickThroughKey = null,
  site = '',
  sendingToChat = false,
  children,
}: {
  clickThroughKey?: string | null;
  /** Browser mode: where the open website really is. Its address bar hides itself. */
  site?: string;
  /** Subtitles are being sent to ChatGPT now. */
  sendingToChat?: boolean;
  /** Controls kept in the bar while the website covers everything below it (browser mode). */
  children?: ReactNode;
}) {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    let cancelled = false;
    window.hostbridge
      .getWindowState()
      .then((state) => {
        if (!cancelled) setMaximized(state.maximized);
      })
      .catch(() => undefined);
    const unsubscribe = window.hostbridge.onWindowState((state) => setMaximized(state.maximized));
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const control = (action: WindowControl) => () => {
    void window.hostbridge.controlWindow(action).catch(() => undefined);
  };

  return (
    <div className="fixed inset-x-0 top-0 z-[60] flex h-9 items-stretch justify-between titlebar-glass select-none">
      <div className="titlebar-drag flex min-w-0 flex-1 items-center gap-2 px-3">
        <img src={appIcon} alt="" width={20} height={20} className="h-5 w-5" draggable={false} />
        <span
          className={`truncate text-sm font-medium text-muted ${site || (clickThroughKey && children) ? 'max-[760px]:sr-only' : ''}`}
        >
          HostBridge
        </span>
        {site && (
          <span
            data-testid="website-host"
            title={site}
            className="flex min-w-0 items-center gap-1.5 text-sm text-fg [&_svg]:size-4 [&_svg]:shrink-0"
          >
            {sendingToChat && (
              <span
                role="img"
                aria-label="Subtitles are sent to ChatGPT"
                title="Subtitles are sent to ChatGPT"
                className="text-accent"
              >
                <SendIcon />
              </span>
            )}
            {/* Too long: the start is cut, because the end says whose site it is. */}
            <span className="min-w-0 truncate [direction:rtl]">
              <bdi dir="ltr">{site}</bdi>
            </span>
          </span>
        )}
        {clickThroughKey && (
          <span
            aria-live="polite"
            className="pill-glass ml-2 min-w-0 gap-1.5 px-2.5 py-0 text-xs text-accent"
          >
            <span className="truncate">Clicks pass through · {clickThroughKey} to turn off</span>
          </span>
        )}
      </div>
      {children && (
        <div className="titlebar-nodrag flex shrink-0 items-center gap-1 px-1">{children}</div>
      )}
      <div className="flex items-stretch">
        <button
          type="button"
          onClick={control('minimize')}
          aria-label="Minimize window"
          title="Minimize"
          className={button}
        >
          <MinimizeIcon />
        </button>
        <button
          type="button"
          onClick={control('toggleMaximize')}
          aria-label={maximized ? 'Restore window' : 'Maximize window'}
          title={maximized ? 'Restore' : 'Maximize'}
          className={button}
        >
          {maximized ? <RestoreIcon /> : <MaximizeIcon />}
        </button>
        <button
          type="button"
          onClick={control('close')}
          aria-label="Close window"
          title="Close"
          className={`${button} hover:!bg-danger hover:!text-bg`}
        >
          <TitleCloseIcon />
        </button>
      </div>
    </div>
  );
}
