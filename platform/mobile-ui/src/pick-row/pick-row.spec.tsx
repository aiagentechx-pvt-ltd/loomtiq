import { fireEvent, render, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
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

it('#1849 TC1 a pick row with a tag and a note shows both and reads them after its name', async () => {
  await render(
    <MobileUiProvider>
      <PickRow
        text="GP-2026-0042"
        supportText="TN 09 AB 1234"
        noteText="Seal SL-1"
        tag={{ tone: 'amber', labelKey: 'floor.step.waiting' }}
        onPress={jest.fn()}
      />
    </MobileUiProvider>,
  );
  const waiting = translate('floor.step.waiting');
  expect(screen.getByText(waiting)).toBeTruthy();
  expect(screen.getByText('Seal SL-1')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'GP-2026-0042' }).props.accessibilityHint).toBe(
    `${waiting}, TN 09 AB 1234, Seal SL-1`,
  );
});
