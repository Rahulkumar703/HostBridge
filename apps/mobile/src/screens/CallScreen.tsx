import { VideoTrack } from '@livekit/react-native';
import { useKeepAwake } from 'expo-keep-awake';
import { Track, type Participant } from 'livekit-client';
import type { ComponentProps } from 'react';
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  Clipboard,
  Pressable,
  ScrollView,
  type StyleProp,
  Text,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { formatRoomCode, SCREEN_PRESETS, type ViewerQuality } from '@hostbridge/shared';
import { SafeAreaView } from 'react-native-safe-area-context';
import { mergeCallChat, storedToItem } from '../lib/chat';
import { dm as dmApi } from '../lib/messaging';
import { chatNotice } from '../lib/roomChat';
import { senderName } from '../lib/conversations';
import {
  NO_PIN,
  buildLayout,
  formatStats,
  newShareKeys,
  orderShares,
  reducePin,
  tileKey,
  viewingPlan,
  type MeasuredVideo,
  type TileRef,
} from '../lib/callLayout';
import { presetText } from '../lib/callQuality';
import { readVideoStats } from '../lib/trackStats';
import { useCall } from '../lib/useCall';
import { useDmOptional } from '../state/dm';
import { useStore } from '../state/store';
import { colors, nameColor, radius } from '../theme';
import { Avatar, Backdrop, Glass, GlassButton } from '../ui';
import { CallControls } from './CallControls';
import { CallQualitySheet } from './CallQualitySheet';
import { ChatPanel } from './ChatPanel';
import { RoomControlsSheet } from './RoomControlsSheet';
import { isRoomOwner } from '../lib/roomControls';
import type { JoinRequest } from '../lib/join';

type TrackRef = ComponentProps<typeof VideoTrack>['trackRef'];

function gridRows(grid: TileRef[]): TileRef[][] {
  const cols = grid.length <= 2 ? 1 : 2;
  const rows: TileRef[][] = [];
  for (let i = 0; i < grid.length; i += cols) rows.push(grid.slice(i, i + cols));
  return rows;
}

