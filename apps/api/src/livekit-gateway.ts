import { RoomServiceClient } from 'livekit-server-sdk';
import { ROOM_MAX_PARTICIPANTS } from '@hostbridge/shared';
import type { AppConfig } from './config';

export interface LiveParticipant {
  identity: string;
  name: string;
}

/**
 * What the API needs from the LiveKit server. A small interface so tests can use an in-memory
 * fake and the real server is touched in one place only.
 */
export interface LiveKitGateway {
  createRoom(code: string): Promise<void>;
  listParticipants(code: string): Promise<LiveParticipant[]>;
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

export function createLiveKitGateway(config: AppConfig): LiveKitGateway {
  const client = new RoomServiceClient(
    httpUrl(config.livekit.url),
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
    removeParticipant: (code, identity) =>
      ignoreNotFound(() => client.removeParticipant(code, identity)),
    deleteRoom: (code) => ignoreNotFound(() => client.deleteRoom(code)),
  };
}
