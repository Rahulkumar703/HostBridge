import {
  createRoomResponseSchema,
  myRoomsResponseSchema,
  participantsResponseSchema,
  type CreateRoomResponse,
  type MyRoom,
  type Participant,
} from '@hostbridge/shared';
import { apiRequest } from './apiClient';

/** What the owner's screens use. Tests supply a fake. */
export interface RoomsApi {
  createRoom(accessToken: string): Promise<CreateRoomResponse>;
  listMyRooms(accessToken: string): Promise<MyRoom[]>;
  listParticipants(code: string, accessToken: string): Promise<Participant[]>;
  removeParticipant(code: string, identity: string, accessToken: string): Promise<void>;
  endRoom(code: string, accessToken: string): Promise<void>;
  /** Whether new people may join, and whether only the owner may chat (owner only). */
  getRoomState(code: string, accessToken: string): Promise<RoomState>;
  setRoomLocked(code: string, locked: boolean, accessToken: string): Promise<void>;
  setChatClosed(code: string, closed: boolean, accessToken: string): Promise<void>;
  /** Allow or stop microphones for one person, or for everyone but the owner (owner only). Allowing never switches one on. */
  setMicrophoneAllowed(
    code: string,
    allowed: boolean,
    accessToken: string,
    identity?: string,
  ): Promise<void>;
  /** Allow or stop cameras for one person, or for everyone but the owner (owner only). */
  setCameraAllowed(
    code: string,
    allowed: boolean,
    accessToken: string,
    identity?: string,
  ): Promise<void>;
}

export interface RoomState {
  locked: boolean;
  chatClosed: boolean;
}

export function createRoomsApi(getApiUrl: () => Promise<string>): RoomsApi {
  return {
    async createRoom(accessToken) {
      const data = await apiRequest({
        apiUrl: await getApiUrl(),
        path: '/rooms',
        method: 'POST',
        accessToken,
      });
      return createRoomResponseSchema.parse(data);
    },
    async listMyRooms(accessToken) {
      const data = await apiRequest({
        apiUrl: await getApiUrl(),
        path: '/rooms',
        accessToken,
      });
      return myRoomsResponseSchema.parse(data);
    },
    async listParticipants(code, accessToken) {
      const data = await apiRequest({
        apiUrl: await getApiUrl(),
        path: `/rooms/${encodeURIComponent(code)}/participants`,
        accessToken,
      });
      return participantsResponseSchema.parse(data).participants;
    },
    async removeParticipant(code, identity, accessToken) {
      await apiRequest({
        apiUrl: await getApiUrl(),
        path: `/rooms/${encodeURIComponent(code)}/remove`,
        method: 'POST',
        body: { identity },
        accessToken,
      });
    },
    async endRoom(code, accessToken) {
      await apiRequest({
        apiUrl: await getApiUrl(),
        path: `/rooms/${encodeURIComponent(code)}/end`,
        method: 'POST',
        accessToken,
      });
    },
    async getRoomState(code, accessToken) {
      const data = await apiRequest({
        apiUrl: await getApiUrl(),
        path: `/rooms/${encodeURIComponent(code)}/participants`,
        accessToken,
      });
      const record =
        typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : {};
      return { locked: record['locked'] === true, chatClosed: record['chatClosed'] === true };
    },
    async setRoomLocked(code, locked, accessToken) {
      await apiRequest({
        apiUrl: await getApiUrl(),
        path: `/rooms/${encodeURIComponent(code)}/lock`,
        method: 'POST',
        body: { locked },
        accessToken,
      });
    },
    async setMicrophoneAllowed(code, allowed, accessToken, identity) {
      await apiRequest({
        apiUrl: await getApiUrl(),
        path: `/rooms/${encodeURIComponent(code)}/microphone`,
        method: 'POST',
        body: identity ? { identity, allowed } : { allowed },
        accessToken,
      });
    },
    async setCameraAllowed(code, allowed, accessToken, identity) {
      await apiRequest({
        apiUrl: await getApiUrl(),
        path: `/rooms/${encodeURIComponent(code)}/camera`,
        method: 'POST',
        body: identity ? { identity, allowed } : { allowed },
        accessToken,
      });
    },
    async setChatClosed(code, closed, accessToken) {
      await apiRequest({
        apiUrl: await getApiUrl(),
        path: `/rooms/${encodeURIComponent(code)}/chat`,
        method: 'POST',
        body: { closed },
        accessToken,
      });
    },
  };
}
