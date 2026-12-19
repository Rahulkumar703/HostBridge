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
