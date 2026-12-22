import { useState } from 'react';
import { Linking, ScrollView, Text, View } from 'react-native';
import { Checkbox } from '../components/Checkbox';
import { GITHUB_OWNER, GITHUB_REPO, type UpdateState } from '../lib/update';
import { APP_VERSION, checkForUpdate, downloadUpdate, installUpdate } from '../lib/updater';
import { useDm } from '../state/dm';
import { useStore } from '../state/store';
import { colors } from '../theme';
import {
  Avatar,
  ConfirmSheet,
  ErrorText,
  Glass,
  GlassButton,
  GoldButton,
  Header,
  MenuRow,
  Page,
} from '../ui';

type Section = 'menu' | 'profile' | 'about';

const REPO_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}`;

/** Settings menu like the desktop: Profile, API & keys (servers), About; each opens a sub-screen. */
export function SettingsScreen({ onServers }: { onServers: () => void }) {
  const [section, setSection] = useState<Section>('menu');
  const store = useStore();
  if (section === 'profile') return <Profile onBack={() => setSection('menu')} />;
  if (section === 'about') return <About onBack={() => setSection('menu')} />;
  return (
    <Page edges={['top']}>
      <Header title="Settings" />
      <ScrollView contentContainerStyle={{ padding: 12, gap: 12 }}>
        <Glass blur={false} style={{ borderRadius: 18 }}>
          <MenuRow
            icon="person"
            title="Profile"
            sub={store.session?.user.displayName ?? 'Name, discoverable, sign out'}
            onPress={() => setSection('profile')}
          />
          <MenuRow
            icon="key"
            title="API & keys"
            sub={store.selected?.address ?? 'Servers'}
            onPress={onServers}
          />
          <MenuRow
            icon="information-circle"
            title="About"
            sub={`Version ${APP_VERSION}, updates, links`}
            onPress={() => setSection('about')}
          />
        </Glass>
      </ScrollView>
    </Page>
  );
}

function Profile({ onBack }: { onBack: () => void }) {
  const store = useStore();
  const dm = useDm();
  const [switchError, setSwitchError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);

  async function toggleDiscoverable(value: boolean) {
    setSwitchError(null);
    try {
      await dm.setDiscoverable(value);
    } catch {
      setSwitchError('Could not change this. Check the connection.');
    }
  }

  return (
    <Page edges={['top']}>
      <Header title="Profile" onBack={onBack} />
      <ScrollView contentContainerStyle={{ padding: 12, gap: 12 }}>
        <Glass style={{ padding: 14, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Avatar name={store.displayName || '?'} size={48} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.fg, fontSize: 17, fontWeight: '600' }}>
                {store.session?.user.displayName}
              </Text>
              <Text style={{ color: colors.muted, fontSize: 13 }}>{store.session?.user.email}</Text>
            </View>
          </View>
          <Checkbox
            label="Discoverable"
            hint="Let others on this server find you by name."
            checked={dm.me?.discoverable ?? false}
            disabled={dm.me === null}
            onChange={(v) => void toggleDiscoverable(v)}
          />
          <ErrorText>{switchError}</ErrorText>
        </Glass>
        <GlassButton danger icon="log-out" label="Sign out" onPress={() => setConfirm(true)} />
      </ScrollView>
      <ConfirmSheet
        visible={confirm}
        title="Sign out?"
        message="You can sign in again at any time."
        confirmLabel="Sign out"
        danger
        onCancel={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          void store.signOut();
        }}
      />
    </Page>
  );
}

function About({ onBack }: { onBack: () => void }) {
  const [update, setUpdate] = useState<UpdateState>({ state: 'idle' });
  const [sheet, setSheet] = useState(false);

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
      setSheet(true);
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
    <Page edges={['top']}>
      <Header title="About" onBack={onBack} />
      <ScrollView contentContainerStyle={{ padding: 12, gap: 12 }}>
        <Glass style={{ padding: 14, gap: 10 }}>
          <Text style={{ color: colors.fg, fontSize: 17, fontWeight: '600' }}>
            HostBridge mobile {APP_VERSION}
          </Text>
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
        <Glass blur={false} style={{ borderRadius: 18 }}>
          <MenuRow
            icon="logo-github"
            title="Project on GitHub"
            sub={REPO_URL.replace('https://', '')}
            onPress={() => void Linking.openURL(REPO_URL)}
          />
          <MenuRow
            icon="download"
            title="Releases"
            sub="All versions and notes"
            onPress={() => void Linking.openURL(`${REPO_URL}/releases`)}
          />
        </Glass>
      </ScrollView>
      <ConfirmSheet
        visible={sheet}
        title="Could not open the installer"
        message="Allow HostBridge to install apps in Android settings, then try again."
        confirmLabel="OK"
        onCancel={() => setSheet(false)}
        onConfirm={() => setSheet(false)}
      />
    </Page>
  );
}
