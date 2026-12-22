// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Markdown } from '../Markdown';
import { languageLabel, resolveLanguage } from './languages';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('language detection', () => {
  it('maps fence tags and aliases', () => {
    expect(resolveLanguage('js')).toBe('javascript');
    expect(resolveLanguage('TS')).toBe('typescript');
    expect(resolveLanguage('sh')).toBe('bash');
    expect(resolveLanguage('yml')).toBe('yaml');
    expect(resolveLanguage('html')).toBe('markup');
    expect(resolveLanguage('java')).toBe('java');
    expect(resolveLanguage('sql')).toBe('sql');
  });

  it('falls back for unknown or missing tags', () => {
    expect(resolveLanguage('brainfuck')).toBeNull();
    expect(resolveLanguage('')).toBeNull();
    expect(languageLabel('')).toBe('text');
    expect(languageLabel('brainfuck')).toBe('brainfuck');
    expect(languageLabel('js')).toBe('js');
  });
});

describe('CodeBlock', () => {
  it('shows plain text first, then highlighted tokens, with the same text', async () => {
    const { container } = render(<Markdown text={'```java\nint a = 1;\n```'} />);
    expect(container.querySelector('pre')?.textContent).toBe('int a = 1;');
    expect(screen.getByText('java')).toBeTruthy();
    await waitFor(() => expect(container.querySelector('.tok-keyword')).not.toBeNull());
    expect(container.querySelector('pre')?.textContent).toBe('int a = 1;');
  });

  it('keeps an unknown language plain', async () => {
    const { container } = render(<Markdown text={'```zzz\nfoo bar\n```'} />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.querySelector('[class*="tok-"]')).toBeNull();
    expect(container.querySelector('pre')?.textContent).toBe('foo bar');
  });

  it('handles every streaming prefix of an unclosed fence', async () => {
    const full = '```ts\nconst s = "abc";\nfunction f(a: number) {\n  return `x${a}';
    for (let n = 1; n <= full.length; n++) {
      expect(() => render(<Markdown text={full.slice(0, n)} />)).not.toThrow();
      cleanup();
    }
    const { container } = render(<Markdown text={full} />);
    await waitFor(() => expect(container.querySelector('.tok-keyword')).not.toBeNull());
    expect(container.querySelector('pre')?.textContent).toBe(full.split('\n').slice(1).join('\n'));
  });

  it('copies the raw code, not the markup', async () => {
    const copySubtitleText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('hostbridge', { copySubtitleText });
    Object.defineProperty(window, 'hostbridge', {
      value: { copySubtitleText },
      configurable: true,
    });
    render(<Markdown text={'```sql\nSELECT 1;\n  -- x\n```'} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(copySubtitleText).toHaveBeenCalledWith('SELECT 1;\n  -- x');
    await screen.findByRole('button', { name: 'Copied' });
  });
});
