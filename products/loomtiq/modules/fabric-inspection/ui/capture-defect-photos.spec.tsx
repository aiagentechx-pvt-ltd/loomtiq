import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureErrors } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { FourPointCaptureScreen } from './capture-screen';
import { sampleRequestId, SampleCaptureApi } from './capture.sample';

afterEach(cleanup);

/** What differs between the desktop form and the tablet pad. */
const desktop = { touch: false, points: 'Points', add: 'Add · Enter' };
const tablet = { touch: true, points: 'Severity', add: 'Save defect' };

async function showScreen(api: SampleCaptureApi, { touch } = desktop) {
  const { container } = render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <FourPointCaptureScreen
        api={api}
        requestId={sampleRequestId}
        canCapture
        touch={touch}
        onFinished={vi.fn()}
      />
    </UiKitProvider>,
  );
  await screen.findByRole('form', { name: 'Add defect' });
  return (...names: string[]) => {
    const input = container.querySelector('input[type="file"]');
    if (input === null) throw new Error('The form has no photo control.');
    const files = names.map((name) => new File([name], name, { type: 'image/jpeg' }));
    fireEvent.change(input, { target: { files } });
  };
}

async function choosePoints({ points } = desktop) {
  const tiles = await screen.findByRole('radiogroup', { name: points });
  fireEvent.click(within(tiles).getByRole('radio', { name: '3' }));
}

const addButton = ({ add } = desktop) => screen.getByRole('button', { name: add });
const photoCount = () => screen.queryByText(/^\d of 5$/)?.textContent;

describe('photos of a defect on the capture screen', () => {
  it.each([
    ['#2078 TC1 the form', desktop],
    ['#2078 TC3 the tablet pad', tablet],
  ])('%s records the defect with its stored photos and starts anew', async (_case, layout) => {
    const api = new SampleCaptureApi();
    const pick = await showScreen(api, layout);
    await choosePoints(layout);
    pick('one.jpg', 'two.jpg');
    await waitFor(() => expect(addButton(layout)).toBeEnabled());
    expect(photoCount()).toBe('2 of 5');
    await userEvent.click(addButton(layout));
    await waitFor(() => expect(photoCount()).toBe('0 of 5'));
    expect(api.defects).toHaveLength(1);
    expect(api.defects[0]?.photoFileIds).toHaveLength(2);
  });

  it('#2078 TC1 names no photos in the command of a defect without any', async () => {
    const api = new SampleCaptureApi();
    await showScreen(api);
    await choosePoints();
    await userEvent.click(addButton());
    await waitFor(() => expect(api.defects).toHaveLength(1));
    expect(api.defects[0]).not.toHaveProperty('photoFileIds');
  });

  it('#2078 TC1 keeps the photos of a refused defect', async () => {
    const api = new SampleCaptureApi();
    api.defectRefusal = captureErrors.unitFinished;
    const pick = await showScreen(api);
    await choosePoints();
    pick('one.jpg');
    await waitFor(() => expect(addButton()).toBeEnabled());
    await userEvent.click(addButton());
    await screen.findByText(captureErrors.unitFinished.message);
    expect(photoCount()).toBe('1 of 5');
  });

  it('#2078 TC2 waits for a photo that is still uploading, and for one that failed', async () => {
    const api = new SampleCaptureApi();
    let refuse = () => {};
    api.uploadPhoto = () =>
      new Promise((resolve) => {
        const failure = { code: 'FILE-SIZE', message: 'The file is too large.' };
        refuse = () => resolve({ ok: false, failure });
      });
    const pick = await showScreen(api);
    await choosePoints();
    pick('one.jpg');
    expect(await screen.findByText('A photo is still uploading.')).toBeVisible();
    expect(addButton()).toBeDisabled();
    refuse();
    expect(await screen.findByText('A photo did not upload. Retry or remove it.')).toBeVisible();
    expect(addButton()).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Remove one.jpg' }));
    expect(addButton()).toBeEnabled();
  });

  it('#2078 TC4 TC5 lists how many photos a recorded defect has and opens each, until it is voided', async () => {
    const api = new SampleCaptureApi();
    const pick = await showScreen(api);
    await choosePoints();
    pick('one.jpg', 'two.jpg');
    await waitFor(() => expect(addButton()).toBeEnabled());
    await userEvent.click(addButton());
    const table = await screen.findByRole('table', { name: 'Defects' });
    expect(within(table).getByRole('columnheader', { name: 'Photo' })).toBeVisible();
    const links = await within(table).findAllByRole('link', { name: /^Photo \d of/ });
    expect(links).toHaveLength(2);
    const [firstId = ''] = api.defects[0]?.photoFileIds ?? [];
    expect(links[0]?.getAttribute('href')).toContain(`/photos/${firstId}`);
    expect(links[0]?.closest('td')).toHaveTextContent(/^2/);
    await userEvent.click(screen.getByRole('button', { name: 'Undo last' }));
    await waitFor(() => expect(screen.queryByRole('link', { name: /^Photo/ })).toBeNull());
  });

  it('#2078 TC6 says why photos are off and still records the defect', async () => {
    const api = new SampleCaptureApi();
    api.uploadPhoto = undefined;
    await showScreen(api);
    expect(screen.getByText('Photos cannot be stored here.')).toBeVisible();
    await choosePoints();
    await userEvent.click(addButton());
    await waitFor(() => expect(api.defects).toHaveLength(1));
  });

  it('#2078 TC7 offers no photos for a finished roll', async () => {
    const api = new SampleCaptureApi();
    api.replaceRun((run) => ({
      ...run,
      units: run.units.map((unit) => ({ ...unit, state: 'finished' })),
    }));
    await showScreen(api);
    expect(photoCount()).toBeUndefined();
    expect(screen.queryByRole('button', { name: 'Take photo' })).toBeNull();
  });
});
