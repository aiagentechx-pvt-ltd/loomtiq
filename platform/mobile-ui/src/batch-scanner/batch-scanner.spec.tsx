import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { BatchScanner } from './batch-scanner';
import { useBatchScan, type BatchVerdict } from './use-batch-scan';

/** R-0071 also carries the supplier's label SUP-71; a code that starts with X is refused. */
function judge(code: string): BatchVerdict {
  if (code.startsWith('X')) {
    return { kind: 'refused', reasonKey: 'floor.home.noMatch', reasonValues: { code } };
  }
  return { kind: 'taken', name: code === 'SUP-71' ? 'R-0071' : code };
}

/** A code that the camera of the screen on show reads. */
let readLate: (code: string) => void = () => undefined;

/** A screen whose camera reads a list of codes with each press, all before it is drawn again. */
function Screen({
  codes,
  onDone,
}: {
  codes: string[];
  onDone: (taken: readonly string[]) => void;
}) {
  const batch = useBatchScan(judge);
  readLate = batch.read;
  return (
    <BatchScanner batch={batch} onDone={onDone}>
      <Pressable accessibilityRole="button" onPress={() => codes.forEach(batch.read)}>
        <Text>Camera</Text>
      </Pressable>
    </BatchScanner>
  );
}

async function renderReading(codes: string[]) {
  const onDone = jest.fn();
  await render(
    <MobileUiProvider>
      <Screen codes={codes} onDone={onDone} />
    </MobileUiProvider>,
  );
  await fireEvent.press(screen.getByText('Camera'));
  return { onDone };
}

const doneButton = (count: number) =>
  screen.getByRole('button', { name: `Done · review ${count}` });

it('#1845 TC1 the same code twice counts once and shows "already scanned"', async () => {
  await renderReading(['R-0071', ' R-0071 ', 'R-0072']);
  expect(screen.getByText('! R-0071 · already scanned')).toBeTruthy();
  expect(screen.getByText('3 codes')).toBeTruthy();
  expect(doneButton(2)).toBeTruthy();
});

it('#1845 TC1 two labels of one thing count once', async () => {
  const { onDone } = await renderReading(['R-0071', 'SUP-71']);
  expect(screen.getByText('! R-0071 · already scanned')).toBeTruthy();
  await fireEvent.press(doneButton(1));
  expect(onDone).toHaveBeenCalledWith(['R-0071']);
});

it('#1845 TC1 a code that stays before the camera is one duplicate', async () => {
  await renderReading(['R-0071', 'R-0071', 'R-0071', 'R-0071']);
  expect(screen.getByText('2 codes')).toBeTruthy();
});

it('#1845 TC2 a code that the screen refuses shows with its reason and is not taken', async () => {
  await renderReading(['X-9']);
  expect(screen.getByText('✕ X-9 · Nothing matches X-9')).toBeTruthy();
  expect(doneButton(0).props.accessibilityState).toEqual({ disabled: true });
  expect(doneButton(0).props.accessibilityHint).toBe('No code is taken yet');
});

it('#1845 TC3 Done hands over the taken codes in the order they were read', async () => {
  const { onDone } = await renderReading(['R-0073', 'X-9', 'R-0071', 'R-0073', 'R-0072']);
  await fireEvent.press(doneButton(3));
  expect(onDone).toHaveBeenCalledWith(['R-0073', 'R-0071', 'R-0072']);
});

it('#1845 TC3 Done also hands over a code read just before the press', async () => {
  const { onDone } = await renderReading(['R-0071']);
  const done = doneButton(1);
  await act(async () => {
    readLate('R-0072');
    done.props.onClick();
  });
  expect(onDone).toHaveBeenCalledWith(['R-0071', 'R-0072']);
});

it('#1845 TC4 words say what became of each read, and a screen reader hears them', async () => {
  await renderReading(['R-0071', 'R-0071', 'X-9']);
  const newest = screen.getByTestId('batch-newest-reads');
  expect(newest.props.accessibilityLiveRegion).toBe('polite');
  expect(within(newest).getByText('✓ R-0071 · added')).toBeTruthy();
  expect(within(newest).getByText('! R-0071 · already scanned')).toBeTruthy();
  expect(within(newest).getByText('✕ X-9 · Nothing matches X-9')).toBeTruthy();
});
