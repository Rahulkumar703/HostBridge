import type { CameraQuality, ViewerQuality } from '@hostbridge/shared';
import type { RoomLike } from './types';
import { getVideoQualityPrefs } from './videoQualityPrefs';
import type { ScreenChoice, TileSource } from './videoQuality';

/** What the Quality popover shows (ADR-0031). Kept out of CallState, like the chat. */
export interface QualitySnapshot {
  /** Your camera. */
  camera: CameraQuality;
  /** Your screen share. */
  screen: ScreenChoice;
  /** The running share could not take the change live: it applies the next time you share. */
  screenNext: boolean;
  /** What you receive from everyone, unless a tile has its own choice. */
  viewer: ViewerQuality;
  /** Per-tile choices, keyed `cam:<id>` / `share:<id>`. */
  tiles: Readonly<Record<string, ViewerQuality>>;
}

/** Reached as `session.quality`. Read it with useSyncExternalStore(subscribe, getSnapshot). */
export interface CallQuality {
  subscribe(listener: () => void): () => void;
  /** The same object is returned until something changes. */
  getSnapshot(): QualitySnapshot;
  setCamera(quality: CameraQuality): Promise<void>;
  setScreen(choice: ScreenChoice): Promise<void>;
  setViewer(quality: ViewerQuality): void;
  /** One tile's own choice; null goes back to the global one. */
  setTile(key: string, quality: ViewerQuality | null): void;
  /** Asks the server for the layer one remote video should get (called by the tiles). */
  request(participantId: string, source: TileSource, quality: ViewerQuality): void;
}

export interface CallQualityDeps {
  room(): RoomLike | null;
  connected(): boolean;
  cameraOn(): boolean;
  sharing(): boolean;
  /** Runs a camera restart the session knows about (so it is not reported as a lost device). */
  runCameraRestart(run: () => Promise<void>): Promise<boolean>;
}

export class CallQualityStore implements CallQuality {
  private snapshot: QualitySnapshot;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly deps: CallQualityDeps) {
    this.snapshot = this.initial();
  }

  private initial(viewer: ViewerQuality = 'auto'): QualitySnapshot {
    const prefs = getVideoQualityPrefs();
    return {
      camera: prefs.camera,
      screen: prefs.screen,
      screenNext: false,
      viewer,
      tiles: {},
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): QualitySnapshot => this.snapshot;

  private patch(partial: Partial<QualitySnapshot>): void {
    this.snapshot = { ...this.snapshot, ...partial };
    for (const listener of [...this.listeners]) listener();
  }

  /** A new call starts from the saved defaults; the viewer choice is kept, tile choices are not. */
  reset(): void {
    this.snapshot = this.initial(this.snapshot.viewer);
    for (const listener of [...this.listeners]) listener();
  }

  /** Gives the room the current choices (after connecting; the camera is not restarted). */
  async applyTo(room: RoomLike): Promise<void> {
    const { camera, screen } = this.snapshot;
    await room.setCameraQuality?.(camera, false).catch(() => undefined);
    await room.setScreenQuality?.(screen, false).catch(() => undefined);
  }

  setCamera = async (quality: CameraQuality): Promise<void> => {
    this.patch({ camera: quality });
    const room = this.deps.room();
    if (!room?.setCameraQuality || !this.deps.connected()) return;
    const apply = room.setCameraQuality.bind(room);
    if (this.deps.cameraOn()) {
      await this.deps.runCameraRestart(() => apply(quality, true));
    } else {
      await apply(quality, false).catch(() => undefined);
    }
  };

  setScreen = async (choice: ScreenChoice): Promise<void> => {
    this.patch({ screen: choice, screenNext: false });
    const room = this.deps.room();
    if (!room?.setScreenQuality || !this.deps.connected()) return;
    const sharing = this.deps.sharing();
    try {
      const result = await room.setScreenQuality(choice, sharing);
      if (sharing && result === 'next' && this.snapshot.screen === choice) {
        this.patch({ screenNext: true });
      }
    } catch {
      if (sharing) this.patch({ screenNext: true });
    }
  };

  setViewer = (quality: ViewerQuality): void => {
    if (quality !== this.snapshot.viewer) this.patch({ viewer: quality });
  };

  setTile = (key: string, quality: ViewerQuality | null): void => {
    const tiles = { ...this.snapshot.tiles };
    if (quality === null) delete tiles[key];
    else tiles[key] = quality;
    this.patch({ tiles });
  };

  request = (participantId: string, source: TileSource, quality: ViewerQuality): void => {
    this.deps.room()?.setViewerQuality?.(participantId, source, quality);
  };
}
