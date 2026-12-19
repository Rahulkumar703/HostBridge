import { useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Alert, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { APP_VERSION, checkForUpdate, downloadUpdate, installUpdate } from '../lib/updater';
import type { UpdateState } from '../lib/update';
import { useStore } from '../state/store';
import { colors } from '../theme';
import { useDm } from '../state/dm';
import {
  Avatar,
  Backdrop,
  ErrorText,
  Glass,
  GlassButton,
  GoldButton,
  Header,
  type IconName,
} from '../ui';

function CardTitle({ icon, children }: { icon: IconName; children: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Ionicons name={icon} size={18} color={colors.accent} />
      <Text style={{ color: colors.muted, fontSize: 13, fontWeight: '600' }}>{children}</Text>
    </View>
  );
}

/** Account, privacy, server and the update check (from GitHub releases, like the desktop's About page). */
export function SettingsScreen({
  onServers,
  onJoinCode,
}: {
  onServers: () => void;
  onJoinCode: () => void;
}) {
  const store = useStore();
  const dm = useDm();
  const [switchError, setSwitchError] = useState<string | null>(null);

  async function toggleDiscoverable(value: boolean) {
    setSwitchError(null);
    try {
      await dm.setDiscoverable(value);
    } catch {
      setSwitchError('Could not change this. Check the connection.');
    }
  }

  const [update, setUpdate] = useState<UpdateState>({ state: 'idle' });

  async function check() {
    setUpdate({ state: 'checking' });
    setUpdate(await checkForUpdate());
  }

  async function download() {
    if (update.state !== 'available') return;
    const target = update.update;
    setUpdate({ state: 'downloading', update: target, percent: 0 });
    try {
      const fileUri = await downloadUpdate(target, (percent) =>
        setUpdate({ state: 'downloading', update: target, percent }),
      );
      setUpdate({ state: 'ready', update: target, fileUri });
    } catch (e) {
      setUpdate({ state: 'error', message: e instanceof Error ? e.message : 'Download failed.' });
    }
  }

  async function install() {
    if (update.state !== 'ready') return;
    try {
      await installUpdate(update.fileUri);
    } catch {
      Alert.alert(
        'Could not open the installer',
        'Allow HostBridge to install apps in Android settings, then try again.',
      );
    }
  }

  const text =
    update.state === 'checking'
      ? 'Checking...'
      : update.state === 'up_to_date'
        ? 'You have the newest version.'
        : update.state === 'available'
          ? `Version ${update.update.version} is available.`
          : update.state === 'downloading'
            ? `Downloading ${update.update.version}: ${update.percent}%`
            : update.state === 'ready'
              ? `Version ${update.update.version} is ready to install.`
              : '';

  return (
    <Backdrop>
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        <Header title="Settings" />
        <ScrollView contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 32 }}>
          <Glass style={{ padding: 18, gap: 14 }}>
            <CardTitle icon="person">Account</CardTitle>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <Avatar name={store.displayName || '?'} size={52} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.fg, fontSize: 18, fontWeight: '600' }}>
                  {store.session?.user.displayName}
                </Text>
                <Text style={{ color: colors.muted }}>{store.session?.user.email}</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.fg, fontSize: 16 }}>Discoverable</Text>
                <Text style={{ color: colors.muted, fontSize: 13 }}>
                  Let others on this server find you by name.
                </Text>
              </View>
              <Switch
                accessibilityLabel="Discoverable"
                value={dm.me?.discoverable ?? false}
                disabled={dm.me === null}
                onValueChange={(v) => void toggleDiscoverable(v)}
                trackColor={{ false: colors.line, true: colors.accentDeep }}
                thumbColor={dm.me?.discoverable ? colors.accent : '#cfcfd6'}
              />
            </View>
            <ErrorText>{switchError}</ErrorText>
          </Glass>

          <Glass style={{ padding: 18, gap: 14 }}>
            <CardTitle icon="server">Server</CardTitle>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <Text style={{ color: colors.fg, fontSize: 17, flex: 1 }}>
                {store.selected?.address}
              </Text>
            </View>
            <GlassButton icon="swap-horizontal" label="Change server" onPress={onServers} />
            <GlassButton icon="keypad" label="Join a call with a code" onPress={onJoinCode} />
          </Glass>

          <Glass style={{ padding: 18, gap: 12 }}>
            <CardTitle icon="information-circle">About</CardTitle>
            <Text style={{ color: colors.fg, fontSize: 17 }}>HostBridge mobile {APP_VERSION}</Text>
            <Text style={{ color: colors.muted }}>{text}</Text>
            {update.state === 'error' ? <ErrorText>{update.message}</ErrorText> : null}
            {update.state === 'available' ? (
              <GoldButton icon="download" label="Download update" onPress={() => void download()} />
            ) : update.state === 'ready' ? (
              <GoldButton
                icon="checkmark-done"
                label="Install update"
                onPress={() => void install()}
              />
            ) : (
              <GlassButton icon="refresh" label="Check for updates" onPress={() => void check()} />
            )}
          </Glass>

          <GlassButton
            danger
            icon="log-out"
            label="Sign out"
            onPress={() => void store.signOut()}
          />
        </ScrollView>
      </SafeAreaView>
    </Backdrop>
  );
}
