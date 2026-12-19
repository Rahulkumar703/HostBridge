import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { ActivityIndicator, BackHandler, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useEffect } from 'react';
import { AuthScreen } from './screens/AuthScreen';
import { CallScreen } from './screens/CallScreen';
import { HomeScreen, type JoinRequest } from './screens/HomeScreen';
import { ServersScreen } from './screens/ServersScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { StoreProvider, useStore } from './state/store';
import { colors } from './theme';

type Page = 'main' | 'servers' | 'settings';

function Root() {
  const store = useStore();
  const [page, setPage] = useState<Page>('main');
  const [guest, setGuest] = useState(false);
  const [call, setCall] = useState<JoinRequest | null>(null);

  // Android back button: leave sub-pages, never close the app mid-call by accident.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (call) return true;
      if (page !== 'main') {
        setPage('main');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [call, page]);

  if (!store.ready) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center' }}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }
  if (call) return <CallScreen join={call} onLeave={() => setCall(null)} />;
  if (!store.selected || page === 'servers') {
    return <ServersScreen onDone={store.selected ? () => setPage('main') : undefined} />;
  }
  if (page === 'settings') {
    return <SettingsScreen onBack={() => setPage('main')} onServers={() => setPage('servers')} />;
  }
  if (!store.session && !guest) {
    return <AuthScreen onGuest={() => setGuest(true)} onServers={() => setPage('servers')} />;
  }
  return (
    <HomeScreen
      onJoin={setCall}
      onServers={() => setPage('servers')}
      onSettings={() => setPage('settings')}
    />
  );
}

export function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <StoreProvider>
        <Root />
      </StoreProvider>
    </SafeAreaProvider>
  );
}
