// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SubtitlesApi } from '../hooks/useSubtitles';
import { SubtitleBar } from './SubtitleControls';

function subs(): SubtitlesApi {
  const noop = () => undefined;
  return {
    available: true,
    enabled: true,
    status: { state: 'on' },
    lines: [
      { id: 1, sourceId: 'mic:ann', text: 'What is a closure?', final: true, color: 0, seq: 7 },
      { id: 2, sourceId: 'share:bob', text: 'Sound of a talk', final: true, color: 4, seq: 3 },
      { id: 3, sourceId: 'mic:cy', text: 'half a sen', final: false, color: 1, seq: 2 },
    ],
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

describe('Answer this', () => {
  it('is hidden when answering is off', () => {
    render(<SubtitleBar subtitles={subs()} nameOf={(id) => id} />);
    expect(screen.queryByRole('button', { name: 'Answer this line' })).toBeNull();
  });

  it('shows on finished lines of other people only and sends sourceId:seq', () => {
    const onAnswer = vi.fn();
    render(<SubtitleBar subtitles={subs()} nameOf={(id) => id} onAnswer={onAnswer} />);
    const buttons = screen.getAllByRole('button', { name: 'Answer this line' });
    expect(buttons).toHaveLength(2); // not the unfinished line
    fireEvent.click(buttons[0] as HTMLElement);
    fireEvent.click(buttons[1] as HTMLElement);
    expect(onAnswer).toHaveBeenNthCalledWith(1, 'mic:ann:7');
    expect(onAnswer).toHaveBeenNthCalledWith(2, 'share:bob:3');
  });

  it('is disabled while an answer is streaming', () => {
    render(<SubtitleBar subtitles={subs()} nameOf={(id) => id} onAnswer={vi.fn()} answerBusy />);
    for (const button of screen.getAllByRole('button', { name: 'Answer this line' })) {
      expect((button as HTMLButtonElement).disabled).toBe(true);
    }
  });
});
