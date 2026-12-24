import { buildJoinLink, formatRoomCode, type MyRoom, type Participant } from '@hostbridge/shared';

/** The LiveKit identity of a signed-in account (the room owner is always one). */
export function accountIdentity(userId: string): string {
  return `user:${userId}`;
}

/**
 * True when this account owns the room. The room metadata names the owner (written only by the
 * API), so this also works for an owner who joined by typing the code. The server still checks
 * every action.
 */
export function isRoomOwner(ownerIdentity: string | null | undefined, userId: string | null) {
  return !!userId && !!ownerIdentity && ownerIdentity === accountIdentity(userId);
}

// ------------------------------------------------------------------ permissions mapping

/** What the owner has switched off. Microphone and camera are permissions (allowed by default). */
export interface Permissions {
  allMicOff: boolean;
  allCamOff: boolean;
  micOff: readonly string[];
  camOff: readonly string[];
}

export const NO_PERMISSIONS: Permissions = {
  allMicOff: false,
  allCamOff: false,
  micOff: [],
  camOff: [],
};

export type Kind = 'mic' | 'cam';

function withId(list: readonly string[], id: string, on: boolean): string[] {
  const rest = list.filter((x) => x !== id);
  return on ? [...rest, id] : rest;
}

/** One person's permission turned off (`off` true) or given back. */
export function setOne(p: Permissions, kind: Kind, id: string, off: boolean): Permissions {
  return kind === 'mic'
    ? { ...p, micOff: withId(p.micOff, id, off) }
    : { ...p, camOff: withId(p.camOff, id, off) };
}

/** Everyone's permission turned off or given back (mirrors the server: all but the owner). */
export function setAll(
  p: Permissions,
  kind: Kind,
  off: boolean,
  people: readonly { identity: string }[],
): Permissions {
  const ids = off ? people.map((x) => x.identity) : [];
  return kind === 'mic'
    ? { ...p, allMicOff: off, micOff: ids }
    : { ...p, allCamOff: off, camOff: ids };
}

/** What LiveKit says one person may publish right now. */
export interface PersonPerm {
  identity: string;
  canMicrophone: boolean;
  canCamera: boolean;
}

/** Starting state of the sheet, read from the live grants (so reopening shows the truth). */
export function seedPermissions(people: readonly PersonPerm[]): Permissions {
  const micOff = people.filter((x) => !x.canMicrophone).map((x) => x.identity);
  const camOff = people.filter((x) => !x.canCamera).map((x) => x.identity);
  return {
    allMicOff: people.length > 0 && micOff.length === people.length,
    allCamOff: people.length > 0 && camOff.length === people.length,
    micOff,
    camOff,
  };
}

export function isOff(p: Permissions, kind: Kind, id: string): boolean {
  return (kind === 'mic' ? p.micOff : p.camOff).includes(id);
}

/** The people the owner can manage: everybody except the owner. */
export function others(people: readonly Participant[], ownerIdentity: string | null) {
  return people.filter((x) => x.identity !== ownerIdentity);
}

/** The request body for a microphone or camera change (`identity` absent means everyone). */
export function permissionBody(allowed: boolean, identity?: string) {
  return identity ? { identity, allowed } : { allowed };
}

// ------------------------------------------------------------------ room tile

/** What the participants endpoint adds to a room (it is the only place that has it). */
export interface RoomExtra {
  locked: boolean;
  chatClosed: boolean;
  /** People in the call now, the owner included. */
  count: number;
}

export interface RoomTileView {
  code: string;
  title: string;
  expiry: string;
  people: string;
  locked: boolean;
  chatClosed: boolean;
  shareText: string;
}

/**
 * The app came back to the foreground: reload the open rooms, since the owner's join moves a
 * room's end time (ADR-0009). States are React Native `AppState` values.
 */
export function cameToForeground(previous: string | null | undefined, next: string): boolean {
  return previous !== 'active' && next === 'active';
}

