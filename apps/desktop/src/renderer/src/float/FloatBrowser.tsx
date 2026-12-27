import { useCallback, useEffect, useState } from 'react';
import {
  CLOSED_BROWSER_STATE,
  DEFAULT_FLOAT_PREFS,
  formatAccelerator,
  type BrowserBounds,
  type BrowserCommand,
  type FloatBrowserApi,
  type FloatIndicators,
} from '@hostbridge/shared';
import { BrowserPane } from '../components/BrowserPane';
import { CallStatesPill } from '../components/CallStates';
import { ClickThroughPill } from '../components/ClickThroughPill';
import { GlobeIcon, LockIcon, MinimizeIcon, SendIcon, TitleCloseIcon } from '../components/Icons';
import { WindowButton } from '../components/WindowButton';
import { setGlass } from '../hooks/useGlass';

const ignore = () => undefined;

/**
 * The browser in its own window: the same `BrowserPane`, under a thin bar that moves the window. The
 * bar always shows, because it holds the ways out; the icon's tooltip says which website this is.
 */
export function FloatBrowser({ bridge }: { bridge: FloatBrowserApi }) {
  const [state, setState] = useState(CLOSED_BROWSER_STATE);
  const [locked, setLocked] = useState(false);
  const [indicators, setIndicators] = useState<FloatIndicators | null>(null);
  useEffect(() => {
    let heard = false;
    const unsubscribe = bridge.onIndicators((next) => {
      heard = true;
      setIndicators(next);
    });
    void bridge
      .getIndicators()
      .then((next) => heard || setIndicators(next))
      .catch(ignore);
    return () => {
      heard = true;
      unsubscribe();
    };
  }, [bridge]);

  const plain = indicators?.plainPanels ?? DEFAULT_FLOAT_PREFS.plainPanels;
  useEffect(() => setGlass(plain ? 'off' : 'on'), [plain]);

  useEffect(() => {
    let current = true;
    const unsubscribe = bridge.onState(setState);
    void bridge
      .getState()
      .then((next) => current && setState(next))
      .catch(ignore);
    return () => {
      current = false;
      unsubscribe();
    };
  }, [bridge]);
  useEffect(() => bridge.onToggleLock(() => setLocked((on) => !on)), [bridge]);
  useEffect(() => {
    if (!locked) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLocked(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [locked]);

  const navigate = useCallback(
    (address: string) => bridge.navigate(address).catch(() => false),
    [bridge],
  );
  const command = useCallback(
    (value: BrowserCommand) => void bridge.command(value).catch(ignore),
    [bridge],
  );
  const setBounds = useCallback(
    (bounds: BrowserBounds) => void bridge.setBounds(bounds).catch(ignore),
    [bridge],
  );
  const lockLabel = locked ? 'Unlock (show the address bar)' : 'Lock (no address bar)';
  const close = () => void bridge.close().catch(ignore);
  const sending = state.pasteMode === 'send' && !['off', 'elsewhere'].includes(state.pasteStatus);

  return (
    <div className="flex h-dvh flex-col">
      <header className="titlebar-drag flex h-9 shrink-0 items-center gap-1 titlebar-glass pl-3 select-none">
        <span
          role="img"
          data-testid="website-host"
          aria-label={state.site ? `Browser, ${state.site}` : 'Browser'}
          title={state.site || 'HostBridge browser'}
          className="mr-1 shrink-0 text-muted [&_svg]:size-4.5"
        >
          <GlobeIcon />
        </span>
        {sending && (
          <span
            role="img"
            aria-label="Captions are sent to ChatGPT"
            title="Captions are sent to ChatGPT"
            className="text-accent [&_svg]:size-4"
          >
            <SendIcon />
          </span>
        )}
        {indicators?.clickThroughKey && (
          <ClickThroughPill keyName={formatAccelerator(indicators.clickThroughKey)} />
        )}
        <span className="flex-1" />
        <div className="titlebar-nodrag flex shrink-0 items-center gap-1">
          {indicators && (
            <CallStatesPill
              mic={indicators.mic}
              camera={indicators.camera}
              sharing={indicators.sharing}
              hidden={indicators.hidden}
            />
          )}
          <button
            type="button"
            onClick={() => setLocked((on) => !on)}
            aria-label={lockLabel}
            title={lockLabel}
            className="ctl-glass !h-7 !w-7 [&_svg]:size-4"
          >
            <LockIcon open={!locked} />
          </button>
        </div>
        <div className="flex self-stretch">
          {/* Out of the way, like minimizing: the browser goes back into the main window. */}
          <WindowButton
            label="Put back into HostBridge"
            onClick={() => void bridge.attach().catch(ignore)}
          >
            <MinimizeIcon />
          </WindowButton>
          <WindowButton label="Close browser" danger onClick={close}>
            <TitleCloseIcon />
          </WindowButton>
        </div>
      </header>
      <BrowserPane
        state={state}
        navigate={navigate}
        command={command}
        setBounds={setBounds}
        locked={locked}
        className="px-1 pb-1"
      />
    </div>
  );
}
