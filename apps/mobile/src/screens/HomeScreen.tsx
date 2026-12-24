import { formatRoomCode, type MyRoom, type RecentRoom } from '@hostbridge/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Clipboard, ScrollView, Share, Text, View } from 'react-native';
import { OpenRoomTile } from '../components/OpenRoomTile';
import {
  cameToForeground,
  hostActionMessage,
  patchExtra,
  roomTileView,
  type RoomExtra,
} from '../lib/roomControls';
import { JoinRoomCard } from '../components/JoinRoomCard';
import { api, ApiFailure } from '../lib/api';
import { StartFailureNotice } from '../components/StartFailureNotice';
import { describeStartError } from '../lib/useCallActions';
import type { StartFailure } from '../lib/startFailure';
import { dm } from '../lib/messaging';
import { recentRoomView, removeRecentRoom, sortRecentRooms } from '../lib/recentRooms';
import { useCallActions } from '../lib/useCallActions';
import type { JoinRequest } from '../lib/join';
import { useStore } from '../state/store';
import { colors } from '../theme';
import {
  ConfirmSheet,
  ErrorText,
  Glass,
  GoldButton,
  Header,
  IconButton,
  Keyboard,
  MenuRow,
  Page,
} from '../ui';

/** Home: create a room, join a room by code, and your open rooms. Nothing else. */
export function HomeScreen({ onJoin }: { onJoin: (join: JoinRequest) => void }) {
  const { withAuth } = useStore();
  const [code, setCode] = useState('');
  const [rooms, setRooms] = useState<MyRoom[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createFailure, setCreateFailure] = useState<StartFailure | null>(null);
  const [extras, setExtras] = useState<Record<string, RoomExtra>>({});
  const [ending, setEnding] = useState<string | null>(null);
  const [recent, setRecent] = useState<RecentRoom[]>([]);
  const calls = useCallActions(onJoin);

  const loadRecent = useCallback(async () => {
    try {
      setRecent(sortRecentRooms(await withAuth((u, t) => dm.recentRooms(u, t))));
    } catch {
      setRecent([]);
    }
  }, [withAuth]);

  async function forget(code: string) {
    const before = recent;
    setRecent((list) => removeRecentRoom(list, code));
    try {
      await withAuth((u, t) => dm.removeRecentRoom(u, t, code));
    } catch {
      setRecent(before);
      setError('Could not remove the room. Try again.');
    }
  }

  const loadRooms = useCallback(async () => {
    try {
      const mine = await withAuth((u, t) => api.myRooms(u, t));
      setRooms(mine);
      // Locks and head count only come from the owner's participants endpoint (a few rooms).
      const found = await Promise.allSettled(
        mine.slice(0, 8).map((r) => withAuth((u, t) => api.roomParticipants(u, t, r.code))),
      );
      const next: Record<string, RoomExtra> = {};
      found.forEach((res, i) => {
        const room = mine[i];
        if (room && res.status === 'fulfilled') {
          next[room.code] = {
            locked: res.value.locked,
            chatClosed: res.value.chatClosed,
            count: res.value.participants.length,
          };
        }
      });
      setExtras(next);
    } catch {
      setRooms([]);
    }
  }, [withAuth]);

  /** Shows the change at once; undoes it with a message when the server says no. */
  async function change(code: string, patch: Partial<RoomExtra>, request: () => Promise<unknown>) {
    const before = extras[code];
    setExtras((m) => ({ ...m, [code]: patchExtra(m[code], patch) }));
    setError(null);
    try {
      await request();
    } catch (e) {
      setExtras((m) => {
        const rest = { ...m };
        if (before) rest[code] = before;
        else delete rest[code];
        return rest;
      });
      setError(hostActionMessage(e instanceof ApiFailure ? e.status : 0));
    }
  }

  async function endRoom(code: string) {
    setEnding(null);
    setError(null);
    try {
      await withAuth((u, t) => api.endRoom(u, t, code));
      setRooms((list) => list.filter((r) => r.code !== code));
    } catch (e) {
      setError(hostActionMessage(e instanceof ApiFailure ? e.status : 0));
    }
  }

  useEffect(() => {
    void loadRooms();
    void loadRecent();
  }, [loadRooms, loadRecent]);

  // Back from the background: the end time may have moved (the owner joined from another
  // device, ADR-0009), so read the open rooms again. Leaving a call remounts this screen.
  const appState = useRef<string | null | undefined>(AppState.currentState);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => {
      const previous = appState.current;
      appState.current = next;
      if (cameToForeground(previous, next)) void loadRooms();
    });
    return () => sub.remove();
  }, [loadRooms]);

  async function createRoom() {
    setBusy(true);
    setError(null);
    setCreateFailure(null);
    try {
      const room = await withAuth((u, t) => api.createRoom(u, t));
      setRooms((list) => [
        { code: room.code, expiresAt: room.expiresAt, createdAt: new Date().toISOString() },
        ...list,
      ]);
      setCode(formatRoomCode(room.code));
    } catch (e) {
      setCreateFailure(describeStartError(e, 'Could not create a room.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page edges={['top']}>
      <Keyboard>
        <Header title="Home" />
        <ScrollView
          contentContainerStyle={{ padding: 12, gap: 12, paddingBottom: 16 }}
          keyboardShouldPersistTaps="handled"
        >
          <GoldButton
            icon="add-circle"
            label="Create room"
            busy={busy}
            onPress={() => void createRoom()}
          />
          <ErrorText>{error}</ErrorText>
          <StartFailureNotice
            failure={createFailure}
            onManageRooms={() => setCreateFailure(null)}
          />
          <JoinRoomCard code={code} onCode={setCode} onJoin={onJoin} />
          <Text style={{ color: colors.muted, fontSize: 13, marginLeft: 6 }}>Your open rooms</Text>
          {rooms.length === 0 ? (
            <Text style={{ color: colors.muted, marginLeft: 6 }}>
              No open rooms. Create one to share its code.
            </Text>
          ) : (
            <View style={{ gap: 10 }}>
              {rooms.map((r) => {
                const view = roomTileView(r, extras[r.code], new Date());
                return (
                  <OpenRoomTile
                    key={r.code}
                    view={view}
                    busy={calls.busy}
                    onFill={() => setCode(view.title)}
                    onCopy={() => Clipboard.setString(view.title)}
                    onShare={() => void Share.share({ message: view.shareText })}
                    onJoin={() => void calls.joinCode(r.code, undefined, 'voice')}
                    onLock={() =>
                      void change(r.code, { locked: !view.locked }, () =>
                        withAuth((u, t) => api.setRoomLocked(u, t, r.code, !view.locked)),
                      )
                    }
                    onChat={() =>
                      void change(r.code, { chatClosed: !view.chatClosed }, () =>
                        withAuth((u, t) => api.setChatClosed(u, t, r.code, !view.chatClosed)),
                      )
                    }
                    onEnd={() => setEnding(r.code)}
                  />
                );
              })}
            </View>
          )}
          <Text style={{ color: colors.muted, fontSize: 13, marginLeft: 6 }}>Recent rooms</Text>
          {recent.length === 0 ? (
            <Text style={{ color: colors.muted, marginLeft: 6 }}>
              Rooms you join with a code show up here.
            </Text>
          ) : (
            <Glass blur={false} style={{ borderRadius: 18 }}>
              <View>
                {recent.map((r) => {
                  const v = recentRoomView(r, new Date());
                  return (
                    <View
                      key={r.code}
                      style={{ opacity: v.ended ? 0.5 : 1 }}
                      accessibilityLabel={v.ended ? `${v.title}. Ended` : undefined}
                    >
                      <MenuRow
                        icon="time-outline"
                        title={v.title}
                        sub={v.sub}
                        right={
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            {v.joinable ? (
                              <IconButton
                                icon="enter"
                                label={`Join room ${v.title}`}
                                tone="gold"
                                size={38}
                                disabled={calls.busy}
                                onPress={() => void calls.joinCode(v.code, undefined, 'voice')}
                              />
                            ) : null}
                            <IconButton
                              icon="close"
                              label={`Remove room ${v.title} from recent rooms`}
                              size={38}
                              onPress={() => void forget(v.code)}
                            />
                          </View>
                        }
                      />
                    </View>
                  );
                })}
              </View>
            </Glass>
          )}
          <StartFailureNotice failure={calls.failure} onManageRooms={calls.clearError} />
          <ConfirmSheet
            visible={ending !== null}
            danger
            title="End this room?"
            message="It closes for everyone and its group chat is removed. This cannot be undone."
            confirmLabel="End room"
            onCancel={() => setEnding(null)}
            onConfirm={() => ending && void endRoom(ending)}
          />
        </ScrollView>
      </Keyboard>
    </Page>
  );
}
