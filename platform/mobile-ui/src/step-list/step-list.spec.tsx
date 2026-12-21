import { render, screen, within } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { StepList } from './step-list';

it('MUI-FA03 TC5 done, current and waiting steps show their marks and the current text is bold', async () => {
  await render(
    <MobileUiProvider>
      <StepList
        steps={[
          { labelKey: 'floor.signIn.off.badgeCard', state: 'done' },
          { labelKey: 'floor.signIn.off.tapRow', state: 'current' },
          { labelKey: 'floor.signIn.passwordAction', state: 'waiting' },
        ]}
      />
    </MobileUiProvider>,
  );
  expect(within(screen.getByTestId('step-mark-done')).getByText('✓')).toBeTruthy();
  expect(within(screen.getByTestId('step-mark-current')).getByText('2')).toBeTruthy();
  expect(within(screen.getByTestId('step-mark-waiting')).getByText('3')).toBeTruthy();
  const bold = (key: Parameters<typeof translate>[0]) =>
    screen.getByText(translate(key)).props.style;
  expect(JSON.stringify(bold('floor.signIn.off.tapRow'))).toContain('Nunito_900Black');
  expect(JSON.stringify(bold('floor.signIn.off.badgeCard'))).not.toContain('900');
});
