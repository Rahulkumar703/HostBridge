import { describe, expect, it } from 'vitest';
import { describeFailure, FAILURE_KINDS } from './errorMessages';

describe('describeFailure', () => {
  it('has plain text for every kind except a cancel, and never raw codes', () => {
    for (const kind of FAILURE_KINDS) {
      const text = describeFailure({ kind, provider: 'gemini', retryMinutes: 3 });
      if (kind === 'aborted') {
        expect(text).toBeNull();
        continue;
      }
      expect(text?.message).toBeTruthy();
      expect(text?.message).not.toMatch(/\b(40[0-9]|429|5\d\d)\b|undefined|\[object|Error:|\{/);
      expect(text?.message.length).toBeLessThanOrEqual(400);
    }
  });

  it('names the provider and where to fix a rejected key', () => {
    const text = describeFailure({ kind: 'key-invalid', provider: 'gemini' });
    expect(text?.message).toBe('Your Gemini key was rejected. Check it in Settings > APIs & keys.');
    expect(text?.action).toBe('settings');
    expect(describeFailure({ kind: 'key-invalid', provider: 'groq' })?.message).toContain('Groq');
  });

  it('says how long to wait when every key is out', () => {
    expect(describeFailure({ kind: 'all-keys-out', retryMinutes: 12 })?.message).toContain(
      'about 12 min',
    );
    expect(describeFailure({ kind: 'all-keys-out' })?.message).not.toContain('min');
    expect(describeFailure({ kind: 'all-keys-out', retryMinutes: 0 })?.message).toContain('1 min');
  });

  it('covers offline, timeout, server, no keys, stalled and unknown', () => {
    expect(describeFailure({ kind: 'offline', provider: 'groq' })?.message).toBe(
      'Could not reach Groq. Check your internet connection.',
    );
    expect(describeFailure({ kind: 'timeout', provider: 'gemini' })?.message).toContain('too long');
    expect(describeFailure({ kind: 'server', provider: 'gemini' })?.message).toContain('trouble');
    expect(describeFailure({ kind: 'no-keys' })?.action).toBe('settings');
    expect(describeFailure({ kind: 'stalled' })?.message).toContain('part way');
    expect(describeFailure({ kind: 'unknown' })?.message).toBe(
      'Something went wrong answering that. Try again.',
    );
  });

  it('ignores an unknown provider text instead of echoing it', () => {
    const text = describeFailure({ kind: 'offline', provider: 'sk-SECRET<script>' });
    expect(text?.message).not.toContain('SECRET');
    expect(text?.message).toContain('The answer service');
  });

  it('words subtitle problems', () => {
    expect(describeFailure({ kind: 'subtitle-key-invalid' })?.message).toContain('AssemblyAI key');
    expect(describeFailure({ kind: 'subtitle-quota' })?.message).toContain('credit');
    expect(describeFailure({ kind: 'mic-missing' })?.message).toContain('microphone');
  });
});
