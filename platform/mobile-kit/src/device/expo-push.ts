import * as Notifications from 'expo-notifications';
import type { PushPlatform } from '../push/ports';

/** The one Android channel for floor alerts. Its settings apply from the first time the channel is made. */
const FLOOR_ALERTS_CHANNEL = 'floor-alerts';
const FLOOR_ALERTS_NAME = 'Floor alerts';
const VIBRATION_PATTERN_MS = [0, 250, 250, 250];

export function createExpoPushPlatform(): PushPlatform {
  // Without a handler a notification that arrives while the app is open is not shown.
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
  return {
    prepare,
    permissionGranted: async () => (await Notifications.getPermissionsAsync()).granted,
    requestPermission: async () => (await Notifications.requestPermissionsAsync()).granted,
    deviceToken,
    onTokenChange: (listener) => {
      const subscription = Notifications.addPushTokenListener((token) => {
        if (typeof token.data === 'string') {
          listener(token.data);
        }
      });
      return () => subscription.remove();
    },
    onNotificationTap: (listener) => {
      const subscription = Notifications.addNotificationResponseReceivedListener((response) =>
        listener(response.notification.request.content.data),
      );
      return () => subscription.remove();
    },
    launchTapData: async () =>
      (await Notifications.getLastNotificationResponseAsync())?.notification.request.content.data ??
      null,
  };
}

/**
 * Android 13 asks for the permission only once a channel exists, so the channel comes first. The
 * channel names no sound: the device default plays, and a named sound is looked up as a file the
 * build does not ship, which logs an error at every start.
 */
async function prepare(): Promise<void> {
  await Notifications.setNotificationChannelAsync(FLOOR_ALERTS_CHANNEL, {
    name: FLOOR_ALERTS_NAME,
    importance: Notifications.AndroidImportance.HIGH,
    enableVibrate: true,
    vibrationPattern: VIBRATION_PATTERN_MS,
  });
}

async function deviceToken(): Promise<string> {
  const token = await Notifications.getDevicePushTokenAsync();
  if (typeof token.data !== 'string') {
    throw new Error('The device push token is not a native FCM token.');
  }
  return token.data;
}
