/** Fixed set of common emoji (no library): [character, spoken name]. */
export const EMOJI: readonly (readonly [string, string])[] = [
  ['😀', 'grinning face'],
  ['😂', 'laughing with tears'],
  ['🙂', 'smiling face'],
  ['😉', 'winking face'],
  ['😍', 'heart eyes'],
  ['😎', 'sunglasses'],
  ['🤔', 'thinking face'],
  ['😢', 'crying face'],
  ['😮', 'surprised face'],
  ['😴', 'sleepy face'],
  ['🙄', 'rolling eyes'],
  ['😅', 'nervous laugh'],
  ['👍', 'thumbs up'],
  ['👎', 'thumbs down'],
  ['👋', 'waving hand'],
  ['👏', 'clapping hands'],
  ['🙏', 'folded hands'],
  ['💪', 'strong arm'],
  ['🤝', 'handshake'],
  ['🎉', 'party popper'],
  ['❤️', 'red heart'],
  ['🔥', 'fire'],
  ['✨', 'sparkles'],
  ['💯', 'one hundred'],
  ['✅', 'check mark'],
  ['❌', 'cross mark'],
  ['👀', 'eyes'],
  ['☕', 'coffee'],
];

export type EmojiEntry = readonly [emoji: string, name: string];

export interface EmojiCategory {
  id: string;
  label: string;
  emoji: readonly EmojiEntry[];
}

/** More emoji for the phone picker. The first category is the same set the desktop picker shows. */
export const EMOJI_CATEGORIES: readonly EmojiCategory[] = [
  { id: 'common', label: 'Common', emoji: EMOJI },
  {
    id: 'faces',
    label: 'Faces',
    emoji: [
      ['😁', 'beaming face'],
      ['🤣', 'rolling on the floor laughing'],
      ['😊', 'smiling face with smiling eyes'],
      ['😇', 'angel face'],
      ['🥰', 'smiling face with hearts'],
      ['😘', 'face blowing a kiss'],
      ['😋', 'yummy face'],
      ['😜', 'winking face with tongue'],
      ['🤗', 'hugging face'],
      ['🤭', 'face with hand over mouth'],
      ['😏', 'smirking face'],
      ['😒', 'unamused face'],
      ['😔', 'pensive face'],
      ['😭', 'loudly crying face'],
      ['😡', 'angry face'],
      ['😱', 'screaming face'],
      ['😳', 'flushed face'],
      ['🥺', 'pleading face'],
      ['😬', 'grimacing face'],
      ['🤯', 'exploding head'],
      ['🥳', 'partying face'],
      ['🤒', 'sick face'],
      ['😷', 'face with mask'],
      ['🫡', 'saluting face'],
    ],
  },
  {
    id: 'hands',
    label: 'Hands',
    emoji: [
      ['👌', 'ok hand'],
      ['✌️', 'victory hand'],
      ['🤞', 'crossed fingers'],
      ['🤟', 'love you gesture'],
      ['🤘', 'sign of the horns'],
      ['👈', 'pointing left'],
      ['👉', 'pointing right'],
      ['👆', 'pointing up'],
      ['👇', 'pointing down'],
      ['✋', 'raised hand'],
      ['🖐️', 'hand with fingers splayed'],
      ['🤙', 'call me hand'],
      ['🫶', 'heart hands'],
      ['🙌', 'raising hands'],
      ['🤲', 'palms up together'],
      ['✍️', 'writing hand'],
    ],
  },
  {
    id: 'hearts',
    label: 'Hearts',
    emoji: [
      ['🧡', 'orange heart'],
      ['💛', 'yellow heart'],
      ['💚', 'green heart'],
      ['💙', 'blue heart'],
      ['💜', 'purple heart'],
      ['🖤', 'black heart'],
      ['🤍', 'white heart'],
      ['💔', 'broken heart'],
      ['💕', 'two hearts'],
      ['💖', 'sparkling heart'],
      ['💘', 'heart with arrow'],
      ['💋', 'kiss mark'],
    ],
  },
  {
    id: 'nature',
    label: 'Nature',
    emoji: [
      ['🐶', 'dog face'],
      ['🐱', 'cat face'],
      ['🦊', 'fox'],
      ['🐻', 'bear'],
      ['🐼', 'panda'],
      ['🦁', 'lion'],
      ['🐸', 'frog'],
      ['🐵', 'monkey face'],
      ['🦄', 'unicorn'],
      ['🐢', 'turtle'],
      ['🌸', 'cherry blossom'],
      ['🌹', 'rose'],
      ['🌻', 'sunflower'],
      ['🌲', 'evergreen tree'],
      ['🌈', 'rainbow'],
      ['⭐', 'star'],
      ['🌙', 'crescent moon'],
      ['☀️', 'sun'],
      ['⛅', 'sun behind cloud'],
      ['❄️', 'snowflake'],
    ],
  },
  {
    id: 'food',
    label: 'Food',
    emoji: [
      ['🍎', 'red apple'],
      ['🍌', 'banana'],
      ['🍓', 'strawberry'],
      ['🍕', 'pizza'],
      ['🍔', 'hamburger'],
      ['🍟', 'french fries'],
      ['🌮', 'taco'],
      ['🍜', 'steaming bowl'],
      ['🍣', 'sushi'],
      ['🍩', 'doughnut'],
      ['🍪', 'cookie'],
      ['🎂', 'birthday cake'],
      ['🍫', 'chocolate bar'],
      ['🍺', 'beer mug'],
      ['🍷', 'wine glass'],
      ['🍵', 'cup of tea'],
    ],
  },
  {
    id: 'things',
    label: 'Things',
    emoji: [
      ['📱', 'mobile phone'],
      ['💻', 'laptop'],
      ['🎧', 'headphones'],
      ['🎤', 'microphone'],
      ['📷', 'camera'],
      ['🎬', 'clapper board'],
      ['🎮', 'video game'],
      ['⚽', 'soccer ball'],
      ['🏀', 'basketball'],
      ['🎵', 'musical note'],
      ['📞', 'telephone receiver'],
      ['💡', 'light bulb'],
      ['🔒', 'locked'],
      ['🔑', 'key'],
      ['📌', 'pushpin'],
      ['📎', 'paperclip'],
      ['🚗', 'car'],
      ['✈️', 'airplane'],
      ['🏠', 'house'],
      ['🎁', 'wrapped gift'],
    ],
  },
];

