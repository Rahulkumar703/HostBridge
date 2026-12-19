import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ApiFailure } from '../lib/api';
import { useStore } from '../state/store';
import { colors } from '../theme';
import { Backdrop, ErrorText, Field, Glass, GlassButton, GoldButton, Title } from '../ui';

/** Sign in, create an account, or continue as a guest (guests only need a name, decision D-08). */
export function AuthScreen({ onGuest, onServers }: { onGuest: () => void; onServers: () => void }) {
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
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            contentContainerStyle={{ padding: 20, gap: 18 }}
            keyboardShouldPersistTaps="handled"
          >
            <Title sub={store.selected?.address ?? ''}>HostBridge</Title>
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
              <GlassButton label="Join as a guest" onPress={onGuest} />
              <GlassButton label="Change server" onPress={onServers} />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Backdrop>
  );
}
