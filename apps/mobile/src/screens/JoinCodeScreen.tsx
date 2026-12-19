import { useState } from 'react';
import { ScrollView } from 'react-native';
import { JoinRoomCard } from '../components/JoinRoomCard';
import type { JoinRequest } from '../lib/join';
import { Header, Keyboard, Page } from '../ui';

/** Join with a code before signing in (guests). Signed-in people use the Home tab. */
export function JoinCodeScreen({
  onJoin,
  onBack,
}: {
  onJoin: (join: JoinRequest) => void;
  onBack: () => void;
}) {
  const [code, setCode] = useState('');
  return (
    <Page>
      <Keyboard>
        <Header title="Join with a code" onBack={onBack} />
        <ScrollView contentContainerStyle={{ padding: 12 }} keyboardShouldPersistTaps="handled">
          <JoinRoomCard code={code} onCode={setCode} onJoin={onJoin} />
        </ScrollView>
      </Keyboard>
    </Page>
  );
}
