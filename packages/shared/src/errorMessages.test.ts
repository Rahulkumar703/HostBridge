import { describe, expect, it } from 'vitest';
import { describeFailure, FAILURE_KINDS } from './errorMessages';

describe('describeFailure', () => {
  it('has plain text for every kind, and never raw codes', () => {
    for (const kind of FAILURE_KINDS) {
      const { message } = describeFailure({ kind });
      expect(message).toBeTruthy();
      expect(message).not.toMatch(/\b(40[0-9]|429|5\d\d)\b|undefined|\[object|Error:|\{/);
      expect(message.length).toBeLessThanOrEqual(400);
    }
  });

  it('words subtitle problems and says where to fix them', () => {
    const key = describeFailure({ kind: 'subtitle-key-invalid' });
    expect(key.message).toBe('Your AssemblyAI key was rejected. Check it in Settings > Subtitles.');
    expect(key.action).toBe('settings');
    expect(describeFailure({ kind: 'subtitle-quota' }).message).toContain('credit');
    expect(describeFailure({ kind: 'mic-missing' }).message).toContain('microphone');
  });
});
