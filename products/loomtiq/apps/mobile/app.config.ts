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
    apiBaseUrl: process.env.EXPO_PUBLIC_API_BASE_URL,
  },
  android: {
    package: redirectScheme,
    // The real file stays out of the repo: see "Push notifications" in README.md.
    googleServicesFile: process.env.EXPO_PUBLIC_GOOGLE_SERVICES_FILE,
    adaptiveIcon: {
      foregroundImage: './assets/images/adaptive-icon.png',
      backgroundColor: '#ffffff',
    },
  },
  plugins: [
    'expo-dev-client',
    'expo-notifications',
    [
      'expo-camera',
      // Android shows its own prompt; the text is for iOS and for the store listing.
      {
        cameraPermission:
          'Allow the camera to scan ID badges and labels, and to take photos of packages.',
        // The plugin asks for the microphone unless told not to. The app records no sound.
        recordAudioAndroid: false,
      },
    ],
    'expo-sqlite',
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
