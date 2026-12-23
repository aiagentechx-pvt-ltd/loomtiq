import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureErrors } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { FourPointCaptureScreen } from './capture-screen';
import { sampleRequestId, SampleCaptureApi } from './capture.sample';

afterEach(cleanup);

interface ScreenOptions {
  touch?: boolean;
  colorScheme?: 'light' | 'dark';
  onFinished?: () => void;
}

function renderScreen(api: SampleCaptureApi, options: ScreenOptions = {}) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={options.colorScheme ?? 'light'}>
      <FourPointCaptureScreen
        api={api}
        requestId={sampleRequestId}
        canCapture
        touch={options.touch}
        onFinished={options.onFinished ?? vi.fn()}
      />
    </UiKitProvider>,
  );
}

async function enter(field: RegExp, value: string) {
  const box = await screen.findByRole('textbox', { name: field });
  fireEvent.change(box, { target: { value } });
  fireEvent.blur(box);
}

/** Measures the picked roll and finishes it, so the lot has one finished unit. */
async function finishOneRoll(api: SampleCaptureApi) {
  await enter(/^Actual length/, '91.0');
  await enter(/^Cuttable width/, '57');
  await screen.findByText('Grade A · Pass');
  await userEvent.click(screen.getByRole('button', { name: 'Finish roll and scan next' }));
  await waitFor(() => expect(api.finishes).toHaveLength(1));
}

async function openFinishLot() {
  await userEvent.click(await screen.findByRole('button', { name: 'Finish lot' }));
  return screen.findByRole('dialog', undefined, { timeout: 5000 });
}

describe('capture screen C: finish the lot', () => {
  it('#962 TC1 sends the request version and calls onFinished once the server finishes the lot', async () => {
    const api = new SampleCaptureApi();
    const onFinished = vi.fn();
    renderScreen(api, { onFinished });
    await finishOneRoll(api);
    const dialog = await openFinishLot();
    expect(within(dialog).getByText('Finish the lot')).toBeInTheDocument();
    expect(within(dialog).getByText('Roll finished: 1 of 6.')).toBeInTheDocument();
    expect(within(dialog).getByText('The standard needs at least 1 finished.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Finish lot' }));
    await waitFor(() => expect(onFinished).toHaveBeenCalledTimes(1));
    expect(api.lotFinishes).toHaveLength(1);
    expect(api.lotFinishes[0]).toMatchObject({
      requestId: sampleRequestId,
      expectedRequestVersion: 2,
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('#962 TC2 shows too_few_units_inspected in the dialog and keeps it open', async () => {
    const onFinished = vi.fn();
    renderScreen(new SampleCaptureApi(), { onFinished });
    const dialog = await openFinishLot();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Finish lot' }));
    expect(await within(dialog).findByText(captureErrors.tooFewUnits.message)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(onFinished).not.toHaveBeenCalled();
  });

  it('#962 TC2 shows inspection_unit_not_finished in the dialog and keeps it open', async () => {
    const api = new SampleCaptureApi();
    renderScreen(api);
    await enter(/^Actual length/, '91.0');
    await screen.findByDisplayValue('91.0');
    const dialog = await openFinishLot();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Finish lot' }));
    expect(
      await within(dialog).findByText(captureErrors.unitNotFinished.message),
    ).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('#1031 TC2 sends the same command again when the first answer was lost, then closes the dialog', async () => {
    const api = new SampleCaptureApi();
    api.lostLotFinishAnswers = 1;
    const onFinished = vi.fn();
    renderScreen(api, { onFinished });
    await finishOneRoll(api);
    const dialog = await openFinishLot();
    const confirm = within(dialog).getByRole('button', { name: 'Finish lot' });
    await userEvent.click(confirm);
    expect(await within(dialog).findByText(/Not saved/)).toBeInTheDocument();
    await waitFor(() => expect(confirm).toBeEnabled());
    expect(onFinished).not.toHaveBeenCalled();
    await userEvent.click(confirm);
    await waitFor(() => expect(onFinished).toHaveBeenCalledTimes(1));
    expect(api.lotFinishes).toHaveLength(2);
    expect(api.lotFinishes[1]).toEqual(api.lotFinishes[0]);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('#962 TC3 uses floor density and large tiles on a touch screen only', async () => {
    const { container, unmount } = renderScreen(new SampleCaptureApi(), { touch: true });
    const severity = await screen.findByRole('radiogroup', { name: 'Severity' });
    expect(within(severity).getAllByRole('radio')[0]).toHaveStyle({ minHeight: '84px' });
    expect(container.querySelector('[data-density="floor"]')).not.toBeNull();
    unmount();
    const plain = renderScreen(new SampleCaptureApi());
    await screen.findByRole('radiogroup', { name: 'Points' });
    expect(plain.container.querySelector('[data-density="floor"]')).toBeNull();
  });

  it.each([
    { layout: 'desktop', touch: false, scheme: 'light' },
    { layout: 'desktop', touch: false, scheme: 'dark' },
    { layout: 'tablet', touch: true, scheme: 'light' },
    { layout: 'tablet', touch: true, scheme: 'dark' },
  ] as const)(
    '#962 TC4 has no axe violations on the $layout layout in $scheme',
    async ({ touch, scheme }) => {
      const { container } = renderScreen(new SampleCaptureApi(), { touch, colorScheme: scheme });
      await screen.findByRole('button', { name: 'Finish lot' });
      const { violations } = await axe.run(container, { resultTypes: ['violations'] });
      expect(violations).toEqual([]);
    },
  );
});
