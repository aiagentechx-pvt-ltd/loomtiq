import { render, renderHook, screen, waitFor } from '@testing-library/react-native';
import * as SecureStore from 'expo-secure-store';
import { availableLocales, translate } from '@loomtiq/i18n';
import { fontFamilyFor } from '@loomtiq/mobile-ui';
import { App } from '../app';
import { fieldFonts } from './field-fonts';
import { useFieldLanguage } from './use-field-language';

const FACE_WEIGHTS = ['400', '600', '700', '800', '900'] as const;

afterEach(() => {
  jest.restoreAllMocks();
});

it('I18N-floor TC5 every face the kit asks for in every offered language is loaded at start', () => {
  const loadedNames = Object.keys(fieldFonts);
  for (const { code } of availableLocales) {
    for (const weight of FACE_WEIGHTS) {
      expect(loadedNames).toContain(fontFamilyFor(code, weight));
    }
  }
});

it('I18N-floor TC4 the app opens in the language the device kept', async () => {
  jest.spyOn(SecureStore, 'getItemAsync').mockResolvedValue('hi');
  await render(<App />);
  expect(await screen.findByText(translate('floor.startup.title', undefined, 'hi'))).toBeTruthy();
});

it('I18N-floor TC4 a kept language the app no longer offers opens in English', async () => {
  jest.spyOn(SecureStore, 'getItemAsync').mockResolvedValue('fr');
  await render(<App />);
  expect(await screen.findByText(translate('floor.startup.title'))).toBeTruthy();
});

it('I18N-floor TC4 a language store that cannot be read opens in English', async () => {
  jest.spyOn(SecureStore, 'getItemAsync').mockRejectedValue(new Error('store locked'));
  await render(<App />);
  expect(await screen.findByText(translate('floor.startup.title'))).toBeTruthy();
});

it('I18N-floor TC4 a language a person picks is kept on the device', async () => {
  jest.spyOn(SecureStore, 'getItemAsync').mockResolvedValue(null);
  const keep = jest.spyOn(SecureStore, 'setItemAsync').mockResolvedValue(undefined);
  const { result } = await renderHook(() => useFieldLanguage());
  await waitFor(() => expect(result.current.ready).toBe(true));
  if (!result.current.ready) {
    throw new Error('the language did not load');
  }
  result.current.keepLocale('ta');
  expect(keep).toHaveBeenCalledWith('language.locale', 'ta');
});
