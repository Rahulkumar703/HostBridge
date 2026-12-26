import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CLOSED_BROWSER_STATE,
  type BrowserApi,
  type BrowserBounds,
  type BrowserCommand,
  type BrowserState,
  type CaptionDrag,
  type CaptionView,
  type InAppKeymapAction,
} from '@hostbridge/shared';

/** The browser bridge from the preload API; null when the app has none (the feature is hidden). */
export function bridgeBrowser(): BrowserApi | null {
  const bridge = (window as { hostbridge?: { browser?: BrowserApi } }).hostbridge;
  return bridge?.browser ?? null;
}

export interface BrowserController {
  available: boolean;
  /** Browser mode is on. */
  active: boolean;
  state: BrowserState;
  open(): void;
  close(): void;
  navigate(address: string): Promise<boolean>;
  command(command: BrowserCommand): void;
  setBounds(bounds: BrowserBounds): void;
  setCaptions(captions: CaptionView): void;
  onCaptionDrag(listener: (drag: CaptionDrag) => void): () => void;
  /** The subtitle source of your own microphone, or null outside a call. */
  setOwnVoice(sourceId: string | null): void;
  onShortcut(listener: (action: InAppKeymapAction) => void): () => void;
}

const ignore = () => undefined;

export function useBrowser(): BrowserController {
  const [bridge] = useState(bridgeBrowser);
  const [state, setState] = useState<BrowserState>(CLOSED_BROWSER_STATE);
  const [active, setActive] = useState(false);
  const wanted = useRef(false);
  /** Main has reported it open since the last open(): only then a "closed" report ends the mode. */
  const seenOpen = useRef(false);

  const apply = useCallback((next: BrowserState) => {
    setState(next);
    if (next.open) seenOpen.current = true;
    else if (seenOpen.current) {
      seenOpen.current = false;
      wanted.current = false;
      setActive(false);
    }
  }, []);

  useEffect(() => {
    if (!bridge) return;
    let cancelled = false;
    const unsubscribe = bridge.onState(apply);
    bridge
      .getState()
      .then((next) => {
        if (!cancelled) setState(next);
      })
      .catch(ignore);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [bridge, apply]);

  const open = useCallback(() => {
    if (!bridge || wanted.current) return;
    wanted.current = true;
    seenOpen.current = false;
    setActive(true);
    bridge.open().then(
      (next) => {
        if (wanted.current) apply(next);
      },
      () => {
        wanted.current = false;
        setActive(false);
      },
    );
  }, [bridge, apply]);

  const close = useCallback(() => {
    if (!bridge || !wanted.current) return;
    wanted.current = false;
    seenOpen.current = false;
    setActive(false);
    setState((current) => ({ ...current, open: false }));
    void bridge.close().catch(ignore);
  }, [bridge]);

  const navigate = useCallback(
    (address: string) => bridge?.navigate(address).catch(() => false) ?? Promise.resolve(false),
    [bridge],
  );
  const command = useCallback(
    (value: BrowserCommand) => void bridge?.command(value).catch(ignore),
    [bridge],
  );
  const setBounds = useCallback(
    (bounds: BrowserBounds) => void bridge?.setBounds(bounds).catch(ignore),
    [bridge],
  );
  const setCaptions = useCallback(
    (captions: CaptionView) => void bridge?.setCaptions?.(captions).catch(ignore),
    [bridge],
  );
  const onCaptionDrag = useCallback(
    (listener: (drag: CaptionDrag) => void) => bridge?.onCaptionDrag?.(listener) ?? ignore,
    [bridge],
  );
  const setOwnVoice = useCallback(
    (sourceId: string | null) => void bridge?.setOwnVoice(sourceId).catch(ignore),
    [bridge],
  );
  const onShortcut = useCallback(
    (listener: (action: InAppKeymapAction) => void) => bridge?.onShortcut(listener) ?? ignore,
    [bridge],
  );

  return useMemo(
    () => ({
      available: bridge !== null,
      active,
      state,
      open,
      close,
      navigate,
      command,
      setBounds,
      setCaptions,
      onCaptionDrag,
      setOwnVoice,
      onShortcut,
    }),
    [
      bridge,
      active,
      state,
      open,
      close,
      navigate,
      command,
      setBounds,
      setCaptions,
      onCaptionDrag,
      setOwnVoice,
      onShortcut,
    ],
  );
}
