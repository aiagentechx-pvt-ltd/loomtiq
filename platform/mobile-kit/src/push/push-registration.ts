import { z } from 'zod';
import { READ_TIMEOUT_MS } from '../api/field-api';
import { withTimeLimit } from '../time-limit';
import type { PushPlatform, PushStore, Unsubscribe } from './ports';

/** The key of the id made once per install. */
export const INSTALL_ID_KEY = 'push.installId';
/** Set once the system prompt has been shown, so a refusal is not asked again on every start. */
export const PERMISSION_ASKED_KEY = 'push.permissionAsked';

// The register and unregister routes of PUSH-T01 (pushDevicePaths in @loomtiq/contracts).
const REGISTER_PATH = '/v1/access/push-devices';
const UNREGISTER_PATH = '/v1/access/push-devices/unregister';
const ANDROID = 'android';

const tapPayloadSchema = z.object({ screen: z.string().min(1) });

export interface PushRegistrationInput {
  platform: PushPlatform;
  store: PushStore;
  /** The API origin, such as `https://api.example.com`. */
  apiBaseUrl: string;
  appVersion: string;
  /** The signed-in person's access token for the next request. */
  accessToken: () => Promise<string>;
  /** A fresh UUIDv7: one per request, and the install id once. */
  newId: () => string;
  /** Called with the screen named in a tapped notification, or undefined when it names none. */
  openScreen: (screen: string | undefined) => void;
  /** Where a problem goes. Push never shows the person an error. */
  report: (message: string) => void;
  fetchImpl?: typeof fetch;
}

export interface PushRegistration {
  /** After sign-in: asks permission, registers the token, then follows token changes and taps. */
  start(): Promise<void>;
  /** Before the session is cleared: stops listening and removes this device's token from the server. */
  stop(): Promise<void>;
}

export function createPushRegistration(input: PushRegistrationInput): PushRegistration {
  let listening: Unsubscribe[] = [];
  const stopListening = () => {
    listening.forEach((unsubscribe) => unsubscribe());
    listening = [];
  };
  return {
    async start() {
      try {
        await begin(input, stopListening, (next) => (listening = next));
      } catch (error) {
        // Without google-services.json the device cannot make a token: the app keeps running without push.
        input.report(`Push not started: ${String(error)}`);
      }
    },
    async stop() {
      stopListening();
      try {
        await postCommand(input, UNREGISTER_PATH, {});
      } catch (error) {
        input.report(`Push token not removed: ${String(error)}`);
      }
    },
  };
}

async function begin(
  input: PushRegistrationInput,
  stopListening: () => void,
  keepListening: (unsubscribes: Unsubscribe[]) => void,
): Promise<void> {
  await input.platform.prepare();
  if (!(await permitted(input))) {
    return;
  }
  stopListening();
  keepListening([
    input.platform.onTokenChange((token) => void registerToken(input, token)),
    input.platform.onNotificationTap((payload) => openFrom(input, payload)),
  ]);
  await registerToken(input, await input.platform.deviceToken());
  const launchPayload = await input.platform.launchTapData();
  if (launchPayload !== null) {
    openFrom(input, launchPayload);
  }
}

async function permitted(input: PushRegistrationInput): Promise<boolean> {
  if (await input.platform.permissionGranted()) {
    return true;
  }
  if ((await input.store.read(PERMISSION_ASKED_KEY)) !== null) {
    return false;
  }
  const granted = await input.platform.requestPermission();
  await input.store.write(PERMISSION_ASKED_KEY, 'true');
  return granted;
}

function openFrom(input: PushRegistrationInput, payload: unknown): void {
  const tap = tapPayloadSchema.safeParse(payload);
  input.openScreen(tap.success ? tap.data.screen : undefined);
}

async function registerToken(input: PushRegistrationInput, token: string): Promise<void> {
  try {
    await postCommand(input, REGISTER_PATH, {
      platform: ANDROID,
      token,
      appVersion: input.appVersion,
    });
  } catch (error) {
    input.report(`Push token not registered: ${String(error)}`);
  }
}

async function installId(input: PushRegistrationInput): Promise<string> {
  const saved = await input.store.read(INSTALL_ID_KEY);
  if (saved) {
    return saved;
  }
  const made = input.newId();
  await input.store.write(INSTALL_ID_KEY, made);
  return made;
}

async function postCommand(
  input: PushRegistrationInput,
  path: string,
  fields: Record<string, string>,
): Promise<void> {
  const fetchImpl = input.fetchImpl ?? fetch;
  const authorization = `Bearer ${await input.accessToken()}`;
  const body = JSON.stringify({
    commandId: input.newId(),
    deviceInstallId: await installId(input),
    ...fields,
  });
  const response = await withTimeLimit(
    READ_TIMEOUT_MS,
    (signal) =>
      fetchImpl(`${input.apiBaseUrl}${path}`, {
        method: 'POST',
        signal,
        headers: { authorization, 'content-type': 'application/json' },
        body,
      }),
    () => new Error(`Push request ${path} was not answered within ${READ_TIMEOUT_MS} ms.`),
  );
  if (!response.ok) {
    throw new Error(`Push request ${path} was refused with status ${response.status}.`);
  }
}
