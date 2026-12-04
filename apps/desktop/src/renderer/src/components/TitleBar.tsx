import { useEffect, useState } from 'react';
import type { WindowControl } from '@hostbridge/shared';
import appIcon from '../assets/app-icon.png';
import { MaximizeIcon, MinimizeIcon, RestoreIcon, TitleCloseIcon } from './Icons';

const button =
  'titlebar-nodrag grid h-full w-12 place-items-center text-muted transition-colors hover:bg-surface-2 hover:text-fg';

/**
 * The window's own title bar (the system frame is off, D-24): app icon and name on the left, which
 * also drags the window (double-click maximizes), and minimize, maximize or restore, and close on
 * the right. It stays above every dialog and the full-window video, so the window can always be
 * moved and closed.
 */
export function TitleBar({ clickThroughKey = null }: { clickThroughKey?: string | null }) {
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
    <div className="fixed inset-x-0 top-0 z-[60] flex h-9 items-stretch justify-between border-b border-line bg-bg select-none">
      <div className="titlebar-drag flex min-w-0 flex-1 items-center gap-2 px-3">
        <img src={appIcon} alt="" width={20} height={20} className="h-5 w-5" draggable={false} />
        <span className="truncate text-sm font-medium text-muted">HostBridge</span>
        {clickThroughKey && (
          <span
            aria-live="polite"
            className="pill ml-2 shrink-0 gap-1.5 px-2.5 py-0 text-xs text-accent"
          >
            Clicks pass through · {clickThroughKey} to turn off
          </span>
        )}
      </div>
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
