import { describe, expect, it } from 'vitest';
import { fileStamp, formatHistory } from './format';

describe('formatHistory', () => {
  it('writes only the name with (mic) or (screen), then the text', () => {
    const text = formatHistory([
      { t: 1, kind: 'line', who: 'Ann', src: 'mic', text: 'Hello.' },
      { t: 2, kind: 'line', who: 'Ann', src: 'share', text: 'Movie sound' },
    ]);
    expect(text).toBe('Ann (mic): Hello.\nAnn (screen): Movie sound\n');
  });

  it('has no header, times or meeting line', () => {
    const text = formatHistory([{ t: 5, kind: 'line', who: 'A', src: 'mic', text: 'hi' }]);
    expect(text).not.toMatch(/HostBridge room|Meeting started|\[\d{2}:/);
  });

  it('keeps answers as plain Question and Answer lines', () => {
    const text = formatHistory([
      { t: 1, kind: 'answer', who: 'AI', src: 'mic', q: 'What is X?', text: 'X is Y.', model: 'm' },
    ]);
    expect(text).toBe('Question: What is X?\nAnswer: X is Y.\n');
  });

  it('makes a file stamp from a local time', () => {
    expect(fileStamp(new Date(2026, 11, 8, 20, 29, 5).getTime())).toBe('20261208-2029');
  });
});
