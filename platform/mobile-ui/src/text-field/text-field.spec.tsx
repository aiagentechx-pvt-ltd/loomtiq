import { fireEvent, render, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { floorDensity } from '@loomtiq/tokens';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { TextField, type TextFieldProps } from './text-field';

const label = translate('floor.receive.pauseReason.typed');
const LIMIT = 200;

async function renderField(props: Partial<TextFieldProps> = {}, locale?: string) {
  const onChangeText = jest.fn();
  await render(
    <MobileUiProvider initialLocale={locale}>
      <TextField
        labelKey="floor.receive.pauseReason.typed"
        text=""
        onChangeText={onChangeText}
        limit={LIMIT}
        {...props}
      />
    </MobileUiProvider>,
  );
  return onChangeText;
}

it('#902 TC1 the field shows its label once and is announced with it', async () => {
  await renderField();
  expect(screen.getByLabelText(label).props.accessibilityLabel).toBe(label);
  const shownLabel = screen.getByText(label, { includeHiddenElements: true });
  expect(shownLabel.props.importantForAccessibility).toBe('no-hide-descendants');
  expect(shownLabel.props.accessibilityElementsHidden).toBe(true);
});

it('#902 TC1 the field shows how much of its limit is used and takes no more than the limit', async () => {
  await renderField({ text: 'Rain' });
  expect(
    screen.getByText(translate('floor.textField.count', { count: 4, limit: LIMIT })),
  ).toBeTruthy();
  expect(screen.getByLabelText(label).props.maxLength).toBe(LIMIT);
});

it('#902 TC1 the field shows its error as an alert, and none when there is none', async () => {
  await renderField({ errorKey: 'floor.receive.pauseReason.empty' });
  const error = screen.getByRole('alert');
  expect(error).toHaveTextContent(translate('floor.receive.pauseReason.empty'));
  expect(error.props.accessibilityLiveRegion).toBe('polite');
  await screen.unmount();
  await renderField();
  expect(screen.queryByRole('alert')).toBeNull();
});

it('#902 TC1 typing gives the whole text as it was typed', async () => {
  const onChangeText = await renderField();
  await fireEvent.changeText(screen.getByLabelText(label), ' Rain at the dock ');
  expect(onChangeText).toHaveBeenCalledWith(' Rain at the dock ');
});

it('#902 TC1 the field is one line, at least 48 high, in the font of the chosen language', async () => {
  await renderField({}, 'ta');
  const field = screen.getByLabelText(
    translate('floor.receive.pauseReason.typed', undefined, 'ta'),
  );
  expect(field.props.multiline).not.toBe(true);
  expect(floorDensity.controlHeight).toBeGreaterThanOrEqual(48);
  expect(field).toHaveStyle({
    minHeight: floorDensity.controlHeight,
    fontFamily: 'NotoSansTamil_700Bold',
  });
});
