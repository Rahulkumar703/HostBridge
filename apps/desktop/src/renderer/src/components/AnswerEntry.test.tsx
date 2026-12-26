// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnswerEntry } from './AnswerEntry';

const ANSWER = { question: 'What is DNS?', text: 'It maps **names**.\n\n- one', model: 'Flash' };

afterEach(cleanup);

describe('AnswerEntry', () => {
  it('shows a saved answer as one Markdown block with its question and model', () => {
    render(<AnswerEntry answer={ANSWER} time="0:12" />);
    expect(screen.getByText('Answer')).toBeTruthy();
    expect(screen.getByText('0:12')).toBeTruthy();
    expect(screen.getByTestId('answer-question').textContent).toBe('What is DNS?');
    expect(screen.getByText('names').tagName).toBe('STRONG');
    expect(screen.getByRole('listitem').textContent).toBe('one');
    expect(screen.getByText('Flash')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('copies the raw text', async () => {
    const onCopy = vi.fn(async () => true);
    render(<AnswerEntry answer={ANSWER} onCopy={onCopy} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy answer' }));
    expect(onCopy).toHaveBeenCalledWith(ANSWER.text);
    expect(await screen.findByText('Copied')).toBeTruthy();
  });
});
