import { z } from 'zod';
import { roomCodeSchema } from './room-code';

/**
 * Owner room history: finished subtitle lines of rooms the user owns, kept only on
 * this PC (encrypted in main), off by default. The page sends entries to main and asks for counts,
 * a copy or an export; nothing here travels to other people.
 */

export const HISTORY_LIMITS = {
  /** Entries and plain-text bytes kept per room (oldest dropped first). */
  maxEntriesPerRoom: 2000,
  maxBytesPerRoom: 1024 * 1024,
  /** All history files together. */
  maxBytesTotal: 20 * 1024 * 1024,
  /** Entries older than this are deleted. */
  maxAgeMs: 24 * 60 * 60 * 1000,
  /** Entries in one append call. */
  maxAppendEntries: 50,
  maxTextLength: 4000,
  maxLiveCodes: 50,
} as const;

/**
 * `kind: 'answer'` with `q`, `qid`, `qt` and `model` was written only by older versions (AI answers);
 * such entries are still read, shown and exported.
 */
export const historyEntrySchema = z.object({
  /** Epoch ms when the line was finished. */
  t: z.number().int().nonnegative(),
  kind: z.enum(['line', 'answer']),
  /** Who spoke (display name), or the heading of an old answer. */
  who: z.string().max(100),
  src: z.enum(['mic', 'share']),
  text: z.string().max(HISTORY_LIMITS.maxTextLength),
  /** The question an answer replies to. */
  q: z.string().max(HISTORY_LIMITS.maxTextLength).optional(),
  /** Id of the question line an answer replies to (the page's line id), so the UI can pair them. */
  qid: z.number().int().nonnegative().optional(),
  /** Epoch ms of that question line. */
  qt: z.number().int().nonnegative().optional(),
  model: z.string().max(100).optional(),
});
export type HistoryEntry = z.infer<typeof historyEntrySchema>;

/** The session id groups entries of one stay in the room (random, made by the page). */
export const historySessionSchema = z.string().min(1).max(64);

export const historyAppendSchema = z.object({
  code: roomCodeSchema,
  session: historySessionSchema,
  entries: z.array(historyEntrySchema).min(1).max(HISTORY_LIMITS.maxAppendEntries),
});
export type HistoryAppend = z.infer<typeof historyAppendSchema>;

/**
 * get, summary, copy, export and delete all name one room. With `session` the call is about that one
 * meeting only (get, copy, export, delete); without it, about the whole room as before.
 */
export const historyRoomSchema = z.object({
  code: roomCodeSchema,
  session: historySessionSchema.optional(),
});

/** Rooms that still exist; this account's history of any other room is deleted. */
export const historyPruneSchema = z.object({
  liveCodes: z.array(roomCodeSchema).max(HISTORY_LIMITS.maxLiveCodes),
});

/**
 * One meeting of a room: a stay in the room, in the order the user joined. `start` is the time of
 * its first saved entry (shown as the meeting's date and time), `end` its last.
 */
export const historySessionSummarySchema = z.object({
  session: historySessionSchema,
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  count: z.number().int().min(0),
  /** How many of `count` are AI answers saved by older versions. */
  answers: z.number().int().min(0),
});
export type HistorySessionSummary = z.infer<typeof historySessionSummarySchema>;
export const historySessionsResultSchema = z.array(historySessionSummarySchema);

export const historyEntriesResultSchema = z.array(historyEntrySchema);
export const historySummarySchema = z.object({
  count: z.number().int().min(0),
  /** Plain-text size of the saved entries. */
  bytes: z.number().int().min(0),
  /** Epoch ms of the oldest and the newest entry; null when empty. */
  oldest: z.number().nullable(),
  newest: z.number().nullable(),
});
export type HistorySummary = z.infer<typeof historySummarySchema>;
export const historyCopyResultSchema = z.object({ count: z.number().int().min(0) });
export type HistoryCopyResult = z.infer<typeof historyCopyResultSchema>;
/** `saved` is false when there was nothing to save or the user cancelled the dialog. */
export const historyExportResultSchema = z.object({
  saved: z.boolean(),
  count: z.number().int().min(0),
});
export type HistoryExportResult = z.infer<typeof historyExportResultSchema>;

