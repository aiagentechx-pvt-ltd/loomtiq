import { readSettings } from './settings';

const complete = {
  iamIssuer: 'http://localhost:4000',
  iamNativeClientId: 'loomtiq-field',
  iamRedirectUri: 'com.loomtiq.field:/oauth/callback',
  iamApiAudience: 'loomtiq-api',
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
