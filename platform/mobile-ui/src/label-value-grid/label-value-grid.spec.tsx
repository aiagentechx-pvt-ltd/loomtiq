import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { LabelValueGrid, type LabelValue } from './label-value-grid';

const fourPairs: LabelValue[] = [
  { labelKey: 'floor.home.receive', text: 'GRN-1' },
  { labelKey: 'floor.home.putaway', text: 'PAL-2' },
  { labelKey: 'floor.frame.back', text: 'L-3' },
  { labelKey: 'floor.language.label', text: 'Roll 4' },
];

it('MUI-FA02 TC2 four pairs draw as two columns in two rows', async () => {
  await render(
    <MobileUiProvider>
      <LabelValueGrid items={fourPairs} />
    </MobileUiProvider>,
  );
  const rows = screen.getAllByTestId('label-value-row');
  expect(rows).toHaveLength(2);
  expect(screen.getAllByTestId('label-value-cell')).toHaveLength(4);
  expect(screen.getByText('Receive')).toBeTruthy();
  expect(screen.getByText('PAL-2')).toBeTruthy();
});

it('MUI-FA02 TC3 a long value wraps inside its cell', async () => {
  const longValue = 'A very long supplier lot reference that must not push the next column away';
  await render(
    <MobileUiProvider>
      <LabelValueGrid items={[{ labelKey: 'floor.home.receive', text: longValue }]} />
    </MobileUiProvider>,
  );
  const value = screen.getByText(longValue);
  expect(value.props.numberOfLines).toBeUndefined();
  const cell = screen.getByTestId('label-value-cell');
  expect(StyleSheet.flatten(cell.props.style)).toMatchObject({ flex: 1, minWidth: 0 });
});
