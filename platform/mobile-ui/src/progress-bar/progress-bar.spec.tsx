import { render, screen } from '@testing-library/react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { ProgressBar } from './progress-bar';

it('MUI-FA03 TC3 74 of 120 fills 62 percent and reads "74 of 120"', async () => {
  await render(
    <MobileUiProvider>
      <ProgressBar done={74} total={120} />
    </MobileUiProvider>,
  );
  expect(screen.getByTestId('progress-fill').props.style.width).toBe('62%');
  expect(screen.getByRole('progressbar').props.accessibilityValue.text).toBe('74 of 120');
});

it('MUI-FA03 TC4 a total of 0 draws an empty bar without a division error', async () => {
  await render(
    <MobileUiProvider>
      <ProgressBar done={0} total={0} />
    </MobileUiProvider>,
  );
  expect(screen.getByTestId('progress-fill').props.style.width).toBe('0%');
});
