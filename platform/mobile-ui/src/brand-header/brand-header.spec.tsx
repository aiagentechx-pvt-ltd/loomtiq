import { render, screen } from '@testing-library/react-native';
import { MobileUiProvider } from '../provider/mobile-ui-provider';
import { BrandHeader } from './brand-header';

it('F05b-2 TC1 the header shows the product name and where the device stands', async () => {
  await render(
    <MobileUiProvider>
      <BrandHeader unitCode="P03" gateName="Main gate" />
    </MobileUiProvider>,
  );
  expect(screen.getByRole('header', { name: 'Loomtiq Floor' })).toBeTruthy();
  expect(screen.getByText('Unit P03 · Main gate · Shared device')).toBeTruthy();
});
