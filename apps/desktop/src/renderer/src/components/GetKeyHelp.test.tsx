// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { GetKeyHelp } from './GetKeyHelp';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('GetKeyHelp', () => {
  it('opens the steps, and the button asks the bridge to open the page (no anchor)', () => {
    const openExternalLink = vi.fn(async () => undefined);
    vi.stubGlobal('hostbridge', { openExternalLink });
    const { container } = render(<GetKeyHelp />);
    const toggle = screen.getByRole('button', { name: /How to get a key/ });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('list')).toBeNull();
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('list')).toBeTruthy();
    expect(container.querySelector('a')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Get an AssemblyAI key/ }));
    expect(openExternalLink).toHaveBeenCalledWith('get-assemblyai-key');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });
});
