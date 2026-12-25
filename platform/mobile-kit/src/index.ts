/** Public API for @loomtiq/mobile-kit. */
export const platformLibraryName = 'mobile-kit' as const;

export { ACCESS_TOKEN_REFRESH_LEAD_MS, SignInError, createSignInSession } from './sign-in/session';
export type {
  CreateSignInSessionInput,
  DeviceSignInInput,
  DeviceSignInResult,
  SetPinInput,
  SignInSession,
  SignInSettings,
  SignOutResult,
} from './sign-in/session';
export type { FloorPerson } from './sign-in/floor-sign-in';
export { SignInErrorCode } from './sign-in/sign-in-error';
export { DEFAULT_WARN_SECONDS, readFloorDevice } from './sign-in/floor-device';
export type { FloorDevice, ReadFloorDeviceInput } from './sign-in/floor-device';
export { startFloorAuthorization } from './sign-in/floor-authorization';
export type {
  FloorAuthorization,
  StartFloorAuthorizationInput,
} from './sign-in/floor-authorization';
export type {
  AuthorizationBrowser,
  AuthorizationRedirect,
  AuthorizationSecrets,
  AuthorizationSecretsSource,
  DeviceCredential,
  DeviceCredentialStore,
  StoredSession,
  TokenVault,
} from './sign-in/ports';
export { createPushRegistration } from './push/push-registration';
export type { PushRegistration, PushRegistrationInput } from './push/push-registration';
export type { PushPlatform, PushStore, Unsubscribe } from './push/ports';
export { REPEAT_WINDOW_MS, createRepeatGuard } from './scan/repeat-guard';
export type { RepeatGuard } from './scan/repeat-guard';
export { decideCameraAccess } from './scan/camera-access';
export type { CameraAccess, CameraPermission } from './scan/camera-access';
export {
  COMMAND_TIMEOUT_MS,
  FieldApiError,
  FieldApiErrorKind,
  READ_TIMEOUT_MS,
  createFieldApi,
} from './api/field-api';
export type { FieldApi, FieldApiInput } from './api/field-api';
export { FILE_TOO_LARGE_CODE, UPLOAD_TIMEOUT_MS } from './api/file-upload';
export type { FieldFile, UploadRules } from './api/file-upload';
export { PROBE_TIMEOUT_MS, probeApi } from './api/reachability';
export type { Reachability } from './api/reachability';

// The device adapters (secure storage, the sign-in browser, push, the barcode camera) are in @loomtiq/mobile-kit/device: they
// import Expo native modules, which the Node unit tests of this entry must not load.
