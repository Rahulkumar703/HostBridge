import { Text, View } from 'react-native';
import type { RoomTileView } from '../lib/roomControls';
import { colors } from '../theme';
import { Glass, IconButton, PressScale } from '../ui';

/**
 * One of your open rooms: dashed code, time left, people, and the owner's quick actions.
 * Tapping the body fills the join box (as before); the icons never trigger that.
 */
export function OpenRoomTile({
  view,
  busy,
  onFill,
  onCopy,
  onShare,
  onJoin,
  onLock,
  onChat,
  onEnd,
}: {
  view: RoomTileView;
  busy: boolean;
  onFill: () => void;
  onCopy: () => void;
  onShare: () => void;
  onJoin: () => void;
  onLock: () => void;
  onChat: () => void;
  onEnd: () => void;
}) {
  const sub = [view.expiry, view.people].filter(Boolean).join('  -  ');
  return (
    <Glass blur={false} style={{ borderRadius: 18 }}>
      <View style={{ padding: 12, gap: 10 }}>
        <PressScale
          onPress={onFill}
          label={`Room ${view.title}. ${sub}. Tap to fill the code`}
          style={{ minHeight: 48 }}
        >
          <View style={{ gap: 4 }}>
            <View
              style={{
                alignSelf: 'flex-start',
                borderWidth: 1.5,
                borderStyle: 'dashed',
                borderColor: 'rgba(232,201,135,0.6)',
                borderRadius: 10,
                paddingHorizontal: 10,
                paddingVertical: 4,
              }}
            >
              <Text style={{ color: colors.accent, fontSize: 18, fontWeight: '700' }}>
                {view.title}
              </Text>
            </View>
            <Text style={{ color: colors.muted, fontSize: 13 }}>{sub}</Text>
            {view.locked || view.chatClosed ? (
              <Text style={{ color: colors.muted, fontSize: 12 }}>
                {[view.locked ? 'Room locked' : '', view.chatClosed ? 'Chat locked' : '']
                  .filter(Boolean)
                  .join('  -  ')}
              </Text>
            ) : null}
          </View>
        </PressScale>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          <IconButton
            icon="copy-outline"
            label={`Copy code ${view.title}`}
            size={40}
            onPress={onCopy}
          />
          <IconButton
            icon="share-social"
            label={`Share room ${view.title}`}
            size={40}
            onPress={onShare}
          />
          <IconButton
            icon="enter"
            label={`Join room ${view.title}`}
            tone="gold"
            size={40}
            disabled={busy}
            onPress={onJoin}
          />
          <IconButton
            icon={view.locked ? 'lock-closed' : 'lock-open-outline'}
            label={view.locked ? 'Unlock room' : 'Lock room'}
            size={40}
            active={view.locked}
            onPress={onLock}
          />
          <IconButton
            icon={view.chatClosed ? 'chatbubble-ellipses' : 'chatbubble-ellipses-outline'}
            label={view.chatClosed ? 'Unlock chat' : 'Lock chat'}
            size={40}
            active={view.chatClosed}
            onPress={onChat}
          />
          <IconButton
            icon="trash"
            label={`End room ${view.title}`}
            tone="danger"
            size={40}
            onPress={onEnd}
          />
        </View>
      </View>
    </Glass>
  );
}
