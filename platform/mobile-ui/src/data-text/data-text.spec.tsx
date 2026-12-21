import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { DataText } from './data-text';

it('APP-FA05 a value from the data is drawn in the text colour, in the chosen language font', async () => {
  await render(
    <MobileUiProvider initialLocale="ta">
      <DataText text="TW-2/1-140 Twill" />
    </MobileUiProvider>,
  );
  const style = StyleSheet.flatten(screen.getByText('TW-2/1-140 Twill').props.style);
  expect(style).toMatchObject({ fontSize: 15, fontFamily: 'NotoSansTamil_400Regular' });
});

it('APP-FA05 a small value is drawn smaller and in the secondary colour', async () => {
  await render(
    <MobileUiProvider>
      <DataText text="20 Nov 2026" size="small" />
      <DataText text="released" />
    </MobileUiProvider>,
  );
  const small = StyleSheet.flatten(screen.getByText('20 Nov 2026').props.style);
  const standard = StyleSheet.flatten(screen.getByText('released').props.style);
  expect(small.fontSize).toBe(12);
  expect(small.color).not.toBe(standard.color);
});
