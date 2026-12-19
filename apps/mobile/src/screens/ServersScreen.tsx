import { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { apiUrlFor, checkHealth, type HealthState } from '../lib/servers';
import { useStore } from '../state/store';
import { colors } from '../theme';
import { Backdrop, ErrorText, Field, Glass, GoldButton, GlassButton, Title } from '../ui';

/** Server tiles (same idea as the desktop's ADR-0023): pick one, add by address, check health. */
export function ServersScreen({ onDone }: { onDone?: () => void }) {
  const store = useStore();
  const [health, setHealth] = useState<Record<string, HealthState>>({});
  const [adding, setAdding] = useState(false);
  const [address, setAddress] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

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
      return Alert.alert(
        'Server not answering',
        'Nothing answered at that address. Is Tailscale on, and the server running? Add it anyway?',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Add anyway', onPress: () => void save() },
        ],
      );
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

  return (
    <Backdrop>
      <SafeAreaView style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }}>
          <Title sub="Pick the HostBridge server to use. Tailscale must be on for private addresses.">
            Server
          </Title>
          {store.servers.map((s) => {
            const state = health[s.id] ?? 'checking';
            const active = store.selected?.id === s.id;
            return (
              <Pressable key={s.id} onPress={() => void store.select(s.id).then(onDone)}>
                <Glass
                  style={{
                    padding: 18,
                    borderColor: active ? colors.accent : colors.glassBorder,
                  }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View
                      style={{
                        width: 12,
                        height: 12,
                        borderRadius: 6,
                        backgroundColor:
                          state === 'online'
                            ? colors.ok
                            : state === 'offline'
                              ? colors.danger
                              : colors.warn,
                      }}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: colors.fg, fontSize: 17, fontWeight: '600' }}>
                        {s.address}
                      </Text>
                      <Text style={{ color: colors.muted, fontSize: 13 }}>
                        {state === 'online'
                          ? 'Online'
                          : state === 'offline'
                            ? 'Offline'
                            : 'Checking'}
                        {active ? ' · in use' : ''}
                      </Text>
                    </View>
                    <Pressable onPress={() => void check(s.id, s.address)} hitSlop={10}>
                      <Text style={{ color: colors.accent }}>Refresh</Text>
                    </Pressable>
                    <Pressable
                      hitSlop={10}
                      onPress={() =>
                        Alert.alert('Remove server', `Remove ${s.address}?`, [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Remove',
                            style: 'destructive',
                            onPress: () => void store.remove(s.id),
                          },
                        ])
                      }
                    >
                      <Text style={{ color: colors.danger }}>Remove</Text>
                    </Pressable>
                  </View>
                </Glass>
              </Pressable>
            );
          })}
          {adding ? (
            <Glass style={{ padding: 18, gap: 14 }}>
              <Field
                label="Server address"
                placeholder="100.64.0.5 or my-pc.tailnet.ts.net"
                value={address}
                onChangeText={setAddress}
                keyboardType="url"
              />
              <ErrorText>{error}</ErrorText>
              <GoldButton label="Check and add" onPress={() => void submit()} busy={busy} />
              <GlassButton label="Cancel" onPress={() => setAdding(false)} />
            </Glass>
          ) : (
            <Pressable onPress={() => setAdding(true)}>
              <Glass style={{ padding: 22, alignItems: 'center' }}>
                <Text style={{ color: colors.accent, fontSize: 17, fontWeight: '600' }}>
                  + Add a server
                </Text>
              </Glass>
            </Pressable>
          )}
          {onDone && store.selected ? <GlassButton label="Back" onPress={onDone} /> : null}
        </ScrollView>
      </SafeAreaView>
    </Backdrop>
  );
}
