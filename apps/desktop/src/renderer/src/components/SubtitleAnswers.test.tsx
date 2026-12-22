// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnswerCard } from '../hooks/useAnswers';
import type { SubtitlesApi } from '../hooks/useSubtitles';
import { SubtitleBar } from './SubtitleControls';

function subs(): SubtitlesApi {
  const noop = () => undefined;
  return {
    available: true,
    enabled: true,
    status: { state: 'on' },
    lines: [
      { id: 1, sourceId: 'mic:ann', text: 'What is DNS?', final: true, color: 0, seq: 1 },
      { id: 2, sourceId: 'mic:ann', text: 'Thanks.', final: true, color: 0, seq: 2 },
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

const CARD: AnswerCard = {
  id: 'a1',
  afterLineId: 1,
  question: 'What is DNS?',
  provider: 'groq',
  model: 'Llama',
  keyLabel: 'k1',
  text: 'It maps names.',
  state: 'done',
};

function bar(cards: AnswerCard[], extra: Record<string, unknown> = {}) {
  const props = {
    onCancelAnswer: vi.fn(),
    onCopyAnswer: vi.fn(async () => true),
  };
  const view = render(
    <SubtitleBar subtitles={subs()} nameOf={(id) => id} answerList={cards} {...props} {...extra} />,
  );
  return { props, ...view };
}

afterEach(cleanup);

describe('answers in the subtitle list', () => {
  it('places the answer right after its line', () => {
    bar([CARD]);
    const items = within(screen.getByRole('list', { name: 'Subtitle lines' })).getAllByRole(
      'listitem',
    );
    // The question and its answer form one unit (an extra outer item that snaps as one).
    const rows = items.filter((li) => !li.hasAttribute('data-unit'));
    expect(items.filter((li) => li.hasAttribute('data-unit'))).toHaveLength(1);
    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toContain('What is DNS?');
    expect(rows[1]?.textContent).toContain('It maps names.');
    expect(rows[2]?.textContent).toContain('Thanks.');
  });

  it('has one live region; it says Answer ready once and Copied', async () => {
    const { rerender, props } = bar([{ ...CARD, state: 'answering', text: 'It' }]);
    expect(document.querySelectorAll('[aria-live]')).toHaveLength(0);
    expect(screen.getAllByRole('status')).toHaveLength(1);
    const region = screen.getByRole('status');
    expect(region.textContent).not.toContain('Answer ready');
    rerender(
      <SubtitleBar
        subtitles={subs()}
        nameOf={(id) => id}
        answerList={[CARD]}
        onCopyAnswer={props.onCopyAnswer}
      />,
    );
    expect(region.textContent).toContain('Answer ready');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy answer' }));
    });
    expect(props.onCopyAnswer).toHaveBeenCalledWith('It maps names.');
    expect(region.textContent).toContain('Copied');
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('shows the answering trouble as an alert row in the box, not in the header', () => {
    bar([], { answerProblem: { state: 'unavailable', message: 'Every key is used up for now.' } });
    expect(screen.getByRole('alert').textContent).toContain('Every key is used up for now.');
    expect(screen.getByRole('status').textContent).not.toContain('Every key');
  });

  it('passes Cancel through and offers no Dismiss', () => {
    const { props } = bar([{ ...CARD, id: 'b', state: 'answering' }, CARD]);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(props.onCancelAnswer).toHaveBeenCalledWith('b');
    expect(screen.queryByRole('button', { name: /dismiss/i })).toBeNull();
  });
});
