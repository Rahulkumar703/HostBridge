import {
  createRoomResponseSchema,
  participantsResponseSchema,
  type CreateRoomResponse,
  type Participant,
} from '@hostbridge/shared';
import { apiRequest } from './apiClient';

/** What the owner's screens use. Tests supply a fake. */
export interface RoomsApi {
  createRoom(accessToken: string): Promise<CreateRoomResponse>;
  listParticipants(code: string, accessToken: string): Promise<Participant[]>;
  removeParticipant(code: string, identity: string, accessToken: string): Promise<void>;
  endRoom(code: string, accessToken: string): Promise<void>;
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
  };
}
