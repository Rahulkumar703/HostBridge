import { createContext } from 'react';

/**
 * The room code whose saved subtitles the in-call chat may offer (Attach > Saved subtitles) for a
 * person who is not the room owner but joined from a direct call. Null: nothing to offer.
 */
export const HistoryCodeContext = createContext<string | null>(null);
