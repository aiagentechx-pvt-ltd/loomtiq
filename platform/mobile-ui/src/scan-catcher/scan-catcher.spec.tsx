import { TextInput } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ScanCatcher } from './scan-catcher';

const catcher = () => screen.getByTestId('scan-catcher', { includeHiddenElements: true });
const scan = (text: string) => fireEvent(catcher(), 'submitEditing', { nativeEvent: { text } });

afterEach(() => jest.restoreAllMocks());

it('#646 TC3 a scan ended with Enter gives the trimmed code once and clears the field', async () => {
  const onScan = jest.fn();
  await render(<ScanCatcher onScan={onScan} />);
  await fireEvent.changeText(catcher(), ' lq1.token ');
  await scan(' lq1.token ');
  expect(onScan.mock.calls).toEqual([['lq1.token']]);
  expect(catcher().props.value).toBe('');
});

it('#646 TC3 an Enter with nothing before it gives no code', async () => {
  const onScan = jest.fn();
  await render(<ScanCatcher onScan={onScan} />);
  await scan('  ');
  expect(onScan).not.toHaveBeenCalled();
});

it('#646 TC3 it holds the focus with the keyboard down and takes it back when it is lost', async () => {
  await render(<ScanCatcher onScan={jest.fn()} />);
  expect(catcher().props).toMatchObject({ autoFocus: true, showSoftInputOnFocus: false });
  const focus = jest.spyOn(TextInput.prototype, 'focus').mockClear();
  await fireEvent(catcher(), 'blur');
  expect(focus).toHaveBeenCalledTimes(1);
});

it('#646 TC5 a screen reader does not find the field', async () => {
  await render(<ScanCatcher onScan={jest.fn()} />);
  expect(screen.queryByTestId('scan-catcher')).toBeNull();
  expect(catcher().props['aria-hidden']).toBe(true);
});
