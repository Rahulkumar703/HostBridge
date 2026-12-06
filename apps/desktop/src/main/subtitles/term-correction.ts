import { AMBIGUOUS_TERMS, BUILTIN_ENTRIES, CONTEXT_WORDS } from './term-dictionary';

export const MAX_USER_TERMS = 200;
export const MAX_USER_TERM_LENGTH = 60;
const MAX_PHRASE_WORDS = 4;
const MIN_FUZZY_LENGTH = 6;
const CONTEXT_WINDOW = 3;

export interface TermCorrector {
  correct(text: string): string;
}

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function validUserTerms(userTerms: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of userTerms) {
    if (out.length >= MAX_USER_TERMS) break;
    if (typeof raw !== 'string') continue;
    const t = raw.trim().replace(/\s+/g, ' ');
    if (t === '' || t.length > MAX_USER_TERM_LENGTH || CONTROL_CHARS.test(t)) continue;
    if (t.split(' ').length > MAX_PHRASE_WORDS) continue;
    const key = t.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

/** Built-in plus user canonical terms, for use as recognizer hotword phrases. */
export function termsToHotwords(userTerms: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const c of [...BUILTIN_ENTRIES.map((e) => e.canonical), ...validUserTerms(userTerms)]) {
    const k = c.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(c);
  }
  return out;
}

/** Rough sound-alike key: first letter kept, vowels dropped, similar consonants merged. */
export function soundKey(word: string): string {
  const w = word
    .toLowerCase()
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/[cq]/g, 'k')
    .replace(/z/g, 's')
    .replace(/w/g, 'v')
    .replace(/[^a-z0-9]/g, '');
  if (w === '') return '';
  const rest = w.slice(1).replace(/[aeiouyh]/g, '');
  return (w[0] + rest).replace(/(.)\1+/g, '$1');
}

/** Levenshtein distance, giving up (returns max + 1) once it must exceed max. */
export function boundedDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur: number[] = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const v = Math.min((prev[j] ?? 0) + 1, (cur[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length] ?? max + 1;
}

interface FuzzyTarget {
  readonly lower: string;
  readonly canonical: string;
  readonly sound: string;
}

function isDistinctForm(canonical: string): boolean {
  // Plain "Capitalized" words are matched only through explicit variants, so ordinary
  // English words are never capitalised by accident.
  const plain = canonical.charAt(0).toUpperCase() + canonical.slice(1).toLowerCase();
  return canonical !== plain;
}

const WORD_RE = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/su;

interface Tok {
  lead: string;
  core: string;
  lower: string;
  trail: string;
}

function tokenize(text: string): { toks: Tok[]; seps: string[]; head: string } {
  const toks: Tok[] = [];
  const seps: string[] = [];
  const re = /\S+/g;
  let last = 0;
  let head = '';
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (toks.length === 0) head = text.slice(0, m.index);
    else seps.push(text.slice(last, m.index));
    last = m.index + m[0].length;
    const p = WORD_RE.exec(m[0]);
    const core = p?.[2] ?? m[0];
    toks.push({ lead: p?.[1] ?? '', core, lower: core.toLowerCase(), trail: p?.[3] ?? '' });
  }
  seps.push(text.slice(last));
  return { toks, seps, head: toks.length === 0 ? text : head };
}

