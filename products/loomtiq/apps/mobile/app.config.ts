import type { ConfigContext, ExpoConfig } from 'expo/config';

const redirectScheme = 'com.loomtiq.field';
// One of the URIs in the IAM setting IAM_NATIVE_REDIRECT_URIS.
const redirectUri = `${redirectScheme}:/oauth/callback`;
const androidCompileSdkVersion = 37;
const androidTargetSdkVersion = 37;
const androidBuildToolsVersion = '37.0.0';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'loomtiq',
  slug: 'loomtiq',
  scheme: redirectScheme,
  platforms: ['android'],
  icon: './assets/images/icon.png',
  updates: { enabled: false },
  extra: {
    iamIssuer: process.env.EXPO_PUBLIC_IAM_ISSUER,
    iamNativeClientId: process.env.EXPO_PUBLIC_IAM_NATIVE_CLIENT_ID,
    iamRedirectUri: redirectUri,
    iamApiAudience: process.env.EXPO_PUBLIC_IAM_API_AUDIENCE,
    deviceUnitCode: process.env.EXPO_PUBLIC_UNIT_CODE,
    deviceGateName: process.env.EXPO_PUBLIC_GATE_NAME,
    deviceIdleMinutes: process.env.EXPO_PUBLIC_IDLE_MINUTES,
  },
  android: {
    package: redirectScheme,
    adaptiveIcon: {
      foregroundImage: './assets/images/adaptive-icon.png',
      backgroundColor: '#ffffff',
    },
  },
  plugins: [
    'expo-dev-client',
    './plugins/with-short-cmake-path',
    [
      'expo-build-properties',
      {
        android: {
          compileSdkVersion: androidCompileSdkVersion,
          targetSdkVersion: androidTargetSdkVersion,
          buildToolsVersion: androidBuildToolsVersion,
        },
      },
    ],
  ],
});
