import { fireEvent, render, screen, within } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { RecentTiles } from './recent-tiles';

const ravi = { id: 'p-1', displayName: 'Ravi', initials: 'RV' };
const meena = { id: 'p-2', displayName: 'Meena', initials: 'ME' };
const selvi = { id: 'p-3', displayName: 'Selvi', initials: 'SL' };

it('MUI-04 TC1 three people draw three tiles with initials and name', async () => {
  await render(
    <MobileUiProvider>
      <RecentTiles people={[ravi, meena, selvi]} onSelect={jest.fn()} />
    </MobileUiProvider>,
  );
  expect(screen.getAllByRole('button')).toHaveLength(3);
  expect(screen.getByText('RV')).toBeTruthy();
  expect(screen.getByText('Meena')).toBeTruthy();
  expect(screen.getByText('SL')).toBeTruthy();
});

it('MUI-04 TC2 pressing a tile gives onSelect the person id', async () => {
  const onSelect = jest.fn();
  await render(
    <MobileUiProvider>
      <RecentTiles people={[ravi, meena, selvi]} onSelect={onSelect} />
    </MobileUiProvider>,
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Meena' }));
  expect(onSelect).toHaveBeenCalledTimes(1);
  expect(onSelect).toHaveBeenCalledWith('p-2');
});

it('MUI-04 TC3 no people draw nothing', async () => {
  await render(
    <MobileUiProvider>
      <RecentTiles people={[]} onSelect={jest.fn()} />
    </MobileUiProvider>,
  );
  expect(screen.queryAllByRole('button')).toHaveLength(0);
  expect(screen.toJSON()).toBeNull();
});

it('MUI-04 TC4 a long name is cut to one line inside its tile', async () => {
  const longName = 'Venkatachalapathy Subramaniam';
  await render(
    <MobileUiProvider>
      <RecentTiles
        people={[{ id: 'p-4', displayName: longName, initials: 'VS' }]}
        onSelect={jest.fn()}
      />
    </MobileUiProvider>,
  );
  const name = screen.getByText(longName);
  expect(name.props.numberOfLines).toBe(1);
  expect(name.props.ellipsizeMode).toBe('tail');
});

it('MUI-FA07 TC3 a turned-off section shows heading and reason, no tiles, and reads the reason once', async () => {
  await render(
    <MobileUiProvider>
      <RecentTiles
        people={[ravi, meena]}
        onSelect={jest.fn()}
        headingKey="floor.recent.title"
        offReasonKey="floor.signIn.off.recent"
      />
    </MobileUiProvider>,
  );
  expect(screen.getByText(translate('floor.recent.title'))).toBeTruthy();
  expect(screen.queryAllByRole('button')).toHaveLength(0);
  const reasonText = translate('floor.signIn.off.recent');
  const reason = screen.getByText(reasonText, { includeHiddenElements: true });
  expect(reason.props.importantForAccessibility).toBe('no-hide-descendants');
  expect(reason.props.accessibilityElementsHidden).toBe(true);
  const off = screen.getByTestId('recent-tiles-off');
  expect(off.props.accessible).toBe(true);
  expect(off.props.accessibilityLabel).toBe(translate('floor.recent.title'));
  expect(off.props.accessibilityState).toEqual({ disabled: true });
  expect(off.props.accessibilityHint).toBe(reasonText);
  expect(within(off).queryByText(reasonText, { includeHiddenElements: true })).toBeNull();
});

it('MUI-FA07 TC3 a heading with no people is still drawn', async () => {
  await render(
    <MobileUiProvider>
      <RecentTiles people={[]} onSelect={jest.fn()} headingKey="floor.recent.title" />
    </MobileUiProvider>,
  );
  expect(screen.getByText(translate('floor.recent.title'))).toBeTruthy();
  expect(screen.queryAllByRole('button')).toHaveLength(0);
});

it('MUI-FA07 TC4 a heading over people keeps the tiles', async () => {
  await render(
    <MobileUiProvider>
      <RecentTiles people={[ravi]} onSelect={jest.fn()} headingKey="floor.recent.title" />
    </MobileUiProvider>,
  );
  expect(screen.getByText(translate('floor.recent.title'))).toBeTruthy();
  expect(screen.getAllByRole('button')).toHaveLength(1);
});