function formatElapsed(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

type Role = 'stage' | 'strip' | 'grid' | 'float';

function Tile({
  p,
  tile,
  role,
  enabled,
  pinned,
  stats,
  style,
  onPress,
  onTogglePin,
  onHideSelf,
}: {
  p: Participant;
  tile: TileRef;
  role: Role;
  /** False pauses the remote download and does not render the video. */
  enabled: boolean;
  pinned: boolean;
  stats?: string | null;
  style?: StyleProp<ViewStyle>;
  onPress: () => void;
  onTogglePin: () => void;
  onHideSelf?: () => void;
}) {
  const source = tile.kind === 'screen' ? Track.Source.ScreenShare : Track.Source.Camera;
  const pub = p.getTrackPublication(source);
  const showVideo = enabled && !!pub && !!pub.track && !pub.isMuted;
  const shared = tile.kind === 'screen';
  const small = role === 'strip' || role === 'float';
  return (
    <Pressable
      accessibilityLabel={`${p.isLocal ? 'Your' : (p.name || 'Guest') + "'s"} ${
        shared ? 'screen' : 'video'
      }${pinned ? ', pinned' : ''}`}
      onPress={onPress}
      onLongPress={onTogglePin}
      style={[
        {
          borderRadius: small ? 14 : radius.tile,
          overflow: 'hidden',
          backgroundColor: '#000',
          borderWidth: p.isSpeaking ? 2 : 1,
          borderColor: p.isSpeaking ? colors.accent : colors.glassBorder,
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
      ]}
    >
      {showVideo ? (
        <VideoTrack
          trackRef={{ participant: p, publication: pub, source } as unknown as TrackRef}
          objectFit={role === 'stage' || shared ? 'contain' : 'cover'}
          mirror={p.isLocal && !shared}
          style={{ width: '100%', height: '100%' }}
        />
      ) : (
        <Avatar name={p.name || '?'} size={small ? 36 : 72} color={nameColor(p.identity)} />
      )}
      <View style={{ position: 'absolute', left: 4, bottom: 4, right: 4, flexDirection: 'row' }}>
        <Glass
          strong
          blur={false}
          style={{
            borderRadius: 10,
            paddingHorizontal: small ? 6 : 10,
            paddingVertical: 2,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
            maxWidth: '100%',
          }}
        >
          {!p.isMicrophoneEnabled && !shared ? (
            <Ionicons name="mic-off" size={11} color={colors.danger} />
          ) : null}
          <Text numberOfLines={1} style={{ color: colors.fg, fontSize: small ? 10 : 12 }}>
            {(p.isLocal ? 'You' : p.name || 'Guest') + (shared ? ' (screen)' : '')}
          </Text>
        </Glass>
      </View>
      {role === 'stage' || pinned ? (
        <Pressable
          accessibilityLabel={pinned ? 'Unpin' : 'Pin'}
          hitSlop={8}
          onPress={onTogglePin}
          style={{ position: 'absolute', top: 6, right: 6 }}
        >
          <Glass strong blur={false} style={{ borderRadius: 14, padding: 5 }}>
            <Ionicons
              name={pinned ? 'pin' : 'pin-outline'}
              size={small ? 12 : 16}
              color={pinned ? colors.accent : colors.fg}
            />
          </Glass>
        </Pressable>
      ) : null}
      {role === 'float' && onHideSelf ? (
        <Pressable
          accessibilityLabel="Hide my video"
          hitSlop={8}
          onPress={onHideSelf}
          style={{ position: 'absolute', top: 6, left: 6 }}
        >
          <Glass strong blur={false} style={{ borderRadius: 14, padding: 5 }}>
            <Ionicons name="eye-off" size={12} color={colors.fg} />
          </Glass>
        </Pressable>
      ) : null}
      {role === 'stage' && stats ? (
        <View style={{ position: 'absolute', left: 8, top: 8 }}>
          <Glass
            strong
            blur={false}
            style={{ borderRadius: 10, paddingHorizontal: 8, paddingVertical: 2 }}
          >
            <Text style={{ color: colors.muted, fontSize: 11 }}>{stats}</Text>
          </Glass>
        </View>
      ) : null}
    </Pressable>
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
      .filter((m) => (m.kind === 'text' || m.kind === 'subtitle') && m.status === undefined)
      .map((m) => storedToItem(m, myId, (id) => senderName(roomChat, id)));
    return mergeCallChat(call.messages, items);
  }, [call.messages, roomChat, stored, myId]);
  const isOwner = isRoomOwner(call.ownerIdentity, store.session?.user.id ?? null);
  const notice = call.chatClosed && !isOwner ? 'The owner closed the chat.' : chatNotice(signedIn);
  const [adminOpen, setAdminOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const t = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  // Tiles: everyone's camera, plus remote screen shares. My own share is not previewed (saves CPU).
  const { width, height } = useWindowDimensions();
  const byIdentity = new Map(call.participants.map((p) => [p.identity, p]));
  const tiles: TileRef[] = [];
  for (const p of call.participants) {
    if (!p.isLocal && p.getTrackPublication(Track.Source.ScreenShare)?.track) {
      tiles.push({
        key: tileKey(p.identity, 'screen'),
        identity: p.identity,
        kind: 'screen',
        isLocal: false,
      });
    }
  }
  for (const p of call.participants) {
    tiles.push({
      key: tileKey(p.identity, 'camera'),
      identity: p.identity,
      kind: 'camera',
      isLocal: p.isLocal,
    });
  }
  const shareKeys = tiles.filter((t) => t.kind === 'screen').map((t) => t.key);
  const shareOrder = useRef<string[]>([]);
  shareOrder.current = orderShares(shareOrder.current, shareKeys);
  const [pin, dispatchPin] = useReducer(reducePin, NO_PIN);
  const [selfHidden, setSelfHidden] = useState(false);
  const [stripCollapsed, setStripCollapsed] = useState(false);
  const [overrides, setOverrides] = useState<Record<string, ViewerQuality | undefined>>({});
  const [qualityOpen, setQualityOpen] = useState(false);
  const [controlsOn, setControlsOn] = useState(true);
  const [pokes, setPokes] = useState(0);
  const [measured, setMeasured] = useState<MeasuredVideo | undefined>(undefined);

  const layout = buildLayout({
    tiles,
    shareOrder: shareOrder.current,
    pinnedKey: pin.key,
    selfHidden,
    width,
    height,
  });
  const plan = viewingPlan({
    layout,
    globalQuality: call.prefs.viewer,
    overrides,
    videoCovered: chatOpen,
    stripCollapsed,
  });
  const enabledOf = (key: string) => plan.find((e) => e.key === key)?.enabled ?? true;

  const shareSig = shareKeys.join('|');
  const tileSig = tiles.map((t) => t.key).join('|');
  const prevShares = useRef<string[]>([]);
  useEffect(() => {
    const keys = shareSig ? shareSig.split('|') : [];
    const added = newShareKeys(prevShares.current, keys);
    prevShares.current = keys;
    const newest = [...shareOrder.current].reverse().find((k) => added.includes(k));
    if (newest) dispatchPin({ type: 'share-added', key: newest });
  }, [shareSig]);
  useEffect(() => {
    if (pin.key && !tileSig.split('|').includes(pin.key)) {
      dispatchPin({ type: 'gone', key: pin.key });
    }
  }, [tileSig, pin.key]);

  const { applyViewing } = call;
  useEffect(() => applyViewing(plan), [plan, applyViewing, call.tick]);

  // Controls hide after 4 s on the stage; any tap shows them again.
  const stageMode = layout.mode === 'stage';
  const chromeOn = !stageMode || controlsOn || qualityOpen || adminOpen;
  useEffect(() => {
    if (!stageMode) return;
    setControlsOn(true);
    const t = setTimeout(() => setControlsOn(false), 4000);
    return () => clearTimeout(t);
  }, [stageMode, pokes]);
  const poke = () => setPokes((n) => n + 1);

  // Live size and frame rate of the stage tile, every 2 s while it is shown.
  const stageTile = layout.stage;
  const stageKey = stageTile?.key ?? null;
  useEffect(() => {
    setMeasured(undefined);
    if (!stageTile || chatOpen) return;
    const p = byIdentity.get(stageTile.identity);
    if (!p) return;
    const source = stageTile.kind === 'screen' ? Track.Source.ScreenShare : Track.Source.Camera;
    let alive = true;
    const read = () =>
      void readVideoStats(p, source).then((m) => {
        if (alive) setMeasured(m);
      });
    read();
    const t = setInterval(read, 2000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [stageKey, chatOpen]);
  const stageFallback = (() => {
    if (!stageTile) return null;
    const pr = byIdentity.get(stageTile.identity);
    const d = pr?.getTrackPublication(
      stageTile.kind === 'screen' ? Track.Source.ScreenShare : Track.Source.Camera,
    )?.dimensions;
    if (d?.width && d.height) return `${d.width}x${d.height}`;
    return stageTile.isLocal && stageTile.kind === 'screen'
      ? presetText(SCREEN_PRESETS[call.prefs.screen])
      : null;
  })();
  const stageName =
    stageTile && !stageTile.isLocal
      ? `${byIdentity.get(stageTile.identity)?.name || 'Guest'}${stageTile.kind === 'screen' ? "'s screen" : ''}`
      : null;

  const renderTile = (t: TileRef, role: Role, style?: StyleProp<ViewStyle>) => {
    const p = byIdentity.get(t.identity);
    if (!p) return null;
    return (
      <Tile
        key={t.key}
        p={p}
        tile={t}
        role={role}
        enabled={t.isLocal ? true : enabledOf(t.key)}
        pinned={pin.key === t.key}
        stats={role === 'stage' ? formatStats(measured, stageFallback) : null}
        style={style}
        onPress={() => (role === 'stage' ? poke() : dispatchPin({ type: 'toggle', key: t.key }))}
        onTogglePin={() => dispatchPin({ type: 'toggle', key: t.key })}
        onHideSelf={() => setSelfHidden(true)}
      />
    );
  };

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
            {chromeOn ? (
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
                    <Text style={{ color: colors.muted, fontSize: 13 }}>
                      {formatRoomCode(code)}
                    </Text>
                    <Ionicons
                      name={copied ? 'checkmark' : 'copy-outline'}
                      size={14}
                      color={colors.muted}
                    />
                  </Pressable>
                </View>
                <Text style={{ color: colors.muted }}>
                  {formatElapsed(elapsed)} � {call.participants.length} in call
                  {call.sharing ? ' � sharing' : ''}
                </Text>
              </View>
            ) : null}
            <View style={{ flex: 1 }}>
              {stageMode && layout.stage ? (
                <View
                  style={{
                    flex: 1,
                    padding: 6,
                    gap: 6,
                    flexDirection: layout.stripPlacement === 'right' ? 'row' : 'column',
                  }}
                >
                  {renderTile(layout.stage, 'stage', { flex: 1 })}
                  {layout.strip.length > 0 ? (
                    <View
                      style={{
                        flexDirection: layout.stripPlacement === 'right' ? 'column' : 'row',
                        gap: 6,
                      }}
                    >
                      <Pressable
                        accessibilityLabel={
                          stripCollapsed ? 'Show camera strip' : 'Hide camera strip'
                        }
                        onPress={() => setStripCollapsed((v) => !v)}
                        hitSlop={6}
                        style={{ alignSelf: 'center', padding: 2 }}
                      >
                        <Ionicons
                          name={
                            layout.stripPlacement === 'right'
                              ? stripCollapsed
                                ? 'chevron-back'
                                : 'chevron-forward'
                              : stripCollapsed
                                ? 'chevron-up'
                                : 'chevron-down'
                          }
                          size={20}
                          color={colors.fg}
                        />
                      </Pressable>
                      {stripCollapsed ? null : (
                        <ScrollView
                          horizontal={layout.stripPlacement === 'bottom'}
                          showsHorizontalScrollIndicator={false}
                          showsVerticalScrollIndicator={false}
                          style={
                            layout.stripPlacement === 'right' ? { width: 112 } : { height: 84 }
                          }
                          contentContainerStyle={{ gap: 6 }}
                        >
                          {layout.strip.map((t) =>
                            renderTile(t, 'strip', { width: 112, height: 84 }),
                          )}
                        </ScrollView>
                      )}
                    </View>
                  ) : null}
                </View>
              ) : (
                <View style={{ flex: 1, padding: 10, gap: 10 }}>
                  {layout.grid.length === 0 ? (
                    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={{ color: colors.muted }}>Waiting for others to join</Text>
                    </View>
                  ) : (
                    gridRows(layout.grid).map((row, i) => (
                      <View key={i} style={{ flex: 1, flexDirection: 'row', gap: 10 }}>
                        {row.map((t) => renderTile(t, 'grid', { flex: 1, minHeight: 120 }))}
                      </View>
                    ))
                  )}
                </View>
              )}
              {!stageMode && layout.floatingSelf ? (
                <View style={{ position: 'absolute', right: 14, bottom: 14 }}>
                  {renderTile(layout.floatingSelf, 'float', { width: 96, height: 128 })}
                </View>
              ) : null}
              {selfHidden && call.camOn ? (
                <Pressable
                  accessibilityLabel="Show my video"
                  onPress={() => setSelfHidden(false)}
                  style={{ position: 'absolute', left: 14, bottom: 14 }}
                >
                  <Glass
                    strong
                    blur={false}
                    style={{
                      borderRadius: 16,
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      flexDirection: 'row',
                      gap: 6,
                      alignItems: 'center',
                    }}
                  >
                    <Ionicons name="eye" size={14} color={colors.fg} />
                    <Text style={{ color: colors.fg, fontSize: 12 }}>Show my video</Text>
                  </Glass>
                </Pressable>
              ) : null}
            </View>
            {chromeOn ? (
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
                onOpenQuality={() => setQualityOpen(true)}
                selfHidden={selfHidden}
                onToggleSelf={() => setSelfHidden((v) => !v)}
                stageMode={stageMode}
                stripCollapsed={stripCollapsed}
                onToggleStrip={() => setStripCollapsed((v) => !v)}
                isOwner={isOwner}
                onOpenAdmin={() => setAdminOpen(true)}
              />
            ) : null}
          </>
        )}
        {call.banner ? (
          <View
            pointerEvents="none"
            accessibilityRole="alert"
            style={{ position: 'absolute', top: 8, left: 12, right: 12, alignItems: 'center' }}
          >
            <Glass
              strong
              blur={false}
              style={{ borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8 }}
            >
              <Text style={{ color: colors.fg, fontSize: 14 }}>{call.banner}</Text>
            </Glass>
          </View>
        ) : null}
        {isOwner ? (
          <RoomControlsSheet
            visible={adminOpen}
            onClose={() => setAdminOpen(false)}
            code={code}
            participants={call.participants}
          />
        ) : null}
        <CallQualitySheet
          visible={qualityOpen}
          onClose={() => setQualityOpen(false)}
          prefs={call.prefs}
          onChange={call.updatePrefs}
          sharing={call.sharing}
          stageName={stageName}
          stageOverride={stageTile ? (overrides[stageTile.key] ?? null) : null}
          onOverride={(q) => {
            if (stageTile) setOverrides((o) => ({ ...o, [stageTile.key]: q ?? undefined }));
          }}
        />
      </SafeAreaView>
    </Backdrop>
  );
}
