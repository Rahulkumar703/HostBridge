import { registerGlobals } from '@livekit/react-native';
import { registerRootComponent } from 'expo';
import { installPolyfills } from './src/polyfills';
import { App } from './src/App';

installPolyfills();
// LiveKit needs the WebRTC globals before any room is created.
registerGlobals();
registerRootComponent(App);
