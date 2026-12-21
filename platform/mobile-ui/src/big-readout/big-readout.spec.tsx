import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { BIG_READOUT_SIZES, BigReadout } from './big-readout';

it('MUI-FA02 TC5 the readout uses the mockup size steps 24 and 36', async () => {
  await render(
    <MobileUiProvider>
      <BigReadout text="PAL-0193" />
      <BigReadout text="R-0074" size="large" />
    </MobileUiProvider>,
  );
  expect(BIG_READOUT_SIZES).toEqual({ standard: 24, large: 36 });
  expect(StyleSheet.flatten(screen.getByText('PAL-0193').props.style).fontSize).toBe(24);
  expect(StyleSheet.flatten(screen.getByText('R-0074').props.style).fontSize).toBe(36);
});
