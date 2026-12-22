import type { LocalVideoTrack, Participant, RemoteVideoTrack, Track } from 'livekit-client';
import type { MeasuredVideo } from './callLayout';

/** Live size and frame rate of one video track, or undefined when the SDK cannot say. Never throws. */
export async function readVideoStats(
  p: Participant,
  source: Track.Source,
): Promise<MeasuredVideo | undefined> {
  try {
    const track = p.getTrackPublication(source)?.videoTrack;
    if (!track) return undefined;
    if (p.isLocal) {
      const list = await (track as LocalVideoTrack).getSenderStats();
      const best = [...list].sort((a, b) => b.frameWidth - a.frameWidth)[0];
      return best
        ? { width: best.frameWidth, height: best.frameHeight, fps: best.framesPerSecond }
        : undefined;
    }
    const s = await (track as RemoteVideoTrack).getReceiverStats();
    if (!s) return undefined;
    return { width: s.frameWidth, height: s.frameHeight };
  } catch {
    return undefined;
  }
}
