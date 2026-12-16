// These native packages are imported so Knip keeps them; Expo autolinks them from package.json.
import 'expo-application';
import 'expo-constants';
import 'expo-dev-client';
import 'expo-linking';
import { registerRootComponent } from 'expo';
import { App } from './app';

registerRootComponent(App);
