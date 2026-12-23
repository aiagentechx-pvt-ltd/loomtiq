import { AccessibilityInfo } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { floorDensity } from '@loomtiq/tokens';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { TextField, type TextFieldError, type TextFieldProps } from './text-field';

const label = translate('floor.receive.pauseReason.typed');
const emptyError = translate('floor.receive.pauseReason.empty');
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

it('#902 TC1 the field shows its error as an alert and as its hint, and neither when there is none', async () => {
  await renderField({ error: { messageKey: 'floor.receive.pauseReason.empty' } });
  expect(screen.getByRole('alert')).toHaveTextContent(emptyError);
  expect(screen.getByLabelText(label).props.accessibilityHint).toBe(emptyError);
  await screen.unmount();
  await renderField();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.getByLabelText(label).props.accessibilityHint).toBeUndefined();
});

it('#902 TC1 an error is read out each time it is raised, not each time the field is drawn', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockClear();
  const fieldWith = (text: string, error?: TextFieldError) => (
    <MobileUiProvider>
      <TextField
        labelKey="floor.receive.pauseReason.typed"
        text={text}
        onChangeText={jest.fn()}
        limit={LIMIT}
        error={error}
      />
    </MobileUiProvider>
  );
  const view = await render(fieldWith(''));
  expect(announce).not.toHaveBeenCalled();
  const firstError: TextFieldError = { messageKey: 'floor.receive.pauseReason.empty' };
  await view.rerender(fieldWith('', firstError));
  await view.rerender(fieldWith(' ', firstError));
  expect(announce.mock.calls).toEqual([[emptyError]]);
  await view.rerender(fieldWith(' ', { ...firstError }));
  expect(announce.mock.calls).toEqual([[emptyError], [emptyError]]);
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
