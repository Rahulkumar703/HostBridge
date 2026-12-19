import { emojiOnlyCount, emojiOnlyScale } from '@hostbridge/shared';

/** Static class names (Tailwind needs them whole; the CSP forbids inline styles). */
const SIZE_CLASS: Record<string, string> = {
  '3.2': 'text-[2.9rem] leading-[1.2]',
  '2.4': 'text-[2.15rem] leading-[1.2]',
  '1.7': 'text-[1.55rem] leading-[1.25]',
};

export interface EmojiOnlyLook {
  /** Number of emoji, 0 when the text is not emoji only. */
  count: number;
  scale: number;
  /** Font size and line height classes; empty for normal text. */
  sizeClass: string;
}

/** How to show a text message: large when it holds only emoji (like WhatsApp). */
export function emojiOnlyLook(text: string | null | undefined): EmojiOnlyLook {
  const count = emojiOnlyCount(text ?? '');
  const scale = emojiOnlyScale(count);
  return { count, scale, sizeClass: count > 0 ? (SIZE_CLASS[String(scale)] ?? '') : '' };
}
