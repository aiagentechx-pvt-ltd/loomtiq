import { fireEvent, render, screen } from '@testing-library/react-native';
import { translate, type MessageKey } from '@loomtiq/i18n';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { PinPad } from './pin-pad';

interface PadOptions {
  onComplete?: (pin: string) => void;
  disabled?: boolean;
  errorKey?: MessageKey;
}

function pad({ onComplete = jest.fn(), disabled, errorKey }: PadOptions) {
  return (
    <MobileUiProvider>
      <PinPad length={4} onComplete={onComplete} disabled={disabled} errorKey={errorKey} />
    </MobileUiProvider>
  );
}

async function press(digits: string) {
  for (const digit of digits) {
    await fireEvent.press(screen.getByLabelText(digit));
  }
}

it('MUI-01 TC1 four digits give the PIN to onComplete once', async () => {
  const onComplete = jest.fn();
  await render(pad({ onComplete }));

  await press('123');
  expect(onComplete).not.toHaveBeenCalled();
  await press('4');

  expect(onComplete).toHaveBeenCalledTimes(1);
  expect(onComplete).toHaveBeenCalledWith('1234');
});

it('MUI-01 TC2 entered digits show as dots and never as digits', async () => {
  await render(pad({}));

  await press('12');

  expect(screen.getAllByTestId('pin-dot-filled')).toHaveLength(2);
  expect(screen.getAllByTestId('pin-dot-empty')).toHaveLength(2);
  expect(screen.queryByText('12')).toBeNull();
  expect(screen.queryByDisplayValue('12')).toBeNull();
});

it('MUI-01 TC3 delete removes the last digit', async () => {
  const onComplete = jest.fn();
  await render(pad({ onComplete }));

  await press('12');
  await fireEvent.press(screen.getByLabelText(translate('floor.pin.delete')));
  expect(screen.getAllByTestId('pin-dot-filled')).toHaveLength(1);

  await press('345');
  expect(onComplete).toHaveBeenCalledWith('1345');
});

it('MUI-01 TC4 a disabled pad ignores presses', async () => {
  const onComplete = jest.fn();
  await render(pad({ onComplete, disabled: true }));

  await press('1234');

  expect(onComplete).not.toHaveBeenCalled();
  expect(screen.queryAllByTestId('pin-dot-filled')).toHaveLength(0);
});

it('MUI-01 TC5 an error key shows its message and clears the entry', async () => {
  const onComplete = jest.fn();
  const view = await render(pad({ onComplete }));
  await press('123');

  await view.rerender(pad({ onComplete, errorKey: 'floor.pin.wrong' }));

  expect(screen.getByText(translate('floor.pin.wrong'))).toBeTruthy();
  expect(screen.queryAllByTestId('pin-dot-filled')).toHaveLength(0);
});

it('MUI-01 TC5 after a wrong PIN the same pad takes a new PIN', async () => {
  const onComplete = jest.fn();
  await render(pad({ onComplete, errorKey: 'floor.pin.wrong' }));

  await press('1111');
  await press('2222');

  expect(onComplete).toHaveBeenNthCalledWith(1, '1111');
  expect(onComplete).toHaveBeenNthCalledWith(2, '2222');
});

it('MUI-01 every key is at least 56px high and has an accessibility label', async () => {
  await render(pad({}));

  const keys = screen.getAllByRole('button');

  expect(keys).toHaveLength(11);
  for (const key of keys) {
    expect(key.props.accessibilityLabel).toBeTruthy();
    expect(
      key.props.style.flat().find((s: { minHeight?: number }) => s?.minHeight)?.minHeight,
    ).toBeGreaterThanOrEqual(56);
  }
});
