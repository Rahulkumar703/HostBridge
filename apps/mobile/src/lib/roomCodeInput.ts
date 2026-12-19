import { formatRoomCode, plainRoomCode, ROOM_CODE_LENGTH } from '@hostbridge/shared';

/** What the box shows while typing or pasting: grouped with dashes, at most one full code. */
export function codeInputText(raw: string): string {
  return formatRoomCode(plainRoomCode(raw).slice(0, ROOM_CODE_LENGTH));
}

/** What goes to the API: upper case, no dashes. */
export function codeForApi(shown: string): string {
  return plainRoomCode(shown).slice(0, ROOM_CODE_LENGTH);
}
