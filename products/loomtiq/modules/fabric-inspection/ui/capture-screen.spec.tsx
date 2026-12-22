import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { FourPointCaptureScreen } from './capture-screen';
import { sampleRequestId, SampleCaptureApi } from './capture.sample';

afterEach(cleanup);

function renderScreen(api: SampleCaptureApi, canCapture = true) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <FourPointCaptureScreen
        api={api}
        requestId={sampleRequestId}
        canCapture={canCapture}
        onFinished={vi.fn()}
      />
    </UiKitProvider>,
  );
}

async function scanRoll(label: string) {
  await userEvent.type(await screen.findByLabelText('Scan the label'), `${label}{Enter}`);
}

async function enter(field: RegExp, value: string) {
  const box = await screen.findByRole('textbox', { name: field });
  await userEvent.clear(box);
  await userEvent.type(box, value);
  await userEvent.tab();
}

describe('capture screen A', () => {
  it('#959 TC1 lists the six units with their state and selects the unit a scan names', async () => {
    renderScreen(new SampleCaptureApi());
    for (const label of ['R-0051', 'R-0054', 'R-0058', 'R-0061', 'R-0063', 'R-0066']) {
      expect(await screen.findByRole('button', { name: label })).toBeInTheDocument();
    }
    expect(screen.getAllByText('Open')).toHaveLength(6);
    await scanRoll('R-0058');
    expect(await screen.findByRole('button', { name: 'R-0058' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await scanRoll('X-9999');
    expect(
      await screen.findByText('No Roll in this inspection has the label X-9999.'),
    ).toBeInTheDocument();
  });

  it('#959 TC2 shows the points, the figure, the limit and the grade word the server returned', async () => {
    const api = new SampleCaptureApi();
    renderScreen(api);
    await scanRoll('R-0058');
    await enter(/^Actual length/, '91.0');
    await enter(/^Cuttable width/, '57');
    const card = (await screen.findByRole('heading', { name: 'Roll result (live)' })).closest(
      'section',
    );
    expect(card).not.toBeNull();
    const result = within(card ?? document.body);
    expect(await result.findByText('14')).toBeInTheDocument();
    expect(result.getByText('Total points')).toBeInTheDocument();
    expect(result.getByText('8.9')).toBeInTheDocument();
    expect(result.getByText('Points per 100 sq yd')).toBeInTheDocument();
    expect(result.getByText('Limit 15')).toBeInTheDocument();
    expect(result.getByText('Grade A · Pass')).toBeInTheDocument();
    expect(api.results.map((command) => command.value)).toEqual([
      { value: '91.0', unit: 'MTR' },
      { value: '57', unit: 'INH' },
    ]);
    expect(api.runReads).toBeGreaterThanOrEqual(3);
  });

  it('#959 TC3 names the missing reading and shows no figure', async () => {
    renderScreen(new SampleCaptureApi());
    await scanRoll('R-0058');
    await enter(/^Actual length/, '91.0');
    expect(await screen.findByText('Still needed: Cuttable width.')).toBeInTheDocument();
    expect(screen.queryByText('Total points')).not.toBeInTheDocument();
    expect(screen.queryByText('Points per 100 sq yd')).not.toBeInTheDocument();
  });

  it('#959 TC4 voids the old length and then records the new one, each with its own command id', async () => {
    const api = new SampleCaptureApi();
    renderScreen(api);
    await scanRoll('R-0058');
    await enter(/^Actual length/, '91.0');
    await enter(/^Cuttable width/, '57');
    await screen.findByText('Grade A · Pass');
    await enter(/^Actual length/, '92.5');
    await vi.waitFor(() => expect(api.results).toHaveLength(3));
    expect(api.voids).toHaveLength(1);
    const [firstLength, , newLength] = api.results;
    expect(api.voids[0]?.lineKind).toBe('characteristic_result');
    expect(newLength?.value).toEqual({ value: '92.5', unit: 'MTR' });
    const ids = [firstLength?.commandId, api.voids[0]?.commandId, newLength?.commandId];
    expect(new Set(ids).size).toBe(3);
  });

  it("#959 TC5 words the headings with the standard's unit label", async () => {
    renderScreen(new SampleCaptureApi());
    await scanRoll('R-0058');
    expect(
      await screen.findByRole('heading', { name: 'Roll R-0058 · 3 of 6' }),
    ).toBeInTheDocument();
    cleanup();
    renderScreen(new SampleCaptureApi('Bale'));
    expect(
      await screen.findByRole('heading', { name: 'Bale R-0051 · 1 of 6' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Pick a bale' })).toBeInTheDocument();
  });

  it('#959 TC6 shows the error state with Try again when the read fails, and loads on retry', async () => {
    const api = new SampleCaptureApi();
    api.failedReadsLeft = 1;
    renderScreen(api);
    expect(await screen.findByText('The inspection could not be loaded.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(
      await screen.findByRole('heading', { name: 'Roll R-0051 · 1 of 6' }),
    ).toBeInTheDocument();
  });
});
