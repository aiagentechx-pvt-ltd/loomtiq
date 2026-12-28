import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CharacteristicCaptureScreen,
  characteristicLimitsSample,
  MemoryInspectionApi,
  samplingSample,
} from '@loomtiq/quality/ui';
import { newCommandId } from '@loomtiq/ui/form';
import { UiKitProvider } from '@loomtiq/ui/shell';

const requestId = '0199b2a0-7c31-7abc-8def-010000000001';
const plannedLine = 'Sample 4 of 12 · plan: 10 percent, minimum 4';

afterEach(cleanup);

async function showScreen(sample = samplingSample, canCapture = true) {
  const api = new MemoryInspectionApi(sample);
  await api.startInspection({
    commandId: newCommandId(),
    businessDate: '2026-12-01',
    requestId,
    expectedRequestVersion: 1,
    standardCode: 'standard_a',
  });
  return { api, show: () => renderScreen(api, canCapture) };
}

function renderScreen(api: MemoryInspectionApi, canCapture: boolean) {
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <CharacteristicCaptureScreen
        api={api}
        requestId={requestId}
        canCapture={canCapture}
        onFinished={vi.fn()}
      />
    </UiKitProvider>,
  );
}

const listedUnits = () =>
  screen.getAllByRole('button', { name: /^Unit \d+$/ }).map((button) => button.textContent);

describe('the sample on the characteristic capture screen', () => {
  it('#2073 TC1 lists the sample first with chips, and the other units behind a button', async () => {
    const { show } = await showScreen();
    show();
    expect(await screen.findByText(plannedLine)).toBeVisible();
    expect(listedUnits()).toEqual(['Unit 1', 'Unit 2', 'Unit 3', 'Unit 4']);
    expect(screen.getAllByText('In the sample by the plan')).toHaveLength(4);
    await userEvent.click(screen.getByRole('button', { name: 'Show other units (8)' }));
    expect(listedUnits()).toHaveLength(12);
  });

  it('#2073 TC2 TC3 a unit taken out is struck through, and the next unit is listed in its place', async () => {
    const { show } = await showScreen();
    show();
    await userEvent.click(await screen.findByRole('button', { name: 'Take out' }));
    const dialog = within(await screen.findByRole('dialog'));
    await userEvent.click(dialog.getByRole('combobox'));
    await userEvent.click(await screen.findByText('Damaged'));
    await userEvent.click(dialog.getByRole('button', { name: 'Take out' }));
    await screen.findByText('Unit 5 takes its place.');
    await userEvent.click(dialog.getByText('Close'));

    expect(await screen.findByText('Taken out: Damaged')).toBeVisible();
    expect(screen.getByText('Unit 1', { selector: 's' })).toBeVisible();
    expect(listedUnits()).toEqual(['Unit 2', 'Unit 3', 'Unit 4', 'Unit 5']);
    expect(screen.getByText('Unit Unit 2 · 2 of 12')).toBeVisible();
  });

  it('#2073 TC4 an inspection without a sample lists every unit as before', async () => {
    const { show } = await showScreen(characteristicLimitsSample);
    show();
    await screen.findByText('Unit Unit 1 · 1 of 2');
    expect(listedUnits()).toEqual(['Unit 1', 'Unit 2']);
    expect(screen.queryByRole('button', { name: 'Take out' })).toBeNull();
    expect(screen.queryByText('Not in the sample')).toBeNull();
  });

  it('#2073 TC5 says that a skipped plan has no sample, and lists every unit', async () => {
    const { api, show } = await showScreen();
    const run = await api.run(requestId);
    vi.spyOn(api, 'run').mockResolvedValue(
      run?.sample
        ? {
            ...run,
            units: run.units.map((unit) => ({ ...unit, sampleOrigin: null })),
            sample: { ...run.sample, skipped: true, targetSize: 0, lots: [] },
          }
        : null,
    );
    show();
    expect(await screen.findByText('No sample: this request has no handling units')).toBeVisible();
    expect(listedUnits()).toHaveLength(12);
  });

  it('#2073 TC6 a person who cannot capture is not offered to take a unit out', async () => {
    const { show } = await showScreen(samplingSample, false);
    show();
    await screen.findByText(plannedLine);
    expect(screen.queryByRole('button', { name: 'Take out' })).toBeNull();
  });

  it('#2073 a further round opens on a unit that no earlier round judged', async () => {
    const { api, show } = await showScreen(characteristicLimitsSample);
    const run = await api.run(requestId);
    vi.spyOn(api, 'run').mockResolvedValue(
      run && {
        ...run,
        round: 2,
        furtherUnits: 1,
        units: run.units.map((unit, index) =>
          index === 0 ? { ...unit, earlierResult: { round: 1, verdict: 'fail' } } : unit,
        ),
      },
    );
    show();
    expect(await screen.findByText('Unit Unit 2 · 2 of 2')).toBeVisible();
    expect(screen.getByText('Round 2: 1 further unit asked for')).toBeVisible();
    expect(screen.getByText('Inspected in an earlier round: Unit 1')).toBeVisible();
    expect(listedUnits()).toEqual(['Unit 2']);
  });
});
