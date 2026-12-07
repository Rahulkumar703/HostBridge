// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { GetKeyHelp, KEY_HELP } from './GetKeyHelp';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('GetKeyHelp', () => {
  it.each([
    ['gemini', 'Get a Gemini key', 'get-gemini-key'],
    ['groq', 'Get a Groq key', 'get-groq-key'],
    ['assemblyai', 'Get an AssemblyAI key', 'get-assemblyai-key'],
  ] as const)('%s button asks the bridge to open its link id', (provider, name, id) => {
    const openExternalLink = vi.fn(async () => undefined);
    vi.stubGlobal('hostbridge', { openExternalLink });
    render(<GetKeyHelp help={KEY_HELP[provider]} />);
    fireEvent.click(screen.getByRole('button', { name: /How to get a key/ }));
    fireEvent.click(screen.getByRole('button', { name: new RegExp(name) }));
    expect(openExternalLink).toHaveBeenCalledWith(id);
  });

  it('uses no anchor element', () => {
    vi.stubGlobal('hostbridge', { openExternalLink: vi.fn() });
    const { container } = render(<GetKeyHelp help={KEY_HELP.gemini} />);
    expect(container.querySelector('a')).toBeNull();
  });

  it('opens and closes the steps with the How to get a key button', () => {
    vi.stubGlobal('hostbridge', { openExternalLink: vi.fn() });
    render(<GetKeyHelp help={KEY_HELP.groq} />);
    const toggle = screen.getByRole('button', { name: /How to get a key/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('list')).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('list')).toBeTruthy();
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });
});
