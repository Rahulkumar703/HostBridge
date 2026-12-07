// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnswerCard } from '../hooks/useAnswers';
import { AnswerEntry } from './AnswerEntry';

const CARD: AnswerCard = {
  id: 'a1',
  afterLineId: 1,
  question: 'What is DNS?',
  provider: 'gemini',
  model: 'Flash',
  keyLabel: 'work',
  text: 'It maps names.',
  state: 'done',
};

function show(card: Partial<AnswerCard> = {}) {
  const props = {
    onCancel: vi.fn(),
    onDismiss: vi.fn(),
    onCopy: vi.fn(async () => true),
  };
  render(<AnswerEntry answer={{ ...CARD, ...card }} {...props} />);
  return props;
}

afterEach(cleanup);

describe('AnswerEntry', () => {
  it('shows the label, question, text and source, and has no live region', () => {
    show();
    expect(screen.getByText('Answer')).toBeTruthy();
    expect(screen.getByText('What is DNS?')).toBeTruthy();
    expect(screen.getByText('It maps names.')).toBeTruthy();
    expect(screen.getByText('Gemini · Flash · work')).toBeTruthy();
    expect(document.querySelector('[aria-live],[role="status"],[role="alert"]')).toBeNull();
  });

  it('offers Cancel only while streaming and marks it busy', () => {
    const props = show({ state: 'answering', text: 'It' });
    expect(screen.getByRole('article').getAttribute('aria-busy')).toBe('true');
    expect(screen.queryByRole('button', { name: /copy|dismiss/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(props.onCancel).toHaveBeenCalledWith('a1');
  });

  it('copies and dismisses when done', async () => {
    const props = show();
    fireEvent.click(screen.getByRole('button', { name: 'Copy answer' }));
    expect(props.onCopy).toHaveBeenCalledWith('It maps names.');
    expect(await screen.findByText('Copied')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss answer' }));
    expect(props.onDismiss).toHaveBeenCalledWith('a1');
  });

  it('shows a failure as the only alert, in plain words, with Dismiss', () => {
    show({ state: 'failed', text: '', message: 'HTTP 503 RAW', kind: 'server' });
    expect(screen.getByRole('alert').textContent).toBe(
      'Gemini is having trouble right now. Try again in a moment.',
    );
    expect(screen.queryByRole('button', { name: 'Copy answer' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Dismiss answer' })).toBeTruthy();
  });

  it('falls back to a generic sentence and never shows an unknown raw message', () => {
    show({ state: 'failed', text: '', message: 'ECONNRESET 10.0.0.1' });
    expect(screen.getByRole('alert').textContent).toBe(
      'Something went wrong answering that. Try again.',
    );
  });

  it('keeps the partial text above the note when the stream broke', () => {
    show({ state: 'failed', text: 'Half an ans', kind: 'stalled' });
    expect(screen.getByText('Half an ans')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('stopped part way');
  });

  it('shows no alert for a cancelled answer', () => {
    show({ state: 'failed', text: 'Some words', kind: 'aborted' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('offers to open the API settings when a key is the problem', () => {
    const onOpenSettings = vi.fn();
    render(
      <AnswerEntry
        answer={{ ...CARD, state: 'failed', text: '', kind: 'key-invalid' }}
        onCancel={vi.fn()}
        onDismiss={vi.fn()}
        onCopy={vi.fn(async () => true)}
        onOpenSettings={onOpenSettings}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open API settings' }));
    expect(onOpenSettings).toHaveBeenCalledWith('apis');
  });
});
