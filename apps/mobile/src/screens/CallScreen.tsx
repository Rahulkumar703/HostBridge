import { VideoTrack } from '@livekit/react-native';
import { useKeepAwake } from 'expo-keep-awake';
import { Track, type Participant } from 'livekit-client';
import type { ComponentProps } from 'react';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCall } from '../lib/useCall';
import { useStore } from '../state/store';
import { colors, nameColor, radius } from '../theme';
import { Avatar, Backdrop, Glass } from '../ui';
import { ChatPanel } from './ChatPanel';
import type { JoinRequest } from './HomeScreen';

type TrackRef = ComponentProps<typeof VideoTrack>['trackRef'];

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

function RoundButton({
  label,
  on,
  danger,
  badge,
  onPress,
}: {
  label: string;
  on?: boolean;
  danger?: boolean;
  badge?: number;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityLabel={label}
      style={{
        minWidth: 56,
        height: 56,
        paddingHorizontal: 8,
        borderRadius: 28,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: danger ? colors.danger : on ? 'rgba(232,201,135,0.9)' : colors.glassStrong,
        borderWidth: 1,
        borderColor: colors.glassBorder,
      }}
    >
      <Text
        style={{
          color: danger || on ? colors.accentInk : colors.fg,
          fontSize: 12,
          fontWeight: '700',
        }}
      >
        {label}
      </Text>
      {badge ? (
        <View
          style={{
            position: 'absolute',
            top: -4,
            right: -2,
            backgroundColor: colors.accent,
            borderRadius: 10,
            minWidth: 20,
            alignItems: 'center',
          }}
        >
          <Text style={{ color: colors.accentInk, fontSize: 11, fontWeight: '800' }}>{badge}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

export function CallScreen({ join, onLeave }: { join: JoinRequest; onLeave: () => void }) {
  useKeepAwake();
  const store = useStore();
  const call = useCall(join.url, join.token, store.displayName || 'Me', join.video);
  const [chatOpen, setChatOpen] = useState(false);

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
          <Pressable onPress={onLeave}>
            <Text style={{ color: colors.accent, fontSize: 17, fontWeight: '600' }}>
              Back to home
            </Text>
          </Pressable>
        </SafeAreaView>
      </Backdrop>
    );
  }

  return (
    <Backdrop>
      <SafeAreaView style={{ flex: 1 }}>
        {chatOpen ? (
          <ChatPanel
            items={call.messages}
            onSend={call.sendChat}
            onClose={() => setChatOpen(false)}
          />
        ) : (
          <>
            <View style={{ padding: 14, flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ color: colors.fg, fontWeight: '700', fontSize: 16, flex: 1 }}>
                {call.phase === 'connecting' ? 'Connecting...' : join.code}
              </Text>
              <Text style={{ color: colors.muted }}>{call.participants.length} in call</Text>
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
            <Glass strong style={{ margin: 12, padding: 12, borderRadius: 36 }}>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-around',
                  alignItems: 'center',
                }}
              >
                <RoundButton
                  label={call.micOn ? 'Mic' : 'Muted'}
                  on={call.micOn}
                  onPress={call.toggleMic}
                />
                <RoundButton
                  label={call.camOn ? 'Cam' : 'Cam off'}
                  on={call.camOn}
                  onPress={call.toggleCam}
                />
                {call.camOn ? <RoundButton label="Flip" onPress={call.flipCamera} /> : null}
                <RoundButton
                  label={call.speakerOn ? 'Speaker' : 'Ear'}
                  on={call.speakerOn}
                  onPress={call.toggleSpeaker}
                />
                <RoundButton
                  label="Chat"
                  badge={call.unread}
                  onPress={() => {
                    call.markRead();
                    setChatOpen(true);
                  }}
                />
                <RoundButton
                  label="Leave"
                  danger
                  onPress={() => {
                    call.leave();
                    onLeave();
                  }}
                />
              </View>
            </Glass>
          </>
        )}
      </SafeAreaView>
    </Backdrop>
  );
}
