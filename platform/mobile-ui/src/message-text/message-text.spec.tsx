import { render, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { MessageText } from './message-text';

it('F05b the message text shows a catalogue message with its values filled in', async () => {
  await render(
    <MobileUiProvider>
      <MessageText messageKey="shell.signIn.employeeCode" values={{ code: 'E0042' }} />
    </MobileUiProvider>,
  );
  expect(screen.getByText(translate('shell.signIn.employeeCode', { code: 'E0042' }))).toBeTruthy();
});

it('F05b the title variant is a header for screen readers and the body is not', async () => {
  await render(
    <MobileUiProvider>
      <MessageText messageKey="shell.header.brand" variant="title" />
      <MessageText messageKey="shell.signIn.intro" />
    </MobileUiProvider>,
  );
  expect(screen.getByRole('header', { name: translate('shell.header.brand') })).toBeTruthy();
  expect(screen.queryByRole('header', { name: translate('shell.signIn.intro') })).toBeNull();
});
