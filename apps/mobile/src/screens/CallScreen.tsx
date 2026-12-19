import { VideoTrack } from '@livekit/react-native';
import { useKeepAwake } from 'expo-keep-awake';
import { Track, type Participant } from 'livekit-client';
import type { ComponentProps } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Clipboard, Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { formatRoomCode } from '@hostbridge/shared';
import { SafeAreaView } from 'react-native-safe-area-context';
import { mergeCallChat, storedToItem } from '../lib/chat';
import { dm as dmApi } from '../lib/messaging';
import { chatNotice } from '../lib/roomChat';
import { senderName } from '../lib/conversations';
import { useCall } from '../lib/useCall';
import { useDmOptional } from '../state/dm';
import { useStore } from '../state/store';
import { colors, nameColor, radius } from '../theme';
import { Avatar, Backdrop, Glass, GlassButton } from '../ui';
import { CallControls } from './CallControls';
import { ChatPanel } from './ChatPanel';
import type { JoinRequest } from '../lib/join';

type TrackRef = ComponentProps<typeof VideoTrack>['trackRef'];

function formatElapsed(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

function Tile({ p, source }: { p: Participant; source: Track.Source }) {
  const pub = p.getTrackPublication(source);
  const showVideo = !!pub && !!pub.track && !pub.isMuted;
  const shared = source === Track.Source.ScreenShare;
  return (
    <View
      style={{
        flex: 1,
        minHeight: 120,
        borderRadius: radius.tile,
        overflow: 'hidden',
        backgroundColor: '#000',
        borderWidth: p.isSpeaking ? 2 : 1,
        borderColor: p.isSpeaking ? colors.accent : colors.glassBorder,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {showVideo ? (
        <VideoTrack
          trackRef={{ participant: p, publication: pub, source } as unknown as TrackRef}
          objectFit={shared ? 'contain' : 'cover'}
          mirror={p.isLocal && !shared}
          style={{ width: '100%', height: '100%' }}
        />
      ) : (
        <Avatar name={p.name || '?'} size={72} color={nameColor(p.identity)} />
      )}
      <View style={{ position: 'absolute', left: 8, bottom: 8, flexDirection: 'row', gap: 6 }}>
        <Glass strong style={{ borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 }}>
          <Text style={{ color: colors.fg, fontSize: 12 }}>
            {(p.isLocal ? 'You' : p.name || 'Guest') +
              (shared ? ' (screen)' : '') +
              (!p.isMicrophoneEnabled ? ' · muted' : '')}
          </Text>
        </Glass>
      </View>
    </View>
  );
}

export function CallScreen({ join, onLeave }: { join: JoinRequest; onLeave: () => void }) {
  useKeepAwake();
  const store = useStore();
  const signedIn = store.session !== null;
  const { withAuth } = store;
  const code = join.code;
  const save = useMemo(
    () =>
      signedIn
        ? async (text: string, clientId: string) => {
            await withAuth((u, t) => dmApi.sendRoomMessage(u, t, code, text, clientId));
          }
        : undefined,
    [signedIn, withAuth, code],
  );
  const call = useCall(join.url, join.token, store.displayName || 'Me', join.video, save);
  // Stored copies of this room's messages (from the sync) are merged with the live ones.
  const dm = useDmOptional();
  const roomChat = dm?.conversations.find((c) => c.kind === 'room' && c.code === code);
  const stored = roomChat ? dm?.messages[roomChat.id] : undefined;
  const myId = store.session?.user.id ?? '';
  const chatItems = useMemo(() => {
    if (!roomChat || !stored) return call.messages;
    const items = stored
      .filter((m) => m.kind === 'text' && m.status === undefined)
      .map((m) => storedToItem(m, myId, (id) => senderName(roomChat, id)));
    return mergeCallChat(call.messages, items);
  }, [call.messages, roomChat, stored, myId]);
  const notice = chatNotice(signedIn);
  const [chatOpen, setChatOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  // One tile per camera/avatar, plus one per screen share (shown first, large).
  const tiles: { p: Participant; source: Track.Source }[] = [];
  for (const p of call.participants) {
    if (p.getTrackPublication(Track.Source.ScreenShare)?.track) {
      tiles.push({ p, source: Track.Source.ScreenShare });
    }
  }
  for (const p of call.participants) tiles.push({ p, source: Track.Source.Camera });
  const cols = tiles.length <= 2 ? 1 : 2;
  const rows: (typeof tiles)[] = [];
  for (let i = 0; i < tiles.length; i += cols) rows.push(tiles.slice(i, i + cols));

  if (call.phase === 'ended' || call.phase === 'failed') {
    return (
      <Backdrop>
        <SafeAreaView
          style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 }}
        >
          <Text style={{ color: colors.fg, fontSize: 22, fontWeight: '700' }}>
            {call.phase === 'failed' ? 'Could not join' : 'Call ended'}
          </Text>
          {call.error ? (
            <Text style={{ color: colors.danger, textAlign: 'center' }}>{call.error}</Text>
          ) : null}
          <GlassButton icon="arrow-back" label="Back" onPress={onLeave} />
        </SafeAreaView>
      </Backdrop>
    );
  }

  return (
    <Backdrop>
      <SafeAreaView style={{ flex: 1 }}>
        {chatOpen ? (
          <ChatPanel
            items={chatItems}
            notice={notice}
            onSend={call.sendChat}
            onClose={() => setChatOpen(false)}
          />
        ) : (
          <>
            <View style={{ padding: 14, flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.fg, fontWeight: '700', fontSize: 16 }}>
                  {call.phase === 'connecting' ? 'Connecting...' : (join.title ?? 'Call')}
                </Text>
                <Pressable
                  accessibilityLabel="Copy room code"
                  onPress={() => {
                    Clipboard.setString(formatRoomCode(code));
                    setCopied(true);
                  }}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}
                >
                  <Text style={{ color: colors.muted, fontSize: 13 }}>{formatRoomCode(code)}</Text>
                  <Ionicons
                    name={copied ? 'checkmark' : 'copy-outline'}
                    size={14}
                    color={colors.muted}
                  />
                </Pressable>
              </View>
              <Text style={{ color: colors.muted }}>
                {formatElapsed(elapsed)} � {call.participants.length} in call
              </Text>
            </View>
            <View style={{ flex: 1, padding: 10, gap: 10 }}>
              {rows.map((row, i) => (
                <View key={i} style={{ flex: 1, flexDirection: 'row', gap: 10 }}>
                  {row.map((t) => (
                    <Tile key={`${t.p.identity}-${t.source}`} p={t.p} source={t.source} />
                  ))}
                </View>
              ))}
            </View>
            <CallControls
              call={call}
              onOpenChat={() => {
                call.markRead();
                setChatOpen(true);
              }}
              onLeave={() => {
                call.leave();
                onLeave();
              }}
            />
          </>
        )}
      </SafeAreaView>
    </Backdrop>
  );
}
