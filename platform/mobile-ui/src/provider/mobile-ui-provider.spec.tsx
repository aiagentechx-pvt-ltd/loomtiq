import { fireEvent, render, renderHook, screen } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { availableLocales, translate } from '@loomtiq/i18n';
import { floorDensity, loomtiqTheme } from '@loomtiq/tokens';
import { LanguageRow } from '../language-row/language-row';
import { LauncherCard } from '../launcher-card/launcher-card';
import { MobileUiProvider, useMobileUi, type MobileUiProviderProps } from './mobile-ui-provider';

function Wrapper({ children }: { children: ReactNode }) {
  return <MobileUiProvider>{children}</MobileUiProvider>;
}

it('F03b-1 TC4 the provider colours equal the tokens light scheme', async () => {
  const { result } = await renderHook(() => useMobileUi(), { wrapper: Wrapper });
  expect(result.current.colours).toEqual(loomtiqTheme.light);
  expect(result.current.density).toEqual(floorDensity);
});

it('F03b-1 the hook names the missing provider', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  await expect(renderHook(() => useMobileUi())).rejects.toThrow('outside MobileUiProvider');
});

function LanguageChoice() {
  const { locale, setLocale } = useMobileUi();
  return <LanguageRow locales={availableLocales} selectedCode={locale} onSelect={setLocale} />;
}

function renderLauncherCard(provider: Omit<MobileUiProviderProps, 'children'> = {}) {
  return render(
    <MobileUiProvider {...provider}>
      <LanguageChoice />
      <LauncherCard>{null}</LauncherCard>
    </MobileUiProvider>,
  );
}

it('I18N-floor TC4 the launcher speaks English until a language is picked', async () => {
  await renderLauncherCard();
  expect(screen.getByText(translate('floor.signIn.eyebrow'))).toBeTruthy();
  expect(screen.getByRole('radio', { name: 'English', selected: true })).toBeTruthy();
});

it('I18N-floor TC4 pressing a language chip changes the launcher text and selects the chip', async () => {
  await renderLauncherCard();
  await fireEvent.press(screen.getByRole('radio', { name: 'हिन्दी' }));
  expect(screen.getByText(translate('floor.signIn.eyebrow', undefined, 'hi'))).toBeTruthy();
  expect(screen.queryByText(translate('floor.signIn.eyebrow'))).toBeNull();
  expect(screen.getByRole('radio', { name: 'हिन्दी', selected: true })).toBeTruthy();
});

it('I18N-floor TC4 the provider starts in the language the device kept', async () => {
  await renderLauncherCard({ initialLocale: 'ta' });
  expect(screen.getByText(translate('floor.signIn.eyebrow', undefined, 'ta'))).toBeTruthy();
});

it('I18N-floor TC4 the provider reports the language a person picks, so the app can keep it', async () => {
  const onLocaleChange = jest.fn();
  await renderLauncherCard({ onLocaleChange });
  await fireEvent.press(screen.getByRole('radio', { name: 'සිංහල' }));
  expect(onLocaleChange).toHaveBeenCalledWith('si');
});

it('I18N-floor TC5 the hook draws in the font of the chosen language', async () => {
  const { result } = await renderHook(() => useMobileUi(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <MobileUiProvider initialLocale="bn">{children}</MobileUiProvider>
    ),
  });
  expect(result.current.fontFamily('700')).toBe('NotoSansBengali_700Bold');
});
