import {
  CHAT_TOPIC,
  cleanChatText,
  encodeChatMessageV2,
  parseMeetingMetadata,
} from '@hostbridge/shared';
import { AudioSession } from '@livekit/react-native';
import {
  ConnectionState,
  type Participant,
  Room,
  RoomEvent,
  Track,
  TrackEvent,
  type RemoteParticipant,
} from 'livekit-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { appendCapped, ChatInbox, type ChatItem } from './chat';
import { newClientId } from './dm';
import { describeSaveFailure, sendWithRetry } from './roomChat';
import {
  buildShareOptions,
  canStartShare,
  mapShareError,
  nextShareState,
  type ShareEvent,
  type ShareResult,
  type ShareState,
} from './screenShare';

export type CallPhase = 'connecting' | 'live' | 'ended' | 'failed';

export interface CallApi {
  room: Room;
  phase: CallPhase;
  error: string | null;
  participants: Participant[];
  messages: ChatItem[];
  unread: number;
  micOn: boolean;
  camOn: boolean;
  speakerOn: boolean;
  /** True while this phone shares its screen into the call. */
  sharing: boolean;
  /** Re-render marker: changes whenever tracks or participants change. */
  tick: number;
  toggleMic(): void;
  toggleCam(): void;
  flipCamera(): void;
  toggleSpeaker(): void;
  /** Opens the Android system picker (single app or entire screen). 'cancelled' is not an error. */
  startShare(opts: { audio: boolean }): Promise<ShareResult>;
  stopShare(): void;
  sendChat(text: string): boolean;
  markRead(): void;
  leave(): void;
}

