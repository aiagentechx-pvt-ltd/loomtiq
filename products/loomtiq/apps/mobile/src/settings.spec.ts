import { readSettings } from './settings';

const complete = {
  iamIssuer: 'http://localhost:4000',
  iamNativeClientId: 'loomtiq-field',
  iamRedirectUri: 'com.loomtiq.field:/oauth/callback',
  iamApiAudience: 'loomtiq-api',
  deviceUnitCode: 'P03',
  deviceGateName: 'Main gate',
  deviceIdleMinutes: 10,
  apiBaseUrl: 'http://localhost:3000',
};

it('F05b TC3 complete settings are read as they are', () => {
  expect(readSettings(complete)).toEqual({ ok: true, settings: complete });
});

it('F05b TC3 a missing issuer is named by its environment variable', () => {
  expect(readSettings({ ...complete, iamIssuer: undefined })).toEqual({
    ok: false,
    settingName: 'EXPO_PUBLIC_IAM_ISSUER',
  });
});

it('F05b TC3 an issuer that is not a URL is named too', () => {
  expect(readSettings({ ...complete, iamIssuer: 'not a url' })).toEqual({
    ok: false,
    settingName: 'EXPO_PUBLIC_IAM_ISSUER',
  });
});

it('F05b TC3 a config with no extra at all names the whole block', () => {
  expect(readSettings(undefined)).toEqual({ ok: false, settingName: 'EXPO_PUBLIC_IAM_ISSUER' });
});

it('F05b-2 the idle minutes arrive as text from the environment and are read as a number', () => {
  expect(readSettings({ ...complete, deviceIdleMinutes: '10' })).toEqual({
    ok: true,
    settings: complete,
  });
});

it.each([
  ['deviceUnitCode', 'EXPO_PUBLIC_UNIT_CODE'],
  ['deviceGateName', 'EXPO_PUBLIC_GATE_NAME'],
  ['deviceIdleMinutes', 'EXPO_PUBLIC_IDLE_MINUTES'],
  ['apiBaseUrl', 'EXPO_PUBLIC_API_BASE_URL'],
])('F05b-2 a missing %s is named by %s', (field, settingName) => {
  expect(readSettings({ ...complete, [field]: undefined })).toEqual({ ok: false, settingName });
});

it('F05b-2 idle minutes of zero are refused and named', () => {
  expect(readSettings({ ...complete, deviceIdleMinutes: '0' })).toEqual({
    ok: false,
    settingName: 'EXPO_PUBLIC_IDLE_MINUTES',
  });
});