export function createTermCorrector(userTerms: readonly string[]): TermCorrector {
  const user = validUserTerms(userTerms);
  const exact = new Map<string, string>();
  const targets: FuzzyTarget[] = [];

  const addExact = (variant: string, canonical: string): void => {
    const k = variant.toLowerCase().replace(/\s+/g, ' ').trim();
    if (k === '' || k.split(' ').length > MAX_PHRASE_WORDS) return;
    if (!exact.has(k)) exact.set(k, canonical);
  };
  const addTarget = (canonical: string): void => {
    const lower = canonical.toLowerCase();
    if (/\s/.test(lower) || lower.length < MIN_FUZZY_LENGTH) return;
    targets.push({ lower, canonical, sound: soundKey(lower) });
  };

  // User terms first so they win over builtin on conflicts.
  for (const t of user) {
    addExact(t, t);
    addTarget(t);
  }
  for (const e of BUILTIN_ENTRIES) {
    if (isDistinctForm(e.canonical)) addExact(e.canonical, e.canonical);
    else if (e.canonical.includes(' ')) addExact(e.canonical, e.canonical);
    for (const v of e.variants) addExact(v, e.canonical);
    if (isDistinctForm(e.canonical) || e.canonical.includes(' ')) {
      addExact(e.canonical.replace(/[^A-Za-z0-9]/g, '').toLowerCase(), e.canonical);
    }
    if (isDistinctForm(e.canonical) || e.variants.length > 0) addTarget(e.canonical);
  }

  const fuzzyCache = new Map<string, string | null>();
  const fuzzy = (lower: string): string | null => {
    if (lower.length < MIN_FUZZY_LENGTH || !/^[a-z]+$/.test(lower)) return null;
    const hit = fuzzyCache.get(lower);
    if (hit !== undefined) return hit;
    const sound = soundKey(lower);
    let best: string | null = null;
    let bestD = 99;
    for (const t of targets) {
      if (t.lower[0] !== lower[0] || Math.abs(t.lower.length - lower.length) > 2) continue;
      const maxD = t.lower.length >= 9 ? 2 : 1;
      const d = boundedDistance(lower, t.lower, maxD);
      if (d > maxD || d === 0) continue;
      const soundOk = sound === t.sound;
      const ok = t.lower.length === 6 ? soundOk : t.lower.length >= 9 ? d === 1 || soundOk : true;
      if (ok && d < bestD) {
        best = t.canonical;
        bestD = d;
      }
    }
    if (fuzzyCache.size > 5000) fuzzyCache.clear();
    fuzzyCache.set(lower, best);
    return best;
  };

  const hasContext = (toks: Tok[], i: number): boolean => {
    for (
      let j = Math.max(0, i - CONTEXT_WINDOW);
      j <= Math.min(toks.length - 1, i + CONTEXT_WINDOW);
      j++
    ) {
      if (j !== i && CONTEXT_WORDS.has(toks[j]?.lower ?? '')) return true;
    }
    return false;
  };

  const correct = (text: string): string => {
    if (text === '') return text;
    const { toks, seps, head } = tokenize(text);
    if (toks.length === 0) return text;
    let out = head;
    let i = 0;
    while (i < toks.length) {
      let replaced = false;
      for (let n = Math.min(MAX_PHRASE_WORDS, toks.length - i); n >= 1 && !replaced; n--) {
        // A phrase may not span punctuation.
        let spans = true;
        for (let k = 0; k < n; k++) {
          const tk = toks[i + k];
          if (!tk || tk.core === '' || (k > 0 && tk.lead !== '') || (k < n - 1 && tk.trail !== ''))
            spans = false;
        }
        if (!spans) continue;
        const key = toks
          .slice(i, i + n)
          .map((t) => t.lower)
          .join(' ');
        let canon = exact.get(key);
        if (canon === undefined && n === 1) {
          const amb = AMBIGUOUS_TERMS[key];
          if (amb !== undefined && hasContext(toks, i)) canon = amb;
          else canon = fuzzy(key) ?? undefined;
        }
        if (canon === undefined) continue;
        const first = toks[i];
        const lastTok = toks[i + n - 1];
        out += (first?.lead ?? '') + canon + (lastTok?.trail ?? '') + (seps[i + n - 1] ?? '');
        i += n;
        replaced = true;
      }
      if (!replaced) {
        const t = toks[i];
        out += (t?.lead ?? '') + (t?.core ?? '') + (t?.trail ?? '') + (seps[i] ?? '');
        i++;
      }
    }
    return out;
  };

  return { correct };
}
