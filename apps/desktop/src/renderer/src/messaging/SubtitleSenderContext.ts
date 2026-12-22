import { createContext, useContext } from 'react';
import type { SubtitleSender } from './subtitleSender';

/**
 * The way to send subtitles into the room chat. It is provided only to signed-in people, so guests
 * (and signed-out users) get null and no button (ADR-0030).
 */
export const SubtitleSenderContext = createContext<SubtitleSender | null>(null);

export function useSubtitleSender(): SubtitleSender | null {
  return useContext(SubtitleSenderContext);
}
