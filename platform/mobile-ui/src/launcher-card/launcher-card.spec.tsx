import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { LauncherCard } from './launcher-card';

it('F05b-2 the card puts the sign-in heading over what it holds', async () => {
  await render(
    <MobileUiProvider>
      <LauncherCard>
        <Text>Scan your ID badge</Text>
      </LauncherCard>
    </MobileUiProvider>,
  );
  expect(screen.getByText('Sign in')).toBeTruthy();
  expect(screen.getByText('Scan your ID badge')).toBeTruthy();
});
