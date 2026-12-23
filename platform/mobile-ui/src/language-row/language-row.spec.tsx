import { fireEvent, render, screen } from '@testing-library/react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { LanguageRow } from './language-row';

const noop = () => undefined;
const english = { code: 'en', nativeName: 'English' };
const bengali = { code: 'bn', nativeName: 'বাংলা' };

it('F05b-2 TC2 with only English the row shows one chip, selected', async () => {
  await render(
    <MobileUiProvider>
      <LanguageRow locales={[english]} selectedCode="en" onSelect={noop} />
    </MobileUiProvider>,
  );
  expect(screen.getAllByRole('radio')).toHaveLength(1);
  expect(screen.getByRole('radio', { name: 'English', selected: true })).toBeTruthy();
});

it('F05b-2 TC2 each available catalogue gets a chip and only the chosen one is selected', async () => {
  await render(
    <MobileUiProvider>
      <LanguageRow locales={[english, bengali]} selectedCode="en" onSelect={noop} />
    </MobileUiProvider>,
  );
  expect(screen.getAllByRole('radio')).toHaveLength(2);
  expect(screen.getByRole('radio', { name: 'বাংলা', selected: false })).toBeTruthy();
});

it('I18N-floor TC4 pressing a chip gives its language code', async () => {
  const onSelect = jest.fn();
  await render(
    <MobileUiProvider>
      <LanguageRow locales={[english, bengali]} selectedCode="en" onSelect={onSelect} />
    </MobileUiProvider>,
  );
  await fireEvent.press(screen.getByRole('radio', { name: 'বাংলা' }));
  expect(onSelect).toHaveBeenCalledWith('bn');
});

it('I18N-floor TC5 each chip name is drawn in the font of its own script', async () => {
  await render(
    <MobileUiProvider>
      <LanguageRow locales={[english, bengali]} selectedCode="en" onSelect={noop} />
    </MobileUiProvider>,
  );
  expect(screen.getByText('বাংলা')).toHaveStyle({ fontFamily: 'NotoSansBengali_800ExtraBold' });
  expect(screen.getByText('English')).toHaveStyle({ fontFamily: 'Nunito_800ExtraBold' });
});

it('#988 TC6 the chips share the width of the row equally and keep each name on one line', async () => {
  await render(
    <MobileUiProvider>
      <LanguageRow locales={[english, bengali]} selectedCode="en" onSelect={noop} />
    </MobileUiProvider>,
  );
  for (const chip of screen.getAllByRole('radio')) {
    expect(chip).toHaveStyle({ flex: 1 });
  }
  expect(screen.getByText('English').props).toMatchObject({
    numberOfLines: 1,
    adjustsFontSizeToFit: true,
  });
});
