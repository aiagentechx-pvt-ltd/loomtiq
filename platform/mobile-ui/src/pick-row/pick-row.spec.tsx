import { fireEvent, render, screen } from '@testing-library/react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { PickRow } from './pick-row';

it('MUI-FA07 TC1 pressing a pick row calls onPress once and its name is its text', async () => {
  const onPress = jest.fn();
  await render(
    <MobileUiProvider>
      <PickRow text="GP-2026-0042" supportText="Lorry TN 09 AB 1234" onPress={onPress} />
    </MobileUiProvider>,
  );
  const row = screen.getByRole('button', { name: 'GP-2026-0042' });
  expect(row.props.accessibilityLabel).toBe('GP-2026-0042');
  expect(row.props.accessibilityHint).toBe('Lorry TN 09 AB 1234');
  expect(screen.getByText('Lorry TN 09 AB 1234')).toBeTruthy();
  await fireEvent.press(row);
  expect(onPress).toHaveBeenCalledTimes(1);
});
