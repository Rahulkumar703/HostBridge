import { describe, expect, it, vi } from 'vitest';
import { createAnswerTap } from './answer-tap';

describe('answer tap (worker side)', () => {
  it('posts nothing while off', () => {
    const post = vi.fn();
    const tap = createAnswerTap(post);
    tap.offer({ sourceId: 'mic:a', seq: 0, text: 'What is this?', final: true });
    expect(post).not.toHaveBeenCalled();
  });

  it('posts a copy of final lines only when on, and nothing again after off', () => {
    const post = vi.fn();
    const tap = createAnswerTap(post);
    tap.setEnabled(true);
    tap.offer({ sourceId: 'mic:a', seq: 1, text: 'partial', final: false });
    tap.offer({ sourceId: 'mic:a', seq: 2, text: '   ', final: true });
    tap.offer({ sourceId: 'share:b', seq: 3, text: 'Hello there', final: true });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith({
      type: 'line',
      sourceId: 'share:b',
      seq: 3,
      text: 'Hello there',
    });
    tap.setEnabled(false);
    tap.offer({ sourceId: 'mic:a', seq: 4, text: 'More', final: true });
    expect(post).toHaveBeenCalledTimes(1);
  });
});
