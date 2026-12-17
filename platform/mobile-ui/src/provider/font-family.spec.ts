import { fontFamilyFor } from './font-family';

const packageOf: Record<string, string> = {
  Nunito: '@expo-google-fonts/nunito',
  NotoSansBengali: '@expo-google-fonts/noto-sans-bengali',
  NotoSansDevanagari: '@expo-google-fonts/noto-sans-devanagari',
  NotoSansTamil: '@expo-google-fonts/noto-sans-tamil',
  NotoSansSinhala: '@expo-google-fonts/noto-sans-sinhala',
};

it('I18N-floor TC5 Latin text uses Nunito and each script uses its own Noto Sans family', () => {
  expect(fontFamilyFor('en', '400')).toBe('Nunito_400Regular');
  expect(fontFamilyFor('bn', '400')).toBe('NotoSansBengali_400Regular');
  expect(fontFamilyFor('hi', '400')).toBe('NotoSansDevanagari_400Regular');
  expect(fontFamilyFor('ta', '400')).toBe('NotoSansTamil_400Regular');
  expect(fontFamilyFor('si', '400')).toBe('NotoSansSinhala_400Regular');
});

it('I18N-floor TC5 a language with no script family of its own uses Nunito', () => {
  expect(fontFamilyFor('xx', '900')).toBe('Nunito_900Black');
});

it('I18N-floor TC5 the weights map to the five loaded faces', () => {
  expect(fontFamilyFor('en', undefined)).toBe('Nunito_400Regular');
  expect(fontFamilyFor('en', 'normal')).toBe('Nunito_400Regular');
  expect(fontFamilyFor('en', '600')).toBe('Nunito_600SemiBold');
  expect(fontFamilyFor('en', 'bold')).toBe('Nunito_700Bold');
  expect(fontFamilyFor('en', '800')).toBe('Nunito_800ExtraBold');
  expect(fontFamilyFor('en', 800)).toBe('Nunito_800ExtraBold');
  expect(fontFamilyFor('en', '900')).toBe('Nunito_900Black');
});

it('I18N-floor TC5 a weight between two faces takes the lighter one', () => {
  expect(fontFamilyFor('en', '500')).toBe('Nunito_400Regular');
  expect(fontFamilyFor('en', '300')).toBe('Nunito_400Regular');
});

it('I18N-floor TC5 every face name is a font its package registers', () => {
  for (const code of ['en', 'bn', 'hi', 'ta', 'si']) {
    for (const weight of ['400', '600', '700', '800', '900'] as const) {
      const name = fontFamilyFor(code, weight);
      const family = name.split('_')[0] ?? '';
      const registered: Record<string, unknown> = jest.requireActual(packageOf[family] ?? '');
      expect(Object.keys(registered)).toContain(name);
    }
  }
});
