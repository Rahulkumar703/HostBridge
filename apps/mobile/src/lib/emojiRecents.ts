import { getItem, setItem } from './storage';
import { pushRecent } from './textEdit';

const KEY = 'hb.emoji.recent';

export async function loadRecents(): Promise<string[]> {
  const raw = await getItem(KEY);
  if (!raw) return [];
  try {
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((e): e is string => typeof e === 'string') : [];
  } catch {
    return [];
  }
}

export async function rememberEmoji(current: string[], emoji: string): Promise<string[]> {
  const next = pushRecent(current, emoji);
  await setItem(KEY, JSON.stringify(next));
  return next;
}
