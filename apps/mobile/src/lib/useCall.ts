import {
  CHAT_TOPIC,
  cleanMultilineText,
  encodeChatMessageV2,
  parseMeetingMetadata,
  SUBTITLE_TOPIC,
  type MeetingMetadata,
} from '@hostbridge/shared';
import { AudioSession } from '@livekit/react-native';
import {
  ConnectionState,
  DisconnectReason,
  type Participant,
  Room,
  RoomEvent,
  Track,
  TrackEvent,
  VideoPreset,
  VideoQuality,
  type RemoteParticipant,
  type RemoteTrackPublication,
} from 'livekit-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { appendCapped, ChatInbox, type ChatItem } from './chat';
import { newClientId } from './dm';
import type { ViewingEntry } from './callLayout';
import {
  CALL_PREFS_KEY,
  DEFAULT_CALL_PREFS,
  cameraCapture,
  parseCallPrefs,
  screenCapture,
  screenSimulcastLayers,
  serializeCallPrefs,
  viewerLevel,
  type CallPrefs,
} from './callQuality';
import { chatNoticeFor, endNotice, permissionNotices, readPermissions } from './roomControls';
import { getItem, setItem } from './storage';
import { SubtitleInbox } from './subtitles';
import { describeSaveFailure, sendWithRetry } from './roomChat';
import {
  buildShareOptions,
  canStartShare,
  mapShareError,
  nextShareState,
  shareStalled,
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
  /** Saved quality choices (camera and share apply on next start; viewing applies at once). */
  prefs: CallPrefs;
  updatePrefs(patch: Partial<CallPrefs>): void;
  /** Tells the SDK which remote tracks to receive and at what quality (pauses the rest). */
  applyViewing(entries: readonly ViewingEntry[]): void;
  /** From the room metadata (written only by the API): who owns the room, and the chat lock. */
  ownerIdentity: string | null;
  chatClosed: boolean;
  /** A short banner for something the owner changed (muted, chat closed); clears itself. */
  banner: string | null;
  /** Re-render marker: changes whenever tracks or participants change. */
  tick: number;
  toggleMic(): void;
  toggleCam(): void;
  flipCamera(): void;
  toggleSpeaker(): void;
  /** Opens the Android system picker (single app or entire screen). 'cancelled' is not an error. */
  startShare(opts: { audio: boolean }): Promise<ShareResult>;
  stopShare(): void;
  /** True while our share sends no new frames (single-app capture with the app off screen or still). */
  shareStalled: boolean;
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
  if (!roomRef.current)
    roomRef.current = new Room({
      adaptiveStream: true,
      dynacast: true,
      // Low layers must exist so slow viewers (and sidebar tiles) can ask for them.
      publishDefaults: { simulcast: true },
    });
  const room = roomRef.current;
  const inbox = useRef(new ChatInbox()).current;
  const subtitles = useRef(new SubtitleInbox()).current;
  const metaRef = useRef<MeetingMetadata | null>(null);

  const [phase, setPhase] = useState<CallPhase>('connecting');
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [ownerIdentity, setOwnerIdentity] = useState<string | null>(null);
  const [chatClosed, setChatClosed] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seenMeta = useRef(false);
  const closedRef = useRef(false);
  const chatOpen = useRef(false);
  const [prefs, setPrefs] = useState<CallPrefs>(DEFAULT_CALL_PREFS);
  const prefsRef = useRef<CallPrefs>(DEFAULT_CALL_PREFS);
  const viewingApplied = useRef(new Map<string, string>());
  /** Camera on/off with the chosen quality; `auto` keeps the SDK defaults. */
  const setCamera = useCallback(
    (on: boolean) => {
      const c = on ? cameraCapture(prefsRef.current.camera) : null;
      return room.localParticipant.setCameraEnabled(
        on,
        c ? { resolution: c.resolution } : undefined,
        c ? { videoEncoding: c.encoding, simulcast: true } : undefined,
      );
    },
    [room],
  );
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
      if (topic === SUBTITLE_TOPIC && participant) {
        const card = subtitles.accept(
          payload,
          { identity: participant.identity, name: participant.name ?? '' },
          room.localParticipant.identity,
          metaRef.current,
          Date.now(),
        );
        if (!card) return;
        setMessages((list) => appendCapped(list, card));
        setUnread((n) => n + 1);
        return;
      }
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
    const tell = (text: string) => {
      addSystem(text);
      setBanner(text);
      if (bannerTimer.current) clearTimeout(bannerTimer.current);
      bannerTimer.current = setTimeout(() => setBanner(null), 6000);
    };
    const onMeta = (metadata: string) => {
      const meta = parseMeetingMetadata(metadata);
      metaRef.current = meta;
      const closed = meta?.chatClosed === true;
      const owner = meta?.ownerIdentity ?? null;
      setOwnerIdentity(owner);
      const line =
        seenMeta.current && owner !== room.localParticipant.identity
          ? chatNoticeFor(closedRef.current, closed)
          : null;
      closedRef.current = closed;
      setChatClosed(closed);
      if (line) tell(line);
      seenMeta.current = true;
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
      .on(RoomEvent.TrackSubscribed, () => {
        viewingApplied.current.clear(); // a new subscription starts with default settings
        bump();
      })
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
      .on(RoomEvent.ParticipantPermissionsChanged, (prev, participant) => {
        if (!participant.isLocal) return;
        const before = readPermissions(
          prev?.canPublishSources as unknown as number[] | undefined,
          prev?.canPublish,
        );
        const next = participant.permissions;
        const after = readPermissions(
          next?.canPublishSources as unknown as number[] | undefined,
          next?.canPublish,
        );
        for (const line of permissionNotices(before, after)) tell(line);
        bump();
      })
      .on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
        const why =
          reason === DisconnectReason.PARTICIPANT_REMOVED
            ? 'removed'
            : reason === DisconnectReason.ROOM_DELETED
              ? 'room-ended'
              : 'other';
        const line = endNotice(why);
        if (line) setError(line);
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
        const saved = parseCallPrefs(await getItem(CALL_PREFS_KEY));
        prefsRef.current = saved;
        setPrefs(saved);
        await room.connect(url, token);
        if (cancelled) return;
        onMeta(room.metadata ?? '');
        await room.localParticipant.setMicrophoneEnabled(true);
        if (withVideo) await setCamera(true);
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
      if (bannerTimer.current) clearTimeout(bannerTimer.current);
      shareEnded.current?.off();
      shareEnded.current = null;
      shareRef.current = 'idle';
      viewingApplied.current.clear();
      room.removeAllListeners();
      void room.disconnect();
      void AudioSession.stopAudioSession();
    };
  }, [room, url, token, withVideo, inbox, subtitles, shareStep, setCamera]);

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
    void setCamera(!room.localParticipant.isCameraEnabled)
      .then(() => setTick((n) => n + 1))
      .catch(() => undefined);
  }, [room, setCamera]);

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

  // Poll framesSent of our share every 3 s; stop polling (and clear) when the share ends.
  const [stalled, setStalled] = useState(false);
  useEffect(() => {
    if (shareState !== 'sharing') {
      setStalled(false);
      return;
    }
    const samples: number[] = [];
    const id = setInterval(() => {
      const t = room.localParticipant.getTrackPublication(Track.Source.ScreenShare)?.videoTrack;
      if (!t) return;
      void t
        .getSenderStats()
        .then((stats) => {
          samples.push(stats.reduce((n, s) => Math.max(n, s.framesSent ?? 0), 0));
          if (samples.length > 6) samples.shift();
          setStalled(shareStalled(samples));
        })
        .catch(() => undefined);
    }, 3000);
    return () => clearInterval(id);
  }, [room, shareState]);

  const startShare = useCallback(
    async (opts: { audio: boolean }): Promise<ShareResult> => {
      if (shareRef.current !== 'idle') return 'error';
      const others = Array.from(room.remoteParticipants.values()).filter((p) =>
        p.getTrackPublication(Track.Source.ScreenShare),
      ).length;
      if (!canStartShare(others)) return 'refused';
      shareStep('start');
      try {
        const quality = prefsRef.current.screen;
        const enc = screenCapture(quality);
        await room.localParticipant.setScreenShareEnabled(
          true,
          buildShareOptions(opts.audio, quality),
          {
            simulcast: true,
            screenShareEncoding: enc.encoding,
            screenShareSimulcastLayers: screenSimulcastLayers(quality).map(
              (l) => new VideoPreset(l.width, l.height, l.maxBitrate, l.frameRate),
            ),
          },
        );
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

  const updatePrefs = useCallback(
    (patch: Partial<CallPrefs>) => {
      const before = prefsRef.current;
      const next = { ...before, ...patch };
      prefsRef.current = next;
      setPrefs(next);
      void setItem(CALL_PREFS_KEY, serializeCallPrefs(next));
      if (next.camera !== before.camera && room.localParticipant.isCameraEnabled) {
        // New capture size and bitrate need a new publication: off, then on again.
        void (async () => {
          try {
            await setCamera(false);
            await setCamera(true);
          } catch {
            /* the camera button still works */
          }
          setTick((n) => n + 1);
        })();
      }
    },
    [room, setCamera],
  );

  const applyViewing = useCallback(
    (entries: readonly ViewingEntry[]) => {
      const applied = viewingApplied.current;
      for (const e of entries) {
        const sig = `${e.enabled}|${e.quality}`;
        if (applied.get(e.key) === sig) continue;
        const pub = room.remoteParticipants
          .get(e.identity)
          ?.getTrackPublication(
            e.kind === 'screen' ? Track.Source.ScreenShare : Track.Source.Camera,
          );
        if (!pub) continue;
        const remote = pub as RemoteTrackPublication;
        remote.setEnabled(e.enabled);
        if (e.enabled) {
          const level = viewerLevel(e.quality);
          remote.setVideoQuality(
            level === 'low'
              ? VideoQuality.LOW
              : level === 'medium'
                ? VideoQuality.MEDIUM
                : VideoQuality.HIGH,
          );
        }
        applied.set(e.key, sig);
      }
    },
    [room],
  );

  const sendChat = useCallback(
    (text: string) => {
      const clientId = newClientId();
      const bytes = encodeChatMessageV2(text, clientId);
      if (!bytes) return false;
      const cleaned = cleanMultilineText(text);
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
    ownerIdentity,
    chatClosed,
    banner,
    prefs,
    updatePrefs,
    applyViewing,
    sharing: shareState === 'sharing' || shareState === 'stopping',
    shareStalled: stalled,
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
