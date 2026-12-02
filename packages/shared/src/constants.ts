export const APP_NAME = 'HostBridge';

/** Origin of the packaged renderer (custom scheme registered by the desktop main process). */
export const APP_SCHEME = 'app';
export const APP_HOST = 'hostbridge';

/**
 * Room codes (ADR-0009): 10 characters from a 31-symbol alphabet without look-alike
 * characters (no 0, 1, I, L, O). About 49 bits of randomness.
 */
export const ROOM_CODE_LENGTH = 10;
export const ROOM_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** Settings defaults. Capture exclusion is on by default (decision D-04). */
export const DEFAULT_SETTINGS = {
  contentProtection: true,
} as const;
