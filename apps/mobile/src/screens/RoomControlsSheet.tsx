import type { Participant } from 'livekit-client';
import { useMemo, useState } from 'react';
import { ScrollView, Switch, Text, useWindowDimensions, View } from 'react-native';
import { readPermissions } from '../lib/roomControls';
import { useRoomAdmin } from '../lib/useRoomAdmin';
import { colors } from '../theme';
import { Avatar, ConfirmSheet, Glass, GlassButton, GlassSheet, type IconName } from '../ui';
import Ionicons from '@expo/vector-icons/Ionicons';

const TRACK = { false: 'rgba(120,120,135,0.5)', true: colors.accent };

function SwitchRow({
  icon,
  label,
  hint,
  value,
  disabled,
  onValue,
}: {
  icon: IconName;
  label: string;
  hint?: string;
  value: boolean;
  disabled?: boolean;
  onValue: (v: boolean) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}>
      <Ionicons name={icon} size={20} color={colors.accent} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.fg, fontSize: 15, fontWeight: '600' }}>{label}</Text>
        {hint ? <Text style={{ color: colors.muted, fontSize: 12 }}>{hint}</Text> : null}
      </View>
      <Switch
        value={value}
        disabled={disabled}
        onValueChange={onValue}
        trackColor={TRACK}
        thumbColor={value ? colors.accentInk : '#d8d8e0'}
        accessibilityLabel={label}
      />
    </View>
  );
}

/** Owner-only glass sheet: the room switches, mics and cameras for all, and one card per person. */
export function RoomControlsSheet({
  visible,
  onClose,
  code,
  participants,
}: {
  visible: boolean;
  onClose: () => void;
  code: string;
  /** Everyone in the call, from LiveKit; the owner (local) is left out of the list. */
  participants: readonly Participant[];
}) {
  const { height } = useWindowDimensions();
  const people = useMemo(
    () =>
      participants
        .filter((p) => !p.isLocal)
        .map((p) => ({
          identity: p.identity,
          name: p.name || 'Guest',
          ...(() => {
            const r = readPermissions(
              p.permissions?.canPublishSources as unknown as number[] | undefined,
              p.permissions?.canPublish,
            );
            return { canMicrophone: r.canMicrophone, canCamera: r.canCamera };
          })(),
        })),
    // Identities and grants change with the call; the sheet re-reads them when it opens.
    [participants.map((p) => p.identity).join('|'), visible],
  );
  const admin = useRoomAdmin(code, visible, people);
  const [removing, setRemoving] = useState<{ identity: string; name: string } | null>(null);
  const allMicOff = admin.perms.allMicOff;
  const allCamOff = admin.perms.allCamOff;

  return (
    <GlassSheet visible={visible} onClose={onClose} title="Room controls">
      <ScrollView style={{ maxHeight: height * 0.62 }} contentContainerStyle={{ gap: 10 }}>
        <SwitchRow
          icon="lock-closed"
          label="Lock room"
          hint="Nobody new can join."
          value={admin.locked}
          disabled={admin.busy}
          onValue={(v) => void admin.setLocked(v)}
        />
        <SwitchRow
          icon="chatbubble-ellipses"
          label="Lock chat"
          hint="Only you can send messages."
          value={admin.chatClosed}
          disabled={admin.busy}
          onValue={(v) => void admin.setChatClosed(v)}
        />
        <SwitchRow
          icon="mic-off"
          label="Mics off for everyone"
          value={allMicOff}
          disabled={admin.busy}
          onValue={(v) => void admin.setEveryone('mic', v)}
        />
        <SwitchRow
          icon="videocam-off"
          label="Cameras off for everyone"
          value={allCamOff}
          disabled={admin.busy}
          onValue={(v) => void admin.setEveryone('cam', v)}
        />
        {admin.error ? (
          <Text accessibilityRole="alert" style={{ color: colors.danger, fontSize: 14 }}>
            {admin.error}
          </Text>
        ) : null}
        <Text style={{ color: colors.muted, fontSize: 13, marginTop: 4 }}>People</Text>
        {people.length === 0 ? (
          <Text style={{ color: colors.muted }}>Nobody else is in the room yet.</Text>
        ) : (
          people.map((person) => (
            <Glass key={person.identity} blur={false} style={{ borderRadius: 16, padding: 10 }}>
              <View style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Avatar name={person.name} size={36} />
                  <Text numberOfLines={1} style={{ flex: 1, color: colors.fg, fontSize: 16 }}>
                    {person.name}
                  </Text>
                </View>
                <SwitchRow
                  icon="mic"
                  label={`Microphone for ${person.name}`}
                  value={!admin.off('mic', person.identity)}
                  disabled={admin.busy}
                  onValue={(allowed) => void admin.setPerson('mic', person.identity, !allowed)}
                />
                <SwitchRow
                  icon="videocam"
                  label={`Camera for ${person.name}`}
                  value={!admin.off('cam', person.identity)}
                  disabled={admin.busy}
                  onValue={(allowed) => void admin.setPerson('cam', person.identity, !allowed)}
                />
                <GlassButton
                  danger
                  icon="person-remove"
                  label="Remove from room"
                  disabled={admin.busy}
                  onPress={() => setRemoving({ identity: person.identity, name: person.name })}
                />
              </View>
            </Glass>
          ))
        )}
      </ScrollView>
      <GlassButton label="Done" onPress={onClose} />
      <ConfirmSheet
        visible={removing !== null}
        danger
        title={`Remove ${removing?.name ?? ''}?`}
        message="They leave the call and cannot rejoin this room."
        confirmLabel="Remove"
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const target = removing;
          setRemoving(null);
          if (target) void admin.remove(target.identity);
        }}
      />
    </GlassSheet>
  );
}
