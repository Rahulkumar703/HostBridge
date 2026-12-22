import { emojiOnlyCount, emojiOnlyScale } from '@hostbridge/shared';

export const BASE_FONT = 16;

export interface BigEmojiStyle {
  fontSize: number;
  lineHeight: number;
}

/** Size for an emoji-only message, or null when the text has other characters. Pure and stable. */
export function bigEmojiStyle(text: string, base: number = BASE_FONT): BigEmojiStyle | null {
  const count = emojiOnlyCount(text);
  if (count <= 0) return null;
  const fontSize = Math.round(base * emojiOnlyScale(count));
  return { fontSize, lineHeight: Math.round(fontSize * 1.25) };
}
