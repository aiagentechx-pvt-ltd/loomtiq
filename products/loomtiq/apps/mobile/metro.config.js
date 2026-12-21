// Metro loads this file as CommonJS, so the Nx and Expo helpers are required.
/* eslint-disable @typescript-eslint/no-require-imports */
const { withNxMetro } = require('@nx/expo');
const { getDefaultConfig } = require('expo/metro-config');

const defaultConfig = getDefaultConfig(__dirname);

module.exports = withNxMetro(defaultConfig, {
  debug: false,
  extensions: [],
  watchFolders: [],
});
