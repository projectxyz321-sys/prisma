import { PermissionsAndroid, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import type { RemoteMessage } from '@react-native-firebase/messaging';
import { api } from './api';

// Phase 5A: direct FCM integration via React Native Firebase.
// - Tokens here are classic FCM registration tokens (getToken/onTokenRefresh).
//   React Native Firebase v26+ deprecates these in favor of Installation ID
//   registration; the token APIs keep working while Installation ID messaging
//   is off, and the backend sends with firebase-admin multicast. Migrating
//   to Installation IDs is a follow-up once live Firebase config exists.
// - The native Firebase module is loaded lazily via require() at call time
//   inside try/catch: a static import evaluates the native bridge at module
//   load and crashes Expo Go (no native RNFB module there), while Metro
//   async chunks for dynamic import() fail to resolve in some dev setups.
//   Dev builds evaluate it normally; Expo Go's failure is caught by the
//   init/unregister guards and push stays disabled there.
export const PUSH_CHANNEL_ID = 'messages';

type FirebaseMessagingModule = typeof import('@react-native-firebase/messaging');

declare const require: (id: string) => unknown;

async function loadFirebaseMessaging(): Promise<FirebaseMessagingModule> {
  return require('@react-native-firebase/messaging') as FirebaseMessagingModule;
}

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

type PushTapHandler = (chatId: string) => boolean;

let tapHandler: PushTapHandler | null = null;
let pendingChatId: string | null = null;
let activeChatId: string | null = null;
let initialized = false;
let listenersAttached = false;
let initInFlight: Promise<void> | null = null;

/**
 * Registers the navigation handler for notification taps. Returns true when
 * the tap was navigated immediately; return false to stash the chatId until
 * navigation/session are ready (see flushPendingPushChatTap).
 */
export function registerPushTapHandler(handler: PushTapHandler): () => void {
  tapHandler = handler;
  return () => {
    if (tapHandler === handler) {
      tapHandler = null;
    }
  };
}

/** ChatScreen reports the conversation currently on screen so foreground
 * pushes for it are not presented again (the socket already delivered it). */
export function setActivePushChatId(chatId: string | null): void {
  activeChatId = chatId;
}

export function flushPendingPushChatTap(): void {
  if (!pendingChatId) {
    return;
  }
  const chatId = pendingChatId;
  if (tapHandler && tapHandler(chatId)) {
    pendingChatId = null;
  }
}

// Phase 7: friend-request taps open Find People (incoming requests live
// there), following the same stash/flush pattern as chat taps.
type FriendRequestTapHandler = () => boolean;

let friendRequestTapHandler: FriendRequestTapHandler | null = null;
let pendingFriendRequestTap = false;

export function registerFriendRequestTapHandler(handler: FriendRequestTapHandler): () => void {
  friendRequestTapHandler = handler;
  return () => {
    if (friendRequestTapHandler === handler) {
      friendRequestTapHandler = null;
    }
  };
}

export function flushPendingFriendRequestTap(): void {
  if (!pendingFriendRequestTap) {
    return;
  }
  if (friendRequestTapHandler && friendRequestTapHandler()) {
    pendingFriendRequestTap = false;
  }
}

function handleNotificationTap(remote: RemoteMessage | null | undefined): void {
  if (remote?.data?.type === 'friend-request') {
    if (friendRequestTapHandler && friendRequestTapHandler()) {
      return;
    }
    pendingFriendRequestTap = true;
    return;
  }
  const chatId = remote?.data?.chatId;
  if (typeof chatId !== 'string' || !chatId) {
    return;
  }
  if (tapHandler && tapHandler(chatId)) {
    return;
  }
  pendingChatId = chatId;
}

async function registerTokenWithBackend(token: string): Promise<void> {
  try {
    const platform = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'web' ? 'web' : 'android';
    await api.registerDevice(token, platform);
  } catch {
    // Best-effort: the next token refresh or app launch retries.
  }
}

async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }
  await Notifications.setNotificationChannelAsync(PUSH_CHANNEL_ID, {
    name: 'Messages',
    importance: Notifications.AndroidImportance.HIGH,
    lightColor: '#007AFF',
  });
}

async function ensureNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') {
    return true;
  }
  if (typeof Platform.Version === 'number' && Platform.Version < 33) {
    return true;
  }
  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

export function initPushNotifications(): Promise<void> {
  if (initialized) {
    return Promise.resolve();
  }
  if (initInFlight) {
    return initInFlight;
  }
  initInFlight = (async () => {
    try {
      if (Platform.OS === 'web') {
        return;
      }
      const fm = await loadFirebaseMessaging();
      const messaging = fm.getMessaging();
      if (!(await fm.isSupported(messaging))) {
        return;
      }

      await ensureAndroidChannel();
      if (!(await ensureNotificationPermission())) {
        return;
      }

      const token = await fm.getToken(messaging);
      if (token) {
        await registerTokenWithBackend(token);
      }

      if (listenersAttached) {
        initialized = true;
        return;
      }

      fm.onTokenRefresh(messaging, (newToken) => {
        void registerTokenWithBackend(newToken);
      });

      // Foreground: FCM never displays notifications itself, so present a
      // local banner (unless this chat is already on screen).
      fm.onMessage(messaging, async (remoteMessage) => {
        const chatId = remoteMessage.data?.chatId;
        if (typeof chatId === 'string' && chatId && chatId === activeChatId) {
          return;
        }
        await Notifications.scheduleNotificationAsync({
          content: {
            title: remoteMessage.notification?.title ?? 'New message',
            body: remoteMessage.notification?.body ?? 'You have a new message.',
            data: remoteMessage.data ?? {},
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
            seconds: 1,
            channelId: PUSH_CHANNEL_ID,
          },
        }).catch(() => undefined);
      });

      // Background tap and cold-start (quit-state) tap.
      fm.onNotificationOpenedApp(messaging, (remoteMessage) => {
        handleNotificationTap(remoteMessage);
      });
      handleNotificationTap(await fm.getInitialNotification(messaging));

      // Taps on foreground-presented local notifications.
      Notifications.addNotificationResponseReceivedListener((response) => {
        const data = response.notification.request.content.data as
          | { chatId?: unknown; type?: unknown }
          | undefined;
        if (data?.type === 'friend-request') {
          handleNotificationTap({ data: { type: 'friend-request' } } as RemoteMessage);
        } else if (typeof data?.chatId === 'string') {
          handleNotificationTap({ data: { chatId: data.chatId } } as RemoteMessage);
        }
      });

      listenersAttached = true;
      initialized = true;
    } catch (error) {
      // Native Firebase is unavailable in Expo Go; push stays disabled there.
      if (__DEV__) {
        console.warn('Push notifications unavailable:', error);
      }
    } finally {
      initInFlight = null;
    }
  })();
  return initInFlight;
}

/** Unregisters the current device token server-side and invalidates it in
 * FCM. Called on sign-out while the session token is still valid. */
export async function unregisterPushToken(): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      return;
    }
    const fm = await loadFirebaseMessaging();
    const messaging = fm.getMessaging();
    const token = await fm.getToken(messaging).catch(() => null);
    if (token) {
      await api.unregisterDevice(token).catch(() => undefined);
    }
    await fm.deleteToken(messaging).catch(() => undefined);
    // Allow the next sign-in to fetch + register the fresh token; listeners
    // stay attached for the process lifetime.
    initialized = false;
  } catch {
    // Best-effort only; never block sign-out.
  }
}
