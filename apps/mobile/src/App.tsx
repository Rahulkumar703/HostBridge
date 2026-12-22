import type { AnyConversation } from '@hostbridge/shared';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { JoinRequest } from './lib/join';
import { totalUnreadAny } from './lib/conversations';
import { AuthScreen } from './screens/AuthScreen';
import { CallScreen } from './screens/CallScreen';
import { ChatScreen } from './screens/ChatScreen';
import { ChatsScreen } from './screens/ChatsScreen';
import { JoinCodeScreen } from './screens/JoinCodeScreen';
import { OnboardingScreen } from './screens/OnboardingScreen';
import { HomeScreen } from './screens/HomeScreen';
import { ServersScreen } from './screens/ServersScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { TabBar, type Tab } from './screens/TabBar';
import { IncomingCall } from './components/IncomingCall';
import { DmProvider, useDm } from './state/dm';
import { StoreProvider, useStore } from './state/store';
import { colors } from './theme';
import { Backdrop } from './ui';

// Keep the native splash up until the store and the icon font are ready.
void SplashScreen.preventAutoHideAsync();

type Page = 'main' | 'servers' | 'joincode';

/** Signed-in app: tabs, or one open chat. */
function Main({
  onJoin,
  onServers,
  tab,
  setTab,
  chat,
  setChat,
}: {
  onJoin: (join: JoinRequest) => void;
  onServers: () => void;
  tab: Tab;
  setTab: (tab: Tab) => void;
  chat: AnyConversation | null;
  setChat: (c: AnyConversation | null) => void;
}) {
  const dm = useDm();
  // A room chat disappears from the list when its room closes: leave it.
  const gone =
    chat?.kind === 'room' && dm.loaded && !dm.conversations.some((c) => c.id === chat.id);
  useEffect(() => {
    if (gone) setChat(null);
  }, [gone, setChat]);
  if (chat && !gone)
    return (
      <ChatScreen
        conversation={chat}
        onBack={() => setChat(null)}
        onJoin={onJoin}
        onManageRooms={() => {
          setChat(null);
          setTab('home');
        }}
      />
    );
  return (
    <Backdrop>
      <View style={{ flex: 1 }}>
        {tab === 'home' ? (
          <HomeScreen onJoin={onJoin} />
        ) : tab === 'chats' ? (
          <ChatsScreen onOpen={setChat} />
        ) : (
          <SettingsScreen onServers={onServers} />
        )}
      </View>
      <TabBar tab={tab} onChange={setTab} unread={totalUnreadAny(dm.conversations)} />
    </Backdrop>
  );
}

function Screens() {
  const store = useStore();
  const [call, setCall] = useState<JoinRequest | null>(null);
  const [tab, setTab] = useState<Tab>('home');
  const [chat, setChat] = useState<AnyConversation | null>(null);
  return (
    <>
      <ScreensInner
        call={call}
        setCall={setCall}
        tab={tab}
        setTab={setTab}
        chat={chat}
        setChat={setChat}
      />
      {store.session ? (
        <IncomingCall
          suppress={call !== null}
          onJoin={setCall}
          onManageRooms={() => {
            setChat(null);
            setTab('home');
          }}
        />
      ) : null}
    </>
  );
}

function ScreensInner({
  call,
  setCall,
  tab,
  setTab,
  chat,
  setChat,
}: {
  call: JoinRequest | null;
  setCall: (join: JoinRequest | null) => void;
  tab: Tab;
  setTab: (tab: Tab) => void;
  chat: AnyConversation | null;
  setChat: (c: AnyConversation | null) => void;
}) {
  const store = useStore();
  const [page, setPage] = useState<Page>('main');

  // A different account or server must not keep an open chat.
  const userId = store.session?.user.id;
  useEffect(() => {
    setChat(null);
  }, [userId, store.selected?.id]);

  // Android back button: leave sub-pages, never close the app mid-call by accident.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (call) return true;
      if (page !== 'main') {
        setPage('main');
        return true;
      }
      if (chat) {
        setChat(null);
        return true;
      }
      if (store.session && tab !== 'home') {
        setTab('home');
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [call, page, chat, tab, store.session]);

  if (call) return <CallScreen join={call} onLeave={() => setCall(null)} />;
  if (!store.onboarded) return <OnboardingScreen onDone={store.finishOnboarding} />;
  if (!store.selected || page === 'servers') {
    return <ServersScreen onDone={store.selected ? () => setPage('main') : undefined} />;
  }
  if (page === 'joincode') {
    return <JoinCodeScreen onJoin={setCall} onBack={() => setPage('main')} />;
  }
  if (!store.session) {
    return (
      <AuthScreen onJoinCode={() => setPage('joincode')} onServers={() => setPage('servers')} />
    );
  }
  return (
    <Main
      onJoin={setCall}
      onServers={() => setPage('servers')}
      tab={tab}
      setTab={setTab}
      chat={chat}
      setChat={setChat}
    />
  );
}

function Root() {
  const store = useStore();
  const [fontsLoaded, fontError] = useFonts(Ionicons.font);
  const ready = store.ready && (fontsLoaded || fontError !== null);

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center' }}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }
  // Messages live as long as the account is signed in, also while a call or a sub-page is open.
  return store.session && store.selected ? (
    <DmProvider key={`${store.selected.id}-${store.session.user.id}`}>
      <Screens />
    </DmProvider>
  ) : (
    <Screens />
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
