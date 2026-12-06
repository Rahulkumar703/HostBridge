// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { JoinForm } from './JoinForm';

afterEach(cleanup);

function setup() {
  const onJoin = vi.fn();
  render(<JoinForm busy={false} askName={false} onJoin={onJoin} />);
  const input = screen.getByLabelText('Room code') as HTMLInputElement;
  const join = screen.getByRole('button', { name: 'Join' }) as HTMLButtonElement;
  const paste = (text: string) =>
    fireEvent.paste(input, { clipboardData: { getData: () => text } });
  return { input, join, onJoin, paste };
}

describe('JoinForm room code input', () => {
  it('uppercases and groups typed text, and limits its length', () => {
    const { input } = setup();
    expect(input.maxLength).toBe(12);
    fireEvent.change(input, { target: { value: 'rerwsnv' } });
    expect(input.value).toBe('RER-WSNV');
  });

  it('drops characters outside the alphabet', () => {
    const { input } = setup();
    fireEvent.change(input, { target: { value: 'r0e1i-l!o x' } });
    expect(input.value).toBe('REX');
  });

  it('cuts a pasted over-long string and enables Join only when complete', () => {
    const { input, join, paste } = setup();
    fireEvent.change(input, { target: { value: 'RERWSNV' } });
    expect(join.disabled).toBe(true);
    paste('rerwsnvq5bxyz234');
    expect(input.value).toBe('RER-WSNV-Q5B');
    expect(join.disabled).toBe(false);
  });

  it('cleans a pasted link to the code and does not join', () => {
    const { input, join, onJoin, paste } = setup();
    paste('hostbridge://join/rerwsnvq5b');
    expect(input.value).toBe('RER-WSNV-Q5B');
    expect(onJoin).not.toHaveBeenCalled();
    expect(join.disabled).toBe(false);
  });
});
