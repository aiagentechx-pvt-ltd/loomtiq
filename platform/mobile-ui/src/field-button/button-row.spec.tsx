import { render, screen } from '@testing-library/react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { ButtonRow } from './button-row';
import { FieldButton } from './field-button';

it('MUI-FA03 TC8 two buttons in a row share the width with flex 1 each', async () => {
  await render(
    <MobileUiProvider>
      <ButtonRow>
        <FieldButton labelKey="floor.signIn.passwordAction" onPress={jest.fn()} />
        <FieldButton labelKey="floor.signIn.off.tapRow" onPress={jest.fn()} />
      </ButtonRow>
    </MobileUiProvider>,
  );
  const cells = screen.getAllByTestId('button-row-cell');
  expect(cells).toHaveLength(2);
  for (const cell of cells) {
    expect(cell.props.style.flex).toBe(1);
  }
});
