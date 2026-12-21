import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { loomtiqTheme } from '@loomtiq/tokens';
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

it('MUI-F1 TC1 the card heading is announced as a header', async () => {
  await render(
    <MobileUiProvider>
      <LauncherCard>
        <Text>Scan your ID badge</Text>
      </LauncherCard>
    </MobileUiProvider>,
  );
  expect(screen.getByRole('header', { name: 'Sign in' })).toBeTruthy();
});

it('MUI-F1 TC2 the card heading keeps its eyebrow style', async () => {
  await render(
    <MobileUiProvider>
      <LauncherCard>
        <Text>Scan your ID badge</Text>
      </LauncherCard>
    </MobileUiProvider>,
  );
  const style = StyleSheet.flatten(screen.getByRole('header', { name: 'Sign in' }).props.style);
  expect(style).toMatchObject({
    fontSize: 11,
    fontFamily: 'Nunito_900Black',
    letterSpacing: 0.77,
    textTransform: 'uppercase',
    color: loomtiqTheme.light.secondary,
  });
  expect(style.margin).toBeUndefined();
});
