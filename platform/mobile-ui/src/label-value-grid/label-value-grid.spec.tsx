import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { loomtiqTheme } from '@loomtiq/tokens';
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

it('APP-FA05 a label given as text, such as an attribute code, is drawn as written', async () => {
  await render(
    <MobileUiProvider>
      <LabelValueGrid
        items={[
          { labelText: 'length', text: '90.8 m' },
          { labelKey: 'floor.lookup.lot', text: 'L-2291' },
        ]}
      />
    </MobileUiProvider>,
  );
  expect(screen.getByText('length')).toBeTruthy();
  expect(screen.getByText('90.8 m')).toBeTruthy();
  expect(screen.getByText('Lot')).toBeTruthy();
});

it('MUI-F1 TC1 the labels of a grid are not announced as headers', async () => {
  await render(
    <MobileUiProvider>
      <LabelValueGrid items={fourPairs} />
    </MobileUiProvider>,
  );
  expect(screen.queryAllByRole('header')).toHaveLength(0);
});

it('MUI-F1 TC2 a grid label keeps its own eyebrow style of weight 800', async () => {
  await render(
    <MobileUiProvider>
      <LabelValueGrid items={[{ labelKey: 'floor.lookup.lot', text: 'L-2291' }]} />
    </MobileUiProvider>,
  );
  const style = StyleSheet.flatten(screen.getByText('Lot').props.style);
  expect(style).toMatchObject({
    fontSize: 11,
    fontFamily: 'Nunito_800ExtraBold',
    letterSpacing: 0.55,
    textTransform: 'uppercase',
    color: loomtiqTheme.light.secondary,
  });
});