/** One LiveKit room for one call. Media goes straight to LiveKit; the API only issued the token. */
export function useCall(
  url: string,
  token: string,
  selfName: string,
  withVideo: boolean,
  /** Signed-in users: saves a message on the server (ADR-0028). Absent for guests. */
  save?: (text: string, clientId: string) => Promise<void>,
): CallApi {
  const roomRef = useRef<Room | null>(null);
  if (!roomRef.current) roomRef.current = new Room({ adaptiveStream: true, dynacast: true });
  const room = roomRef.current;
  const inbox = useRef(new ChatInbox()).current;

  const [phase, setPhase] = useState<CallPhase>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [speakerOn, setSpeakerOn] = useState(true);
  const chatOpen = useRef(false);
  const [shareState, setShareState] = useState<ShareState>('idle');
  const shareRef = useRef<ShareState>('idle');
  const shareEnded = useRef<{ off: () => void } | null>(null);
  const shareStep = useCallback((event: ShareEvent) => {
    shareRef.current = nextShareState(shareRef.current, event);
    setShareState(shareRef.current);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const bump = () => setTick((n) => n + 1);
    const addSystem = (text: string) =>
      setMessages((list) =>
        appendCapped(list, inbox.item('', '', text, Date.now(), false, 'system')),
      );

    const onData = (
      payload: Uint8Array,
      participant?: RemoteParticipant,
      _kind?: unknown,
      topic?: string,
    ) => {
      if (topic !== CHAT_TOPIC || !participant) return;
      const item = inbox.accept(
        payload,
        { identity: participant.identity, name: participant.name ?? '' },
        Date.now(),
      );
      if (!item) return;
      setMessages((list) => appendCapped(list, item));
      setUnread((n) => n + 1);
    };
    const onMeta = (metadata: string) => {
      const meta = parseMeetingMetadata(metadata);
      if (meta?.startedBy && meta.startedAt) {
        // One line at the top, never duplicated.
        setMessages((list) =>
          list.some((m) => m.id === 'started')
            ? list
            : [
                {
                  id: 'started',
                  identity: '',
                  name: '',
                  text: `Meeting started by ${meta.startedBy}`,
                  at: meta.startedAt ?? Date.now(),
                  mine: false,
                  kind: 'system',
                  clientId: null,
                },
                ...list,
              ],
        );
      }
    };

    room
      .on(RoomEvent.ParticipantConnected, (p) => {
        addSystem(`${p.name || 'Someone'} joined`);
        bump();
      })
      .on(RoomEvent.ParticipantDisconnected, (p) => {
        addSystem(`${p.name || 'Someone'} left`);
        bump();
      })
      .on(RoomEvent.TrackSubscribed, bump)
      .on(RoomEvent.TrackUnsubscribed, bump)
      .on(RoomEvent.TrackMuted, bump)
      .on(RoomEvent.TrackUnmuted, bump)
      .on(RoomEvent.LocalTrackPublished, bump)
      .on(RoomEvent.LocalTrackUnpublished, (pub) => {
        if (pub.source === Track.Source.ScreenShare) {
          shareEnded.current?.off();
          shareEnded.current = null;
          shareStep('ended');
        }
        bump();
      })
      .on(RoomEvent.ActiveSpeakersChanged, bump)
      .on(RoomEvent.DataReceived, onData)
      .on(RoomEvent.RoomMetadataChanged, onMeta)
      .on(RoomEvent.ConnectionStateChanged, (state) => {
        if (state === ConnectionState.Connected) setPhase('live');
        if (state === ConnectionState.Reconnecting) setPhase('connecting');
      })
      .on(RoomEvent.Disconnected, () => {
        shareEnded.current?.off();
        shareEnded.current = null;
        shareStep('call-ended');
        setPhase((p) => (p === 'failed' ? p : 'ended'));
      });

    void (async () => {
      try {
        await AudioSession.configureAudio({
          android: {
            preferredOutputList: ['speaker', 'earpiece'],
            audioTypeOptions: {
              manageAudioFocus: true,
              audioMode: 'inCommunication',
              audioFocusMode: 'gain',
              audioStreamType: 'voiceCall',
              audioAttributesUsageType: 'voiceCommunication',
              audioAttributesContentType: 'speech',
            },
          },
        });
        await AudioSession.startAudioSession();
        await room.connect(url, token);
        if (cancelled) return;
        onMeta(room.metadata ?? '');
        await room.localParticipant.setMicrophoneEnabled(true);
        if (withVideo) await room.localParticipant.setCameraEnabled(true);
        setPhase('live');
        bump();
      } catch {
        if (!cancelled) {
          setError('Could not join the call. Check the connection and try again.');
          setPhase('failed');
        }
      }
    })();

    return () => {
      cancelled = true;
      shareEnded.current?.off();
      shareEnded.current = null;
      shareRef.current = 'idle';
      room.removeAllListeners();
      void room.disconnect();
      void AudioSession.stopAudioSession();
    };
  }, [room, url, token, withVideo, inbox, shareStep]);

  const participants: Participant[] = [
    room.localParticipant,
    ...Array.from(room.remoteParticipants.values()),
  ];

  const toggleMic = useCallback(() => {
    void room.localParticipant
      .setMicrophoneEnabled(!room.localParticipant.isMicrophoneEnabled)
      .then(() => setTick((n) => n + 1))
      .catch(() => undefined);
  }, [room]);

  const toggleCam = useCallback(() => {
    void room.localParticipant
      .setCameraEnabled(!room.localParticipant.isCameraEnabled)
      .then(() => setTick((n) => n + 1))
      .catch(() => undefined);
  }, [room]);

  const flipCamera = useCallback(() => {
    const pub = room.localParticipant.getTrackPublication(Track.Source.Camera);
    const track = pub?.videoTrack as { restartTrack?: (o: object) => Promise<void> } | undefined;
    const current = (pub?.track?.mediaStreamTrack?.getSettings?.() as { facingMode?: string })
      ?.facingMode;
    void track
      ?.restartTrack?.({ facingMode: current === 'environment' ? 'user' : 'environment' })
      .catch(() => undefined);
  }, [room]);

  const toggleSpeaker = useCallback(() => {
    const next = !speakerOn;
    setSpeakerOn(next);
    void (async () => {
      try {
        await AudioSession.selectAudioOutput(next ? 'speaker' : 'earpiece');
      } catch {
        setSpeakerOn(!next);
      }
    })();
  }, [speakerOn]);

  const stopShare = useCallback(() => {
    if (shareRef.current !== 'sharing') return;
    shareStep('stop');
    void room.localParticipant
      .setScreenShareEnabled(false)
      .catch(() => undefined)
      .finally(() => {
        shareEnded.current?.off();
        shareEnded.current = null;
        shareStep('stopped');
        setTick((n) => n + 1);
      });
  }, [room, shareStep]);

  const startShare = useCallback(
    async (opts: { audio: boolean }): Promise<ShareResult> => {
      if (shareRef.current !== 'idle') return 'error';
      const others = Array.from(room.remoteParticipants.values()).filter((p) =>
        p.getTrackPublication(Track.Source.ScreenShare),
      ).length;
      if (!canStartShare(others)) return 'refused';
      shareStep('start');
      try {
        await room.localParticipant.setScreenShareEnabled(true, buildShareOptions(opts.audio));
        const track = room.localParticipant.getTrackPublication(Track.Source.ScreenShare)?.track;
        if (!track) {
          shareStep('failed');
          return 'error';
        }
        // The system (notification "Stop", lock, projection revoked) ends the track: follow it.
        const onEnded = () => {
          shareEnded.current?.off();
          shareEnded.current = null;
          shareRef.current = 'sharing';
          stopShare();
        };
        track.on(TrackEvent.Ended, onEnded);
        shareEnded.current = { off: () => track.off(TrackEvent.Ended, onEnded) };
        shareStep('started');
        setTick((n) => n + 1);
        return 'started';
      } catch (err) {
        shareStep('failed');
        // Make sure nothing keeps capturing after a half-finished start.
        void room.localParticipant.setScreenShareEnabled(false).catch(() => undefined);
        return mapShareError(err);
      }
    },
    [room, shareStep, stopShare],
  );

  const sendChat = useCallback(
    (text: string) => {
      const clientId = newClientId();
      const bytes = encodeChatMessageV2(text, clientId);
      if (!bytes) return false;
      const cleaned = cleanChatText(text);
      const system = (line: string) =>
        setMessages((list) =>
          appendCapped(list, inbox.item('', '', line, Date.now(), false, 'system')),
        );
      void room.localParticipant
        .publishData(new Uint8Array(bytes), { reliable: true, topic: CHAT_TOPIC })
        .then(
          () => {
            setMessages((list) =>
              appendCapped(
                list,
                inbox.item(
                  room.localParticipant.identity,
                  selfName,
                  cleaned,
                  Date.now(),
                  true,
                  'message',
                  clientId,
                ),
              ),
            );
            // Signed-in users also save the message; the same client id makes a retry safe.
            if (save) {
              sendWithRetry(() => save(cleaned, clientId)).catch((e: unknown) =>
                system(describeSaveFailure((e as { status?: number } | null)?.status ?? 0)),
              );
            }
          },
          () => system('Message not sent (chat may be closed)'),
        );
      return true;
    },
    [room, inbox, selfName, save],
  );

  const markRead = useCallback(() => {
    chatOpen.current = true;
    setUnread(0);
  }, []);

  return {
    room,
    phase,
    error,
    participants,
    messages,
    unread,
    micOn: room.localParticipant.isMicrophoneEnabled,
    camOn: room.localParticipant.isCameraEnabled,
    speakerOn,
    sharing: shareState === 'sharing' || shareState === 'stopping',
    tick,
    toggleMic,
    toggleCam,
    flipCamera,
    toggleSpeaker,
    startShare,
    stopShare,
    sendChat,
    markRead,
    leave: () => {
      void room.disconnect();
      setPhase('ended');
    },
  };
}
