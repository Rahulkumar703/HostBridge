import { RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import { ROOM_MAX_PARTICIPANTS } from '@hostbridge/shared';
import type { AppConfig } from './config';

export interface LiveParticipant {
  identity: string;
  name: string;
}

/** Who is sharing a screen right now and who may still start one. */
export interface ShareState {
  identity: string;
  sharing: boolean;
  canShare: boolean;
}

/**
 * What the API needs from the LiveKit server. A small interface so tests can use an in-memory
 * fake and the real server is touched in one place only.
 */
export interface LiveKitGateway {
  createRoom(code: string): Promise<void>;
  listParticipants(code: string): Promise<LiveParticipant[]>;
  /** Live state of every participant, read from the server (never a counter). */
  listShareStates(code: string): Promise<ShareState[]>;
  /**
   * Allow or forbid screen-share publishing for one person. Forbidding also unpublishes a share
   * they are running (verified against LiveKit, REALTIME_ARCHITECTURE.md section 6).
   */
  setScreenSharePermission(code: string, identity: string, allowed: boolean): Promise<void>;
  /** The room metadata text ('' when none, or when the room does not exist). */
  /**
   * Allow or forbid data publishing (chat) for one person, keeping every other permission
   * (including the share sources) as it is. Used when the owner closes or reopens the chat.
   */
  setDataPublishPermission(code: string, identity: string, allowed: boolean): Promise<void>;
  /**
   * Allow or forbid microphone publishing for one person, keeping every other permission.
   * Forbidding also mutes a microphone that is running. Allowing never switches one on (the
   * person does that themselves; remote unmute stays off in LiveKit on purpose).
   */
  setMicrophonePermission(code: string, identity: string, allowed: boolean): Promise<void>;
  /**
   * Allow or forbid camera publishing for one person, keeping every other permission. Forbidding
   * also stops a camera that is running.
   */
  setCameraPermission(code: string, identity: string, allowed: boolean): Promise<void>;
  getRoomMetadata(code: string): Promise<string>;
  setRoomMetadata(code: string, metadata: string): Promise<void>;
  removeParticipant(code: string, identity: string): Promise<void>;
  deleteRoom(code: string): Promise<void>;
}

/** The server API lives on http(s); clients use ws(s). */
function httpUrl(wsUrl: string): string {
  return wsUrl.replace(/^ws/, 'http');
}

/** LiveKit answers "not found" for rooms and people that are already gone: that is fine. */
async function ignoreNotFound(action: () => Promise<unknown>): Promise<void> {
  try {
    await action();
  } catch (error) {
    const status = (error as { status?: number }).status;
    const code = (error as { code?: string }).code;
    if (status === 404 || code === 'not_found') return;
    throw error;
  }
}

const ALL_SOURCES = [
  TrackSource.MICROPHONE,
  TrackSource.CAMERA,
  TrackSource.SCREEN_SHARE,
  TrackSource.SCREEN_SHARE_AUDIO,
];

/** An empty or unknown source list means every source is allowed. */
function sourceAllowed(sources: TrackSource[] | undefined, source: TrackSource): boolean {
  return !sources || sources.length === 0 || sources.includes(source);
}
const cameraAllowed = (sources: TrackSource[] | undefined) =>
  sourceAllowed(sources, TrackSource.CAMERA);
const micAllowed = (sources: TrackSource[] | undefined) =>
  sourceAllowed(sources, TrackSource.MICROPHONE);

/** The sources after one of them is allowed or forbidden; an empty list is spelled out first. */
function withSource(
  sources: TrackSource[] | undefined,
  source: TrackSource,
  allowed: boolean,
): TrackSource[] {
  const base = !sources || sources.length === 0 ? ALL_SOURCES : sources;
  const without = base.filter((item) => item !== source);
  return allowed ? [...without, source] : without;
}

export function createLiveKitGateway(config: AppConfig): LiveKitGateway {
  const client = new RoomServiceClient(
    httpUrl(config.livekit.internalUrl ?? config.livekit.url),
    config.livekit.apiKey,
    config.livekit.apiSecret,
  );
  return {
    async createRoom(code) {
      await client.createRoom({
        name: code,
        maxParticipants: ROOM_MAX_PARTICIPANTS,
        // An unused room closes by itself after 10 minutes.
        emptyTimeout: 600,
      });
    },
    async listParticipants(code) {
      try {
        const list = await client.listParticipants(code);
        return list.map((p) => ({ identity: p.identity, name: p.name }));
      } catch (error) {
        const status = (error as { status?: number }).status;
        if (status === 404) return [];
        throw error;
      }
    },
    async listShareStates(code) {
      try {
        const list = await client.listParticipants(code);
        return list.map((p) => {
          const sources = p.permission?.canPublishSources ?? [];
          return {
            identity: p.identity,
            sharing: p.tracks.some((t) => t.source === TrackSource.SCREEN_SHARE),
            // An empty list means every source is allowed.
            canShare: sources.length === 0 || sources.includes(TrackSource.SCREEN_SHARE),
          };
        });
      } catch (error) {
        if ((error as { status?: number }).status === 404) return [];
        throw error;
      }
    },
    setScreenSharePermission: (code, identity, allowed) =>
      ignoreNotFound(async () => {
        const current = (await client.getParticipant(code, identity)).permission;
        await client.updateParticipant(code, identity, undefined, {
          canSubscribe: true,
          canPublish: true,
          // updateParticipant replaces the whole permission: keep the data (chat) permission as
          // it is now, because the owner can have closed the chat (ADR-0015).
          // Unknown permission: no data rights (the safe side).
          canPublishData: current?.canPublishData ?? false,
          // Keep the microphone and camera rights as they are (the owner can have switched them off).
          canPublishSources: [
            ...(micAllowed(current?.canPublishSources) ? [TrackSource.MICROPHONE] : []),
            ...(cameraAllowed(current?.canPublishSources) ? [TrackSource.CAMERA] : []),
            ...(allowed ? [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO] : []),
          ],
        });
      }),
    setMicrophonePermission: (code, identity, allowed) =>
      ignoreNotFound(async () => {
        const person = await client.getParticipant(code, identity);
        const current = person.permission;
        await client.updateParticipant(code, identity, undefined, {
          canSubscribe: true,
          canPublish: true,
          canPublishData: current?.canPublishData ?? false,
          canPublishSources: withSource(
            current?.canPublishSources,
            TrackSource.MICROPHONE,
            allowed,
          ),
        });
        if (allowed) return;
        for (const track of person.tracks) {
          // Mute a running microphone now (only ever muting, never unmuting).
          if (track.source === TrackSource.MICROPHONE && !track.muted) {
            await client.mutePublishedTrack(code, identity, track.sid, true);
          }
        }
      }),
    setCameraPermission: (code, identity, allowed) =>
      ignoreNotFound(async () => {
        const current = (await client.getParticipant(code, identity)).permission;
        await client.updateParticipant(code, identity, undefined, {
          canSubscribe: true,
          canPublish: true,
          canPublishData: current?.canPublishData ?? false,
          canPublishSources: withSource(current?.canPublishSources, TrackSource.CAMERA, allowed),
        });
      }),
    setDataPublishPermission: (code, identity, allowed) =>
      ignoreNotFound(async () => {
        const current = (await client.getParticipant(code, identity)).permission;
        await client.updateParticipant(code, identity, undefined, {
          canSubscribe: true,
          canPublish: true,
          canPublishData: allowed,
          // Keep the share sources exactly as they are (an empty list means all).
          canPublishSources: current?.canPublishSources ?? [],
        });
      }),
    async getRoomMetadata(code) {
      const [room] = await client.listRooms([code]);
      return room?.metadata ?? '';
    },
    setRoomMetadata: (code, metadata) =>
      ignoreNotFound(() => client.updateRoomMetadata(code, metadata)),
    removeParticipant: (code, identity) =>
      ignoreNotFound(() => client.removeParticipant(code, identity)),
    deleteRoom: (code) => ignoreNotFound(() => client.deleteRoom(code)),
  };
}
