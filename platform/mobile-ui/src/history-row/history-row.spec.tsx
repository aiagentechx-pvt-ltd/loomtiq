import { render, screen } from '@testing-library/react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { HistoryRow } from './history-row';

it('APP-FA05 a history row shows what happened at the left and its date at the right', async () => {
  await render(
    <MobileUiProvider>
      <HistoryRow text="received · GRN-0907" dateText="5 Nov 2026" />
    </MobileUiProvider>,
  );
  expect(screen.getByText('received · GRN-0907')).toBeTruthy();
  expect(screen.getByText('5 Nov 2026')).toBeTruthy();
});
