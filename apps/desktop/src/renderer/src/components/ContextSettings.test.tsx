// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ANSWER_CONTEXT_LIMITS,
  DEFAULT_ANSWER_INSTRUCTIONS,
  EMPTY_ANSWER_CONTEXT,
  type AnswerContext,
} from '@hostbridge/shared';
import { ContextSettings } from './ContextSettings';

afterEach(cleanup);

function setup(saved: Partial<AnswerContext> = {}) {
  const api = {
    getContext: vi.fn(async () => ({ ...EMPTY_ANSWER_CONTEXT, ...saved })),
    setContext: vi.fn(async () => undefined),
  };
  render(<ContextSettings api={api} />);
  return api;
}

const field = (name: RegExp) => screen.getByLabelText(name) as HTMLTextAreaElement;

describe('Context tab', () => {
  it('loads and SHOWS the saved values with counters and a Saved state', async () => {
    setup({ introduction: 'Hi, I am Sam.', resume: '10 years of code', project: 'HostBridge' });
    expect(((await screen.findByLabelText(/^Introduction/)) as HTMLTextAreaElement).value).toBe(
      'Hi, I am Sam.',
    );
    expect(field(/Resume/).value).toBe('10 years of code');
    expect(field(/Projects/).value).toBe('HostBridge');
    expect(screen.getByText(`13 / ${ANSWER_CONTEXT_LIMITS.introduction}`)).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Saved');
    expect(field(/instructions/).hasAttribute('maxlength')).toBe(false);
  });

  it('shows the built-in instructions when none are saved, and stores nothing for them', async () => {
    const api = setup();
    await screen.findByLabelText(/^Introduction/);
    expect(field(/instructions/).value).toBe(DEFAULT_ANSWER_INSTRUCTIONS);
    expect(screen.getByText('Using the built-in instructions.')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Reset instructions to default' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
    expect(api.setContext).not.toHaveBeenCalled();
  });

  it('shows Unsaved changes, then saves only the changed fields', async () => {
    const api = setup({ introduction: 'Hi' });
    const intro = (await screen.findByLabelText(/^Introduction/)) as HTMLTextAreaElement;
    fireEvent.change(intro, { target: { value: 'Hello there' } });
    expect(screen.getByRole('status').textContent).toBe('Unsaved changes');
    expect(screen.getByText(`11 / ${ANSWER_CONTEXT_LIMITS.introduction}`)).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
    expect(api.setContext).toHaveBeenCalledWith({ introduction: 'Hello there' });
    expect(screen.getByRole('status').textContent).toBe('Saved');
  });

  it('own instructions save as typed; the default text saves as empty', async () => {
    const api = setup();
    const box = (await screen.findByLabelText(/instructions/)) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: 'Be brief.' } });
    expect(screen.getByText('Using your own instructions.')).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
    expect(api.setContext).toHaveBeenLastCalledWith({ instructions: 'Be brief.' });
    fireEvent.change(box, { target: { value: DEFAULT_ANSWER_INSTRUCTIONS } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
    expect(api.setContext).toHaveBeenLastCalledWith({ instructions: '' });
  });

  it('reset to default asks first when the user edited the instructions', async () => {
    setup({ instructions: 'Be brief.' });
    const box = (await screen.findByLabelText(/instructions/)) as HTMLTextAreaElement;
    expect(box.value).toBe('Be brief.');
    fireEvent.click(screen.getByRole('button', { name: 'Reset instructions to default' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep mine' }));
    expect(box.value).toBe('Be brief.');
    fireEvent.click(screen.getByRole('button', { name: 'Reset instructions to default' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(box.value).toBe(DEFAULT_ANSWER_INSTRUCTIONS);
    expect(screen.getByRole('status').textContent).toBe('Unsaved changes');
  });

  it('clamps a too-long paste and says so', async () => {
    setup();
    const intro = (await screen.findByLabelText(/^Introduction/)) as HTMLTextAreaElement;
    const cap = ANSWER_CONTEXT_LIMITS.introduction;
    fireEvent.change(intro, { target: { value: 'y'.repeat(cap + 500) } });
    expect(intro.value.length).toBe(cap);
    expect(screen.getByRole('alert').textContent).toBe(`Too long, cut to ${cap} characters.`);
  });

  it('shows an error alert when reading fails', async () => {
    const api = {
      getContext: vi.fn(async () => Promise.reject(new Error('x'))),
      setContext: vi.fn(),
    };
    render(<ContextSettings api={api} />);
    expect((await screen.findByRole('alert')).textContent).toContain('Could not read');
  });
});
