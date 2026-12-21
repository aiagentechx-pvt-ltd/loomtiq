import { fireEvent, render, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { ScanDock } from './scan-dock';

async function renderDock(onScan: (code: string) => void) {
  await render(
    <MobileUiProvider>
      <ScanDock onScan={onScan} />
    </MobileUiProvider>,
  );
  return screen.getByLabelText(translate('scan.label'));
}

it('F03b-1 TC1 a typed code and Enter give the trimmed code once and clear the field', async () => {
  const onScan = jest.fn();
  const field = await renderDock(onScan);

  await fireEvent.changeText(field, '  PKG-0042 ');
  await fireEvent(field, 'submitEditing');

  expect(onScan).toHaveBeenCalledTimes(1);
  expect(onScan).toHaveBeenCalledWith('PKG-0042');
  expect(field.props.value).toBe('');
});

it('F03b-1 TC1 the field keeps focus after Enter and holds the soft keyboard down', async () => {
  const field = await renderDock(jest.fn());

  expect(field.props.autoFocus).toBe(true);
  expect(field.props.submitBehavior).toBe('submit');
  expect(field.props.showSoftInputOnFocus).toBe(false);
});

it('F03b-1 TC2 a blank Enter does nothing', async () => {
  const onScan = jest.fn();
  const field = await renderDock(onScan);

  await fireEvent.changeText(field, '   ');
  await fireEvent(field, 'submitEditing');

  expect(onScan).not.toHaveBeenCalled();
});

it('F03b-1 the keyboard button lets the soft keyboard show for typing by hand', async () => {
  const field = await renderDock(jest.fn());

  await fireEvent.press(screen.getByText(translate('scan.keyboard')));

  expect(screen.getByLabelText(translate('scan.label')).props.showSoftInputOnFocus).toBe(true);
  expect(field).toBeTruthy();
});