/** Emoji whose spoken name contains every word of `query` (case-insensitive). Empty query: none. */
export function searchEmoji(query: string): EmojiEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const seen = new Set<string>();
  const found: EmojiEntry[] = [];
  for (const category of EMOJI_CATEGORIES) {
    for (const entry of category.emoji) {
      if (seen.has(entry[0])) continue;
      if (words.every((w) => entry[1].includes(w))) {
        seen.add(entry[0]);
        found.push(entry);
      }
    }
  }
  return found;
}

// Emoji-only detection without regex Unicode property escapes (Hermes on the phone may lack them):
// the known emoji strings are removed greedily; text is "emoji only" when nothing else is left.
const EMOJI_JOINERS = /[\u200d\ufe0f\ufe0e\u{1f3fb}-\u{1f3ff}\s]/gu;
let emojiByLength: string[] | null = null;
function knownEmoji(): string[] {
  if (!emojiByLength) {
    const set = new Set<string>();
    for (const [e] of EMOJI) set.add(e.replace(EMOJI_JOINERS, ''));
    for (const cat of EMOJI_CATEGORIES)
      for (const [e] of cat.emoji) set.add(e.replace(EMOJI_JOINERS, ''));
    emojiByLength = [...set].filter(Boolean).sort((a, b) => b.length - a.length);
  }
  return emojiByLength;
}

/**
 * How many emoji a message contains when it has ONLY emoji (and spaces), else 0.
 * Used to show emoji-only messages large, like WhatsApp (1 to 3 emoji biggest).
 */
export function emojiOnlyCount(text: string): number {
  const cleaned = text.replace(EMOJI_JOINERS, '');
  if (!cleaned) return 0;
  const known = knownEmoji();
  let rest = cleaned;
  let count = 0;
  while (rest) {
    const hit = known.find((e) => rest.startsWith(e));
    if (!hit) return 0;
    rest = rest.slice(hit.length);
    count += 1;
    if (count > 30) return 0;
  }
  return count;
}

/** Font scale for an emoji-only message: 1 emoji largest, 2-3 large, 4+ medium, text normal. */
export function emojiOnlyScale(count: number): number {
  if (count <= 0) return 1;
  if (count === 1) return 3.2;
  if (count <= 3) return 2.4;
  return 1.7;
}
