import { render, screen } from '@testing-library/react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { NoticeLine } from './notice-line';

it('F05b-2 TC3 the notice fills the idle minutes into the shared-device line', async () => {
  await render(
    <MobileUiProvider>
      <NoticeLine messageKey="floor.signIn.idleNotice" values={{ minutes: 10 }} />
    </MobileUiProvider>,
  );
  expect(
    screen.getByText(
      'Shared device: signs you out after 10 min idle. Your scans stay saved if the network drops.',
    ),
  ).toBeTruthy();
});
