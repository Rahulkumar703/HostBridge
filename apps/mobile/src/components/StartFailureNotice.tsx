import { View } from 'react-native';
import type { StartFailure } from '../lib/startFailure';
import { ErrorText, GlassButton } from '../ui';

/** The message for a room or call that could not start, with "Manage rooms" for the room limit. */
export function StartFailureNotice({
  failure,
  onManageRooms,
}: {
  failure: StartFailure | null;
  /** Goes to Home, where the open rooms have an End button; also closes the message. */
  onManageRooms: () => void;
}) {
  if (!failure) return null;
  return (
    <View style={{ gap: 8 }} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <ErrorText>{failure.message}</ErrorText>
      {failure.action === 'manage_rooms' ? (
        <GlassButton icon="albums-outline" label="Manage rooms" onPress={onManageRooms} />
      ) : null}
    </View>
  );
}
