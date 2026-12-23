import { fireEvent, render, screen } from '@testing-library/react';
import { Button } from '@loomtiq/ui/form';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { stubGridViewport } from './grid-layout';

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(resolve));
}

it('#1202 TC1 a clicked button draws no ripple, which would outlive the file', async () => {
  stubGridViewport();
  render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <Button>Save</Button>
    </UiKitProvider>,
  );
  const save = screen.getByRole('button', { name: 'Save' });
  fireEvent.click(save);
  // antd adds the ripple's holder, a `div`, one frame after the click.
  await nextFrame();
  await nextFrame();
  expect(save.querySelector('div')).toBeNull();
});
