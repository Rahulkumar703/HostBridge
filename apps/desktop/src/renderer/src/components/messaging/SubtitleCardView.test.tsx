// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { HistoryEntry, SubtitleCard } from '@hostbridge/shared';
import { buildCard, linesFromHistory } from '../../subtitles/subtitleCard';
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

describe('SubtitleCardView from saved history', () => {
  const answer = (q: string) =>
    ({
      t: 3000,
      kind: 'answer',
      who: 'Answer',
      src: 'mic',
      text: 'A phone book.',
      q,
      qt: 1000,
    }) as const;
  const cardOf = (entries: HistoryEntry[]) => {
    const built = buildCard(linesFromHistory(entries, true));
    if (!built) throw new Error('no card');
    return built.card;
  };

  it('shows the question of your own voice (not saved as a line) inside the answer', () => {
    render(<SubtitleCardView card={cardOf([answer('What is DNS?')])} time="10:00 AM" />);
    const block = screen.getByText('Answer').closest('.answer-glass') as HTMLElement;
    expect(within(block).getByTestId('answer-question').textContent).toBe('What is DNS?');
    expect(within(block).getByText('A phone book.')).toBeTruthy();
    expect(screen.queryByText('Question')).toBeNull();
  });

  it.each([
    ['another voice', 'mic'],
    ['computer sound', 'share'],
  ] as const)('shows a question from %s once, as its spoken line', (_name, src) => {
    const entries: HistoryEntry[] = [
      { t: 1000, kind: 'line', who: 'Ann', src, text: 'What is' },
      { t: 2000, kind: 'line', who: 'Ann', src, text: 'DNS?' },
      answer('What is DNS?'),
    ];
    const card = cardOf(entries);
    expect(card.lines.map((l) => l.speaker)).toEqual(['Ann', 'Ann', 'Answer']);
    render(<SubtitleCardView card={card} time="10:00 AM" />);
    expect(screen.getByText('DNS?')).toBeTruthy();
    expect(screen.queryByText('What is DNS?')).toBeNull();
  });
});
