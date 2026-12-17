import { permissionKey } from '@loomtiq/auth';
import { pushDeviceEdit, removeDeadPushTokens } from '@loomtiq/access';
import { FakeProvider, FcmProvider, type ChannelProvider } from '@loomtiq/notify';
import { systemPurpose, systemWriteCaller, type SystemEnv } from '../system/system-caller';
import type { FcmSettings } from './fcm-settings';

/** The audit actor id of the dead push token removal. Never change it: audit rows name it. */
const PUSH_TOKEN_REMOVAL_ACTOR_ID = '019e0000-0000-7000-8000-0000000e2201';

/** Removes the device that held a token FCM refused, as a system caller for the message's tenant. */
export function deadPushTokenRemover(
  env: SystemEnv,
): (tenantId: string, token: string) => Promise<void> {
  const purpose = systemPurpose(env.catalogue, {
    id: PUSH_TOKEN_REMOVAL_ACTOR_ID,
    name: 'push token removal',
    keys: [permissionKey(pushDeviceEdit)],
  });
  return async (tenantId, token) => {
    const caller = await systemWriteCaller(env, purpose, tenantId);
    await removeDeadPushTokens(caller, [token]);
  };
}

/** FCM when a service account is set, the fake sender otherwise, so local runs and CI need nothing. */
export function createPushProvider(
  settings: FcmSettings | undefined,
  removeDeadToken: (tenantId: string, token: string) => Promise<void>,
): ChannelProvider {
  if (!settings) return new FakeProvider();
  return new FcmProvider({ ...settings, onDeadToken: removeDeadToken });
}
