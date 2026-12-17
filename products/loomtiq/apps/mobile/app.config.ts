import type { ConfigContext, ExpoConfig } from 'expo/config';

const redirectScheme = 'com.loomtiq.field';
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
