import { useEffect, useState } from 'react';
import { errorData, log } from '../log';

export interface ComputerSound {
  /** The captured audio of this PC, or null while it is not captured. */
  track: MediaStreamTrack | null;
  /** Capturing failed (once; it is not retried until the conditions change). */
  failed: boolean;
}

/**
 * Captures what this PC plays (system audio) while `wanted` is true: subtitles are running, the
 * user turned on "Subtitle my computer sound", and they are not already sharing screen sound.
 * One capture at a time, no retries. Video is dropped at once. Stopped when `wanted` turns false.
 */
export function useComputerSound(wanted: boolean): ComputerSound {
  const [state, setState] = useState<ComputerSound>({ track: null, failed: false });

  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    const stop = () => {
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
    };
    void (async () => {
      try {
        await window.hostbridge.armComputerSound();
        const media = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: { restrictOwnAudio: true } as MediaTrackConstraints,
        });
        for (const video of media.getVideoTracks()) {
          video.stop();
          media.removeTrack(video);
        }
        const audio = media.getAudioTracks()[0];
        if (cancelled || !audio) {
          media.getTracks().forEach((t) => t.stop());
          if (!cancelled) setState({ track: null, failed: true });
          return;
        }
        stream = media;
        audio.addEventListener('ended', () => {
          if (!cancelled) setState({ track: null, failed: false });
        });
        setState({ track: audio, failed: false });
      } catch (e) {
        log.warn('subtitles', 'computer sound failed', errorData(e));
        if (!cancelled) setState({ track: null, failed: true });
      }
    })();
    return () => {
      cancelled = true;
      stop();
      setState((prev) => (prev.track || prev.failed ? { track: null, failed: false } : prev));
    };
  }, [wanted]);

  return wanted ? state : { track: null, failed: false };
}
