import { registerRootComponent } from 'expo';

import App from './App';

// Phase 5A: the FCM background/quit handler must be registered at module
// scope before the root component registers, or headless messages are
// missed. Notification payloads are displayed by Android automatically;
// this handler only acknowledges receipt (no UI work is possible in
// headless JS). The Firebase module is required lazily inside try/catch:
// importing it in Expo Go throws at load time (no native RNFB module),
// and the app must still boot there with push disabled.
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getMessaging, setBackgroundMessageHandler } = require('@react-native-firebase/messaging');
  setBackgroundMessageHandler(getMessaging(), async () => {});
} catch {
  // Native Firebase unavailable (e.g. Expo Go) — push stays disabled.
}

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
