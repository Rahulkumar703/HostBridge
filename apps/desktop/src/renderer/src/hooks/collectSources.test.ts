// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import type { ParticipantView } from '../realtime/types';
import { collectSources } from './useSubtitleFeeder';

class FakeTrack {}

function wrap() {
  return { mediaStreamTrack: new FakeTrack() } as never;
}

function person(id: string, isLocal: boolean): ParticipantView {
  return {
    id,
    name: id,
    isLocal,
    videoTrack: null,
    audioTrack: isLocal ? null : wrap(),
    shareAvailable: false,
    shareTrack: null,
    shareAudioTrack: isLocal ? null : wrap(),
    ownAudioTrack: isLocal ? wrap() : null,
    ownShareAudioTrack: isLocal ? wrap() : null,
  };
}

describe('collectSources', () => {
  beforeAll(() => {
    (globalThis as { MediaStreamTrack?: unknown }).MediaStreamTrack = FakeTrack;
  });
  const people = [person('me', true), person('you', false)];
  const ids = (
    scope?: { others?: boolean; othersScreen?: boolean; myVoice?: boolean; mySound?: boolean },
    computer: MediaStreamTrack | null = null,
  ) =>
    collectSources(people, scope, computer)
      .candidates.map((c) => c.sourceId)
      .sort();

  it('uses only other people by default', () => {
    expect(ids()).toEqual(['mic:you', 'share:you']);
  });
  it('adds only your microphone when myVoice is on', () => {
    expect(ids({ myVoice: true })).toEqual(['mic:me', 'mic:you', 'share:you']);
  });
  it('adds your shared sound only when mySound is on', () => {
    expect(ids({ mySound: true })).toEqual(['mic:you', 'share:me', 'share:you']);
  });
  it('can use only your own sound and voice', () => {
    expect(ids({ others: false, othersScreen: false, myVoice: true, mySound: true })).toEqual([
      'mic:me',
      'share:me',
    ]);
  });
  it('can use only the voices of others, or only what they share', () => {
    expect(ids({ othersScreen: false })).not.toContain('share:you');
    expect(ids({ others: false })).toEqual(['share:you']);
  });
  it('uses nothing when everything is off', () => {
    expect(ids({ others: false, othersScreen: false })).toEqual([]);
  });
  it('adds the computer sound only with mySound on', () => {
    const track = new FakeTrack() as unknown as MediaStreamTrack;
    expect(ids({ others: false, othersScreen: false, mySound: true }, track)).toContain(
      'share:computer',
    );
    expect(ids({ others: false, othersScreen: false }, track)).toEqual([]);
  });
});
