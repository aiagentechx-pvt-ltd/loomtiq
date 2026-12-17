import { render, screen } from '@testing-library/react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { LanguageRow } from './language-row';

const english = { code: 'en', nativeName: 'English' };
const bengali = { code: 'bn', nativeName: 'বাংলা' };

it('F05b-2 TC2 with only English the row shows one chip, selected', async () => {
  await render(
    <MobileUiProvider>
      <LanguageRow locales={[english]} selectedCode="en" />
    </MobileUiProvider>,
  );
  expect(screen.getAllByRole('radio')).toHaveLength(1);
  expect(screen.getByRole('radio', { name: 'English', selected: true })).toBeTruthy();
});

it('F05b-2 TC2 each available catalogue gets a chip and only the chosen one is selected', async () => {
  await render(
    <MobileUiProvider>
      <LanguageRow locales={[english, bengali]} selectedCode="en" />
    </MobileUiProvider>,
  );
  expect(screen.getAllByRole('radio')).toHaveLength(2);
  expect(screen.getByRole('radio', { name: 'বাংলা', selected: false })).toBeTruthy();
});
