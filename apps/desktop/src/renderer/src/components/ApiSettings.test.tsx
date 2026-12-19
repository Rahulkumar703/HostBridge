// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiSettings } from './ApiSettings';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('APIs & keys', () => {
  it('has only the Servers and Subtitles (AssemblyAI) pages', () => {
    vi.stubGlobal('hostbridge', {
      getEnvironmentState: () => new Promise(() => undefined),
      subtitles: {
        onCloudState: () => () => undefined,
        getCloudState: () => new Promise(() => undefined),
      },
    });
    render(<ApiSettings subtitlesRunning={false} />);
    const tabs = screen.getAllByRole('tab').map((t) => t.textContent);
    expect(tabs).toEqual(['Servers', 'Subtitles (AssemblyAI)']);
    expect(screen.getByRole('tab', { name: 'Servers' }).getAttribute('aria-selected')).toBe('true');
  });
});
