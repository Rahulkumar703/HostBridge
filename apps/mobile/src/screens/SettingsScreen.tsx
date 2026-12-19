import { useState } from 'react';
import { Alert, ScrollView, Text } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { APP_VERSION, checkForUpdate, downloadUpdate, installUpdate } from '../lib/updater';
import type { UpdateState } from '../lib/update';
import { useStore } from '../state/store';
import { colors } from '../theme';
import { Backdrop, ErrorText, Glass, GlassButton, GoldButton, Title } from '../ui';

/** Account, server and the update check (from GitHub releases, like the desktop's About page). */
export function SettingsScreen({
  onBack,
  onServers,
}: {
  onBack: () => void;
  onServers: () => void;
}) {
  const store = useStore();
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
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
          <Title>Settings</Title>
          <Glass style={{ padding: 18, gap: 12 }}>
            <Text style={{ color: colors.muted }}>Account</Text>
            <Text style={{ color: colors.fg, fontSize: 17 }}>
              {store.session
                ? `${store.session.user.displayName} (${store.session.user.email})`
                : 'Guest'}
            </Text>
            {store.session ? (
              <GlassButton label="Sign out" onPress={() => void store.signOut()} />
            ) : null}
            <Text style={{ color: colors.muted, marginTop: 6 }}>Server</Text>
            <Text style={{ color: colors.fg, fontSize: 17 }}>{store.selected?.address}</Text>
            <GlassButton label="Change server" onPress={onServers} />
          </Glass>
          <Glass style={{ padding: 18, gap: 12 }}>
            <Text style={{ color: colors.muted }}>About</Text>
            <Text style={{ color: colors.fg, fontSize: 17 }}>HostBridge mobile {APP_VERSION}</Text>
            <Text style={{ color: colors.muted }}>{text}</Text>
            {update.state === 'error' ? <ErrorText>{update.message}</ErrorText> : null}
            {update.state === 'available' ? (
              <GoldButton label="Download update" onPress={() => void download()} />
            ) : update.state === 'ready' ? (
              <GoldButton label="Install update" onPress={() => void install()} />
            ) : (
              <GlassButton label="Check for updates" onPress={() => void check()} />
            )}
          </Glass>
          <GlassButton label="Back" onPress={onBack} />
        </ScrollView>
      </SafeAreaView>
    </Backdrop>
  );
}
