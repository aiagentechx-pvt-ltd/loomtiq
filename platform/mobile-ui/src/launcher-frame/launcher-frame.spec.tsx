import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { LauncherFrame } from './launcher-frame';

async function renderFrame(connection: 'online' | 'offline') {
  await render(
    <MobileUiProvider>
      <LauncherFrame
        unitCode="P03"
        connection={connection}
        header={<Text>header</Text>}
        footer={<Text>footer</Text>}
      >
        <Text>content</Text>
      </LauncherFrame>
    </MobileUiProvider>,
  );
}

it('F05b-2 the status strip names the unit on the left and the connection on the right', async () => {
  await renderFrame('online');
  expect(screen.getByText('Unit P03')).toBeTruthy();
  expect(screen.getByText('Online')).toBeTruthy();
});

it('F05b-2 the status strip says Offline when the device has no network', async () => {
  await renderFrame('offline');
  expect(screen.getByText('Offline')).toBeTruthy();
  expect(screen.queryByText('Online')).toBeNull();
});

it('F05b-2 the header, content and footer all show', async () => {
  await renderFrame('online');
  for (const name of ['header', 'content', 'footer']) {
    expect(screen.getByText(name)).toBeTruthy();
  }
});
