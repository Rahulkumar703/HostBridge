import { RoomServiceClient, TrackSource, type ParticipantInfo } from 'livekit-server-sdk';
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
  /**
   * Makes one person's microphone and camera rights match, keeping every other permission.
   * Writes nothing when they already do.
   */
  setMediaPermissions(
    code: string,
    identity: string,
    rights: { mic: boolean; camera: boolean },
  ): Promise<void>;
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

type Permission = ParticipantInfo['permission'];

/** What a person may publish now. LiveKit's empty list means everything, unless publishing is off. */
function sourcesOf(permission: Permission): TrackSource[] {
  if (!permission) return ALL_SOURCES;
  if (!permission.canPublish) return [];
  return permission.canPublishSources.length === 0 ? ALL_SOURCES : permission.canPublishSources;
}

/** The sources after one of them is allowed or forbidden. */
function withSource(sources: TrackSource[], source: TrackSource, allowed: boolean): TrackSource[] {
  const without = sources.filter((item) => item !== source);
  return allowed ? [...without, source] : without;
}

/**
 * A grant for exactly these sources. With none left, publishing itself is off: an empty list alone
 * would mean "everything allowed". Chat (data) has its own right and is not touched by this.
 */
export function publishGrant(sources: TrackSource[]) {
  return { canPublish: sources.length > 0, canPublishSources: sources };
}

export function createLiveKitGateway(config: AppConfig): LiveKitGateway {
  const client = new RoomServiceClient(
    httpUrl(config.livekit.internalUrl ?? config.livekit.url),
    config.livekit.apiKey,
    config.livekit.apiSecret,
  );
  /** updateParticipant replaces the whole permission: the chat (data) right is kept as it is now. */
  const setSources = (
    code: string,
    identity: string,
    permission: Permission,
    sources: TrackSource[],
  ) =>
    client.updateParticipant(code, identity, undefined, {
      canSubscribe: true,
      // Unknown permission: no data rights (the safe side, the owner can have closed the chat).
      canPublishData: permission?.canPublishData ?? false,
      ...publishGrant(sources),
    });
  /** Mutes a microphone that is running (only ever muting, never unmuting). */
  const muteMicrophone = async (code: string, person: ParticipantInfo) => {
    for (const track of person.tracks) {
      if (track.source === TrackSource.MICROPHONE && !track.muted) {
        await client.mutePublishedTrack(code, person.identity, track.sid, true);
      }
    }
  };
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
          return {
            identity: p.identity,
            sharing: p.tracks.some((t) => t.source === TrackSource.SCREEN_SHARE),
            canShare: sourcesOf(p.permission).includes(TrackSource.SCREEN_SHARE),
          };
        });
      } catch (error) {
        if ((error as { status?: number }).status === 404) return [];
        throw error;
      }
    },
    setScreenSharePermission: (code, identity, allowed) =>
      ignoreNotFound(async () => {
        const { permission } = await client.getParticipant(code, identity);
        // Microphone and camera stay as they are (the owner can have switched them off).
        const share = [TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO];
        const others = sourcesOf(permission).filter((source) => !share.includes(source));
        await setSources(code, identity, permission, allowed ? [...others, ...share] : others);
      }),
    setMicrophonePermission: (code, identity, allowed) =>
      ignoreNotFound(async () => {
        const person = await client.getParticipant(code, identity);
        const sources = withSource(sourcesOf(person.permission), TrackSource.MICROPHONE, allowed);
        await setSources(code, identity, person.permission, sources);
        if (!allowed) await muteMicrophone(code, person);
      }),
    setCameraPermission: (code, identity, allowed) =>
      ignoreNotFound(async () => {
        const { permission } = await client.getParticipant(code, identity);
        const sources = withSource(sourcesOf(permission), TrackSource.CAMERA, allowed);
        await setSources(code, identity, permission, sources);
      }),
    setMediaPermissions: (code, identity, rights) =>
      ignoreNotFound(async () => {
        const person = await client.getParticipant(code, identity);
        const now = sourcesOf(person.permission);
        const same =
          now.includes(TrackSource.MICROPHONE) === rights.mic &&
          now.includes(TrackSource.CAMERA) === rights.camera;
        if (same) return;
        const mic = withSource(now, TrackSource.MICROPHONE, rights.mic);
        const sources = withSource(mic, TrackSource.CAMERA, rights.camera);
        await setSources(code, identity, person.permission, sources);
        if (!rights.mic) await muteMicrophone(code, person);
      }),
    setDataPublishPermission: (code, identity, allowed) =>
      ignoreNotFound(async () => {
        const current = (await client.getParticipant(code, identity)).permission;
        await client.updateParticipant(code, identity, undefined, {
          canSubscribe: true,
          canPublishData: allowed,
          // Everything else exactly as it is.
          canPublish: current?.canPublish ?? true,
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
