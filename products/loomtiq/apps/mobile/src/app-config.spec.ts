import type { ConfigContext } from 'expo/config';
import appConfig from '../app.config';

const context: ConfigContext = {
  projectRoot: '.',
  staticConfigPath: null,
  packageJsonPath: null,
  config: {},
};

/** The options the app gives the `expo-camera` config plugin, which writes the permissions of the build. */
function cameraOptions(): unknown {
  const entry = appConfig(context).plugins?.find(
    (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-camera',
  );
  return entry?.[1];
}

it('#1780 TC1 asks for the camera for photos', () => {
  expect(cameraOptions()).toMatchObject({
    cameraPermission:
      'Allow the camera to scan ID badges and labels, and to take photos of packages.',
  });
});

it('#1780 TC2 sets no camera option but the camera text and the refusal of the microphone', () => {
  expect(Object.keys(cameraOptions() ?? {})).toEqual(['cameraPermission', 'recordAudioAndroid']);
  expect(appConfig(context).android?.permissions).toBeUndefined();
});

it('#1894 TC1 does not ask for the microphone', () => {
  expect(cameraOptions()).toMatchObject({ recordAudioAndroid: false });
});
