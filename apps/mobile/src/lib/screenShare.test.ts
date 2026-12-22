import { ROOM_MAX_SHARERS } from '@hostbridge/shared';
import { describe, expect, it } from 'vitest';
import {
  SCREEN_SOUND_SUPPORTED,
  buildShareOptions,
  canStartShare,
  mapShareError,
  nextShareState,
  shareMessage,
  shareStalled,
  soundCheckboxState,
} from './screenShare';

describe('shareStalled', () => {
  it('is false until enough samples exist', () => {
    expect(shareStalled([0, 0, 0])).toBe(false);
  });
  it('is true when framesSent stops growing, false while it grows', () => {
    expect(shareStalled([5, 20, 20, 20, 20])).toBe(true);
    expect(shareStalled([10, 20, 30, 40])).toBe(false);
    expect(shareStalled([10, 10, 10, 11])).toBe(false);
  });
});

describe('screen share logic', () => {
  it('builds detail-hint options from the chosen preset and never asks for sound that cannot work', () => {
    const o = buildShareOptions(true);
    expect(o.contentHint).toBe('detail');
    expect(o.resolution).toEqual({ width: 1920, height: 1080, frameRate: 30 });
    expect(buildShareOptions(false, 'p720').resolution.height).toBe(720);
    expect(o.audio).toBe(SCREEN_SOUND_SUPPORTED);
  });

  it('renders the sound checkbox disabled and unchecked while sound is unsupported', () => {
    expect(soundCheckboxState(true)).toEqual(
      SCREEN_SOUND_SUPPORTED
        ? { checked: true, disabled: false }
        : { checked: false, disabled: true },
    );
  });

  it('allows a share only below the sharer limit', () => {
    expect(canStartShare(ROOM_MAX_SHARERS - 1)).toBe(true);
    expect(canStartShare(ROOM_MAX_SHARERS)).toBe(false);
  });

  it('maps errors to results', () => {
    expect(mapShareError({ name: 'NotAllowedError' })).toBe('cancelled');
    expect(mapShareError('DOMException NotAllowedError')).toBe('cancelled');
    expect(mapShareError(new Error('insufficient permissions to publish'))).toBe('refused');
    expect(mapShareError(new Error('boom'))).toBe('error');
    expect(mapShareError(undefined)).toBe('error');
  });

  it('follows the state machine', () => {
    expect(nextShareState('idle', 'start')).toBe('starting');
    expect(nextShareState('starting', 'started')).toBe('sharing');
    expect(nextShareState('starting', 'failed')).toBe('idle');
    expect(nextShareState('sharing', 'stop')).toBe('stopping');
    expect(nextShareState('stopping', 'stopped')).toBe('idle');
    expect(nextShareState('sharing', 'ended')).toBe('idle');
    expect(nextShareState('sharing', 'call-ended')).toBe('idle');
    expect(nextShareState('sharing', 'start')).toBe('sharing');
    expect(nextShareState('idle', 'started')).toBe('idle');
  });

  it('shows no message for started or cancelled', () => {
    expect(shareMessage('started')).toBeNull();
    expect(shareMessage('cancelled')).toBeNull();
    expect(shareMessage('refused')).toContain(String(ROOM_MAX_SHARERS));
    expect(shareMessage('error')).toBeTruthy();
  });
});
