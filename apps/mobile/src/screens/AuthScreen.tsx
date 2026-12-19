import { useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiFailure } from '../lib/api';
import { useStore } from '../state/store';
import { colors } from '../theme';
import { Backdrop, ErrorText, Field, Glass, GlassButton, GoldButton, Keyboard } from '../ui';

/** Sign in or create an account. Chat needs an account; a room code still works without one. */
export function AuthScreen({
  onJoinCode,
  onServers,
}: {
  onJoinCode: () => void;
  onServers: () => void;
}) {
  const store = useStore();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState(store.guestName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    setBusy(true);
    try {
      if (mode === 'login') await store.signIn(email.trim(), password);
      else await store.register(email.trim(), password, name.trim());
    } catch (e) {
      setError(e instanceof ApiFailure ? e.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Backdrop>
      <SafeAreaView style={{ flex: 1 }}>
        <Keyboard>
          <ScrollView
            contentContainerStyle={{ padding: 20, gap: 18 }}
            keyboardShouldPersistTaps="handled"
          >
            <View style={{ alignItems: 'center', gap: 6, paddingTop: 16 }}>
              <View
                style={{
                  width: 72,
                  height: 72,
                  borderRadius: 36,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: 'rgba(232,201,135,0.14)',
                  borderWidth: 1,
                  borderColor: 'rgba(232,201,135,0.4)',
                }}
              >
                <Ionicons name="chatbubbles" size={34} color={colors.accent} />
              </View>
              <Text
                accessibilityRole="header"
                style={{ color: colors.fg, fontSize: 28, fontWeight: '700' }}
              >
                {mode === 'login' ? 'Welcome back' : 'Create your account'}
              </Text>
              <Text style={{ color: colors.muted }}>{store.selected?.address ?? ''}</Text>
            </View>
            <Glass style={{ padding: 18, gap: 14 }}>
              {mode === 'register' ? (
                <Field
                  label="Your name"
                  value={name}
                  onChangeText={setName}
                  autoCapitalize="words"
                />
              ) : null}
              <Field
                label="Email"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
              />
              <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry />
              <ErrorText>{error}</ErrorText>
              <GoldButton
                icon={mode === 'login' ? 'log-in' : 'person-add'}
                label={mode === 'login' ? 'Sign in' : 'Create account'}
                onPress={() => void submit()}
                busy={busy}
              />
              <Text
                onPress={() => setMode(mode === 'login' ? 'register' : 'login')}
                style={{ color: colors.accent, textAlign: 'center', padding: 4 }}
              >
                {mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'}
              </Text>
            </Glass>
            <View style={{ gap: 10 }}>
              <GlassButton icon="keypad" label="Join a call with a code" onPress={onJoinCode} />
              <GlassButton icon="server" label="Change server" onPress={onServers} />
            </View>
          </ScrollView>
        </Keyboard>
      </SafeAreaView>
    </Backdrop>
  );
}
