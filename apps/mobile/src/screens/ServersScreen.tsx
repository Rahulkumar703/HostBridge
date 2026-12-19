import { useCallback, useEffect, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { apiUrlFor, checkHealth, type HealthState } from '../lib/servers';
import { useStore } from '../state/store';
import { colors } from '../theme';
import {
  ConfirmSheet,
  ErrorText,
  Field,
  Glass,
  GlassButton,
  GoldButton,
  Header,
  IconButton,
  Keyboard,
  Page,
} from '../ui';

/** Server tiles (same idea as the desktop's ADR-0023): pick one, add by address, check health. */
export function ServersScreen({ onDone }: { onDone?: () => void }) {
  const store = useStore();
  const [health, setHealth] = useState<Record<string, HealthState>>({});
  const [adding, setAdding] = useState(false);
  const [address, setAddress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [askAdd, setAskAdd] = useState(false);
  const [askRemove, setAskRemove] = useState<{ id: string; address: string } | null>(null);

  const check = useCallback(async (id: string, addr: string) => {
    const url = apiUrlFor(addr);
    setHealth((h) => ({ ...h, [id]: 'checking' }));
    const ok = url ? await checkHealth(url) : false;
    setHealth((h) => ({ ...h, [id]: ok ? 'online' : 'offline' }));
  }, []);

  useEffect(() => {
    store.servers.forEach((s) => void check(s.id, s.address));
  }, [store.servers, check]);

  async function submit() {
    setError(null);
    setBusy(true);
    const url = apiUrlFor(address);
    if (!url) {
      setBusy(false);
      return setError('Enter an IP address or name, like 100.64.0.5');
    }
    const reachable = await checkHealth(url);
    setBusy(false);
    if (!reachable) {
      return setAskAdd(true);
    }
    await save();
  }

  async function save() {
    const result = await store.add(address);
    if (result === 'ok') {
      setAdding(false);
      setAddress('');
    } else {
      setError(
        result === 'duplicate'
          ? 'That server is already in the list.'
          : result === 'full'
            ? 'Up to 10 servers. Remove one first.'
            : 'Enter an IP address or name.',
      );
    }
  }

  const dotColor = (state: HealthState) =>
    state === 'online' ? colors.ok : state === 'offline' ? colors.danger : colors.warn;

  return (
    <Page>
      <Keyboard>
        <Header
          title="API & keys"
          sub="Tailscale must be on for private addresses."
          onBack={onDone && store.selected ? onDone : undefined}
        />
        <ScrollView
          contentContainerStyle={{ padding: 12, gap: 10 }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {store.servers.map((s) => {
              const state = health[s.id] ?? 'checking';
              const active = store.selected?.id === s.id;
              const word =
                state === 'online' ? 'Online' : state === 'offline' ? 'Offline' : 'Checking';
              return (
                <Pressable
                  key={s.id}
                  style={{ width: '47.5%' }}
                  accessibilityRole="button"
                  accessibilityLabel={`${s.address}, ${word}${active ? ', in use' : ''}`}
                  onPress={() => void store.select(s.id).then(onDone)}
                >
                  <Glass
                    style={{
                      padding: 14,
                      gap: 10,
                      minHeight: 120,
                      borderColor: active ? colors.accent : colors.glassBorder,
                      borderWidth: active ? 2 : 1,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Ionicons name="server" size={26} color={colors.accent} />
                      <View style={{ flex: 1 }} />
                      {active ? (
                        <Ionicons name="checkmark-circle" size={22} color={colors.accent} />
                      ) : null}
                    </View>
                    <Text
                      numberOfLines={2}
                      style={{ color: colors.fg, fontSize: 16, fontWeight: '600' }}
                    >
                      {s.address}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <View
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: 5,
                          backgroundColor: dotColor(state),
                        }}
                      />
                      <Text style={{ color: colors.muted, fontSize: 13, flex: 1 }}>{word}</Text>
                      <IconButton
                        icon="refresh"
                        label={`Check ${s.address}`}
                        tone="plain"
                        size={34}
                        onPress={() => void check(s.id, s.address)}
                      />
                      <IconButton
                        icon="trash-outline"
                        label={`Remove ${s.address}`}
                        tone="plain"
                        size={34}
                        onPress={() => setAskRemove({ id: s.id, address: s.address })}
                      />
                    </View>
                  </Glass>
                </Pressable>
              );
            })}
            {adding ? null : (
              <Pressable
                style={{ width: '47.5%' }}
                accessibilityRole="button"
                accessibilityLabel="Add a server"
                onPress={() => setAdding(true)}
              >
                <Glass
                  style={{
                    minHeight: 120,
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    borderStyle: 'dashed',
                  }}
                >
                  <Ionicons name="add-circle" size={40} color={colors.accent} />
                  <Text style={{ color: colors.accent, fontSize: 15, fontWeight: '600' }}>
                    Add a server
                  </Text>
                </Glass>
              </Pressable>
            )}
          </View>
          {adding ? (
            <Glass style={{ padding: 18, gap: 14 }}>
              <Field
                label="Server address"
                placeholder="100.64.0.5 or my-pc.tailnet.ts.net"
                value={address}
                onChangeText={setAddress}
                keyboardType="url"
                autoFocus
              />
              <ErrorText>{error}</ErrorText>
              <GoldButton
                icon="checkmark"
                label="Check and add"
                onPress={() => void submit()}
                busy={busy}
              />
              <GlassButton label="Cancel" onPress={() => setAdding(false)} />
            </Glass>
          ) : null}
        </ScrollView>
      </Keyboard>
      <ConfirmSheet
        visible={askAdd}
        title="Server not answering"
        message="Nothing answered at that address. Is Tailscale on, and the server running? Add it anyway?"
        confirmLabel="Add anyway"
        onCancel={() => setAskAdd(false)}
        onConfirm={() => {
          setAskAdd(false);
          void save();
        }}
      />
      <ConfirmSheet
        visible={askRemove !== null}
        title="Remove server"
        message={askRemove ? `Remove ${askRemove.address}?` : undefined}
        confirmLabel="Remove"
        danger
        onCancel={() => setAskRemove(null)}
        onConfirm={() => {
          if (askRemove) void store.remove(askRemove.id);
          setAskRemove(null);
        }}
      />
    </Page>
  );
}
