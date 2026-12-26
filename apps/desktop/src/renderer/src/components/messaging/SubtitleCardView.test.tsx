// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { SubtitleCard } from '@hostbridge/shared';
import { buildCard } from '../../subtitles/subtitleCard';
import { SubtitleCardView } from './SubtitleCardView';

afterEach(cleanup);

const card: SubtitleCard = {
  startedAt: '2026-01-01T00:00:00.000Z',
  lines: [
    { speaker: 'Rahul', source: 'microphone', text: 'Lifecycle?', atMs: 0 },
    {
      speaker: 'Answer',
      source: null,
      text: 'Hooks:\n\n| Hook | Use |\n|---|---|\n| ngOnInit | Fetch |',
      atMs: 1000,
    },
  ],
};

describe('SubtitleCardView', () => {
  it('shows an answer as one Markdown block (a real table) and no source words', () => {
    render(<SubtitleCardView card={card} time="10:00 AM" />);
    expect(screen.getByRole('table')).toBeTruthy();
    expect(screen.getAllByText('Answer')).toHaveLength(1);
    expect(screen.queryByText(/microphone/i)).toBeNull();
  });

  it('shows a fenced code block as a code block with a Copy button', async () => {
    const withCode: SubtitleCard = {
      ...card,
      lines: [
        {
          speaker: 'Answer',
          source: null,
          text: 'Example:\n\n```tsx\nuseEffect(() => {\n  load();\n}, [id]);\n```',
          atMs: 0,
        },
      ],
    };
    render(<SubtitleCardView card={withCode} time="10:00 AM" />);
    expect(await screen.findByText(/useEffect/)).toBeTruthy();
    expect(document.querySelector('pre')).not.toBeNull();
    expect(screen.getByText('tsx')).toBeTruthy();
  });
});

describe('SubtitleCardView with a card from an older version', () => {
  const answered = (lines: [speaker: string, text: string][]): SubtitleCard => {
    const built = buildCard(
      lines.map(([speaker, text], i) => ({
        speaker,
        source: speaker === 'Ann' ? 'microphone' : null,
        text,
        at: 1000 + i,
      })),
    );
    if (!built) throw new Error('no card');
    return built.card;
  };

  it('shows the question of your own voice inside the answer', () => {
    const card = answered([
      ['Question', 'What is DNS?'],
      ['Answer', 'A phone book.'],
    ]);
    render(<SubtitleCardView card={card} time="10:00 AM" />);
    const block = screen.getByText('Answer').closest('.answer-glass') as HTMLElement;
    expect(within(block).getByTestId('answer-question').textContent).toBe('What is DNS?');
    expect(within(block).getByText('A phone book.')).toBeTruthy();
    expect(screen.queryByText('Question')).toBeNull();
  });

  it('keeps the spoken lines of the question as they are', () => {
    const card = answered([
      ['Ann', 'What is'],
      ['Ann', 'DNS?'],
      ['Answer', 'A phone book.'],
    ]);
    render(<SubtitleCardView card={card} time="10:00 AM" />);
    expect(screen.getByText('DNS?')).toBeTruthy();
    expect(screen.queryByTestId('answer-question')).toBeNull();
  });
});