/** One saved line of a history file, after decryption (main only). */
export const historyBatchSchema = z.object({
  v: z.literal(1),
  account: z.string().min(1).max(128),
  code: roomCodeSchema,
  session: historySessionSchema,
  entries: z.array(historyEntrySchema),
});
export type HistoryBatch = z.infer<typeof historyBatchSchema>;

/** Subtitle preferences (plain values in the window settings file). */
export const subtitlePrefsSchema = z
  .object({
    autoCopyLines: z.boolean().default(true),
    /** Height of the captions: 0 is the bottom, 1 the top. Null until the person drags them. */
    captionPosition: z.number().min(0).max(1).nullable().default(null),
    /** Caption what the other people say. */
    subtitleOthers: z.boolean().default(true),
    /** Caption the sound of a screen they share. Older files have one switch for both. */
    subtitleOthersScreen: z.boolean().optional(),
    /** Subtitle your own microphone. Off by default. */
    subtitleMyVoice: z.boolean().default(false),
    /** Subtitle this PC's own sound (what you hear), with or without sharing. Off by default. */
    subtitleMySound: z.boolean().default(false),
    /** On by default (ADR-0021, amendment 2026-12-27): encrypted, this PC only, up to 24 hours. */
    saveHistory: z.boolean().default(true),
    /**
     * No question before saving. True for a new person, as saving starts on; false in files of older
     * versions, where turning it on still asks.
     */
    historyNoticeAccepted: z.boolean().default(true),
  })
  .transform((prefs) => ({
    ...prefs,
    subtitleOthersScreen: prefs.subtitleOthersScreen ?? prefs.subtitleOthers,
  }));
export type SubtitlePrefs = z.infer<typeof subtitlePrefsSchema>;
export const DEFAULT_SUBTITLE_PREFS: SubtitlePrefs = {
  autoCopyLines: true,
  captionPosition: null,
  subtitleOthers: true,
  subtitleOthersScreen: true,
  subtitleMyVoice: false,
  subtitleMySound: false,
  saveHistory: true,
  historyNoticeAccepted: true,
};

export const HISTORY_IPC = {
  append: 'history:append',
  get: 'history:get',
  sessions: 'history:sessions',
  summary: 'history:summary',
  copy: 'history:copy',
  export: 'history:export',
  delete: 'history:delete',
  prune: 'history:prune',
  deleteAll: 'history:delete-all',
  getSubtitlePrefs: 'prefs:get-subtitle',
  setSubtitlePrefs: 'prefs:set-subtitle',
} as const;

/** The `window.hostbridge.history` part. The account is known to main, never sent by the page. */
export interface HistoryApi {
  /** Saves entries of a room the user owns. Ignored (resolves) while saving is off or not signed in. */
  append(input: HistoryAppend): Promise<void>;
  /** The room's saved entries, oldest first; of one meeting when `session` is given. */
  get(code: string, session?: string): Promise<HistoryEntry[]>;
  /** The room's meetings, newest first. */
  sessions(code: string): Promise<HistorySessionSummary[]>;
  summary(code: string): Promise<HistorySummary>;
  /** Main copies the history (of one meeting when `session` is given) to the clipboard. */
  copy(code: string, session?: string): Promise<HistoryCopyResult>;
  /** Main opens a Save dialog and writes an unencrypted .txt file (one meeting with `session`). */
  exportTxt(code: string, session?: string): Promise<HistoryExportResult>;
  /** Deletes the whole room's history, or only one meeting's with `session`. */
  delete(code: string, session?: string): Promise<void>;
  /** Deletes this account's history of every room not in `liveCodes`. */
  prune(liveCodes: string[]): Promise<void>;
  /** Deletes every history file of this PC (all accounts). */
  deleteAll(): Promise<void>;
  getSubtitlePrefs(): Promise<SubtitlePrefs>;
  /** Turning saveHistory on is refused unless historyNoticeAccepted is (or becomes) true. */
  setSubtitlePrefs(prefs: SubtitlePrefs): Promise<SubtitlePrefs>;
}