/** "Expires in 3h 20m", "Expires in 12m", "Expired". */
export function expiryText(expiresAt: string, now: Date): string {
  const ms = Date.parse(expiresAt) - now.getTime();
  if (!Number.isFinite(ms) || ms <= 0) return 'Expired';
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `Expires in ${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `Expires in ${h}h` : `Expires in ${h}h ${m}m`;
}

/** The text people get when the owner shares the room (code plus the app link). */
export function joinShareText(code: string): string {
  const link = buildJoinLink(code);
  return `Join my HostBridge room: ${formatRoomCode(code)}${link ? `\n${link}` : ''}`;
}

export function peopleText(count: number | undefined): string {
  if (count === undefined) return '';
  return count === 0
    ? 'Nobody in the call'
    : count === 1
      ? '1 person in the call'
      : `${count} people in the call`;
}

export function roomTileView(room: MyRoom, extra: RoomExtra | undefined, now: Date): RoomTileView {
  return {
    code: room.code,
    title: formatRoomCode(room.code),
    expiry: expiryText(room.expiresAt, now),
    people: peopleText(extra?.count),
    locked: extra?.locked ?? false,
    chatClosed: extra?.chatClosed ?? false,
    shareText: joinShareText(room.code),
  };
}

/** Flip one switch of a room tile without touching the rest. */
export function patchExtra(extra: RoomExtra | undefined, patch: Partial<RoomExtra>): RoomExtra {
  return { locked: false, chatClosed: false, count: 0, ...extra, ...patch };
}

// ------------------------------------------------------------------ messages

/** A plain message for a failed owner action (same wording as the desktop). */
export function hostActionMessage(status: number): string {
  if (status === 0) return 'Could not reach the service. Check your connection, then try again.';
  if (status === 401) return 'Your sign-in ended. Sign in again, then try again.';
  if (status === 403 || status === 404) {
    return 'Only the host of a live room can do that. The room may have ended.';
  }
  if (status === 400) return 'That change is not allowed.';
  if (status === 429) return 'Too many changes at once. Wait a moment, then try again.';
  return 'Could not reach the room. Try again in a moment.';
}

/** Why the call ended for a participant, in plain words; null for a normal leave. */
export function endNotice(reason: 'removed' | 'room-ended' | 'other'): string | null {
  if (reason === 'removed') return 'The owner removed you from this room.';
  if (reason === 'room-ended') return 'The owner ended this room.';
  return null;
}

export interface LocalPermissions {
  canMicrophone: boolean;
  canCamera: boolean;
}

/** LiveKit TrackSource numbers (protocol enum): camera and microphone. */
const SOURCE_CAMERA = 1;
const SOURCE_MICROPHONE = 2;

/** Sources a LiveKit grant allows. An empty or missing list means everything (no limit). */
export function readPermissions(
  sources: readonly number[] | undefined,
  canPublish = true,
): LocalPermissions {
  if (!canPublish) return { canMicrophone: false, canCamera: false };
  if (!sources || sources.length === 0) return { canMicrophone: true, canCamera: true };
  return {
    canMicrophone: sources.includes(SOURCE_MICROPHONE),
    canCamera: sources.includes(SOURCE_CAMERA),
  };
}

/** Lines to show when the owner changes what this person may do. */
export function permissionNotices(prev: LocalPermissions, next: LocalPermissions): string[] {
  const lines: string[] = [];
  if (prev.canMicrophone !== next.canMicrophone) {
    lines.push(
      next.canMicrophone
        ? 'The owner allowed your microphone.'
        : 'The owner turned off your microphone.',
    );
  }
  if (prev.canCamera !== next.canCamera) {
    lines.push(
      next.canCamera ? 'The owner allowed your camera.' : 'The owner turned off your camera.',
    );
  }
  return lines;
}

export function chatNoticeFor(prevClosed: boolean, closed: boolean): string | null {
  if (prevClosed === closed) return null;
  return closed ? 'The owner closed the chat.' : 'The owner reopened the chat.';
}
