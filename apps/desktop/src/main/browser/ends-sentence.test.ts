import { describe, expect, it } from 'vitest';
import { endsSentence } from './ends-sentence';

describe('endsSentence', () => {
  it.each(['Done.', 'Why?', 'Stop!', 'क्या हुआ।', '什么？', 'and so…', 'He said "no." ', '(yes!)'])(
    'is true for %s',
    (text) => expect(endsSentence(text)).toBe(true),
  );

  it.each(['the difference between', 'one, two,', 'version 1.5 of', ''])(
    'is false for %j',
    (text) => expect(endsSentence(text)).toBe(false),
  );
});
