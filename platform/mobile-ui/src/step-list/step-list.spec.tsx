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
  expect(JSON.stringify(bold('floor.signIn.off.tapRow'))).toContain('Nunito_700Bold');
  expect(JSON.stringify(bold('floor.signIn.off.badgeCard'))).not.toContain('700');
});

it('MUI-FA03 TC5 each step is one element that says its state before its label', async () => {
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
  const rows = [
    ['floor.step.done', 'floor.signIn.off.badgeCard', { checked: true, selected: false }],
    ['floor.step.current', 'floor.signIn.off.tapRow', { checked: false, selected: true }],
    ['floor.step.waiting', 'floor.signIn.passwordAction', { checked: false, selected: false }],
  ] as const;
  for (const [stateKey, labelKey, state] of rows) {
    const row = screen.getByLabelText(`${translate(stateKey)}, ${translate(labelKey)}`);
    expect(row.props.accessibilityState).toEqual(state);
  }
});

it('MUI-FA03 TC5 a step label fills its placeholders from labelValues', async () => {
  await render(
    <MobileUiProvider>
      <StepList
        steps={[
          {
            labelKey: 'floor.progress.value',
            labelValues: { done: 3, total: 9 },
            state: 'current',
          },
        ]}
      />
    </MobileUiProvider>,
  );
  expect(screen.getByLabelText('Now, 3 of 9')).toBeTruthy();
});

it('MUI-FA03 TC5 the marks use the chrome text colour on a filled mark', async () => {
  await render(
    <MobileUiProvider>
      <StepList steps={[{ labelKey: 'floor.signIn.off.tapRow', state: 'current' }]} />
    </MobileUiProvider>,
  );
  expect(JSON.stringify(screen.getByText('1').props.style)).toContain('"color":"#FFFFFF"');
});
