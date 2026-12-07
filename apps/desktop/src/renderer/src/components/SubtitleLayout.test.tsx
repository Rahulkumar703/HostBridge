// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { SubtitlesApi } from '../hooks/useSubtitles';
import { SubtitleBar } from './SubtitleControls';

function subs(count: number): SubtitlesApi {
  const noop = () => undefined;
  return {
    available: true,
    enabled: true,
    status: { state: 'on' },
    lines: Array.from({ length: count }, (_, i) => ({
      id: i + 1,
      sourceId: 'mic:ann',
      text: `Line ${i + 1}`,
      final: true,
      color: 0,
      seq: i + 1,
    })),
    listening: [],
    shareSound: true,
    voices: true,
    setEnabled: noop,
    setShareSound: noop,
    setVoices: noop,
    isIdle: () => true,
    pushPcm: noop,
    copyAll: async () => true,
    copyLine: async () => true,
    autoCopiedId: null,
  };
}

afterEach(cleanup);

describe('Subtitle box layout', () => {
  it('is bounded below the call area so it cannot cover the controls, and the list scrolls', () => {
    render(<SubtitleBar subtitles={subs(200)} nameOf={(id) => id} />);
    const box = screen.getByRole('region', { name: 'Subtitles' });
    expect(box.className).toContain('max-h-[calc(100%-4.5rem)]');
    expect(box.className).toContain('overflow-hidden');
    expect(box.className).not.toMatch(/\b(absolute|fixed|z-\d+)\b/);
    expect(screen.getByRole('list', { name: 'Subtitle lines' }).className).toContain(
      'overflow-y-auto',
    );
  });
});
