/** What the app can ask of the operating system about push notifications. The device adapter implements it. */
export interface PushPlatform {
  /** Creates what the system needs before it can show a notification (the Android channel). */
  prepare(): Promise<void>;
  permissionGranted(): Promise<boolean>;
  /** Shows the system prompt. It does not prompt again once the person refused twice. */
  requestPermission(): Promise<boolean>;
  /** The native FCM token. Rejects when the device cannot make one. */
  deviceToken(): Promise<string>;
  onTokenChange(listener: (token: string) => void): Unsubscribe;
  /** Called with the payload of each notification the person taps. */
  onNotificationTap(listener: (payload: unknown) => void): Unsubscribe;
  /** The payload of the notification whose tap started the app, or null. */
  launchTapData(): Promise<unknown>;
}

export type Unsubscribe = () => void;

/** Small values kept on the device across starts. */
export interface PushStore {
  read(key: string): Promise<string | null>;
  write(key: string, value: string): Promise<void>;
}
