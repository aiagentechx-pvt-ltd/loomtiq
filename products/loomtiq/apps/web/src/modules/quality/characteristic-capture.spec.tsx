import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureErrors } from '@loomtiq/contracts';
import {
  CharacteristicCaptureScreen,
  characteristicLimitsSample,
  MemoryInspectionApi,
} from '@loomtiq/quality/ui';
import { newCommandId } from '@loomtiq/ui/form';
import { UiKitProvider } from '@loomtiq/ui/shell';

const requestId = '0199b2a0-7c31-7abc-8def-010000000001';

afterEach(cleanup);

async function startedApi(): Promise<MemoryInspectionApi> {
  const api = new MemoryInspectionApi(characteristicLimitsSample);
  await api.startInspection({
    commandId: newCommandId(),
    businessDate: '2026-12-01',
    requestId,
    expectedRequestVersion: 1,
    standardCode: 'standard_a',
  });
  return api;
}

function renderScreen(api: MemoryInspectionApi, canCapture = true) {
  const onFinished = vi.fn();
  const view = render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <CharacteristicCaptureScreen
        api={api}
        requestId={requestId}
        canCapture={canCapture}
        onFinished={onFinished}
      />
    </UiKitProvider>,
  );
  return { ...view, onFinished };
}

const valueOf = (label: string) => screen.findByRole('textbox', { name: new RegExp(`^${label}`) });

async function save(label: string, value: string) {
  const box = await valueOf(label);
  await userEvent.clear(box);
  await userEvent.type(box, value);
  await userEvent.click(screen.getByRole('button', { name: `Save ${label}` }));
}

async function recordBoth(length: string) {
  await save('Length', length);
  await screen.findByRole('button', { name: 'Void Length' });
  await save('Mass', '4');
  await screen.findByRole('button', { name: 'Void Mass' });
}

async function openFinishLot() {
  await userEvent.click(screen.getByRole('button', { name: 'Finish lot' }));
  return within(await screen.findByRole('dialog'));
}

async function voidLength() {
  await userEvent.click(await screen.findByRole('button', { name: 'Void Length' }));
  const dialog = within(await screen.findByRole('dialog'));
  await userEvent.type(dialog.getByRole('textbox', { name: /^Reason/ }), 'Typed wrong');
  await userEvent.click(dialog.getByRole('button', { name: 'Void reading' }));
}

/** Another person voids the first unit's only reading, past any spy on the api. */
async function voidElsewhere(api: MemoryInspectionApi): Promise<string> {
  const unit = (await api.run(requestId))?.units[0];
  const inspectionUnitId = unit?.inspectionUnitId ?? '';
  await MemoryInspectionApi.prototype.voidLine.call(api, {
    commandId: newCommandId(),
    businessDate: '2026-12-01',
    inspectionUnitId,
    lineKind: 'characteristic_result',
    lineId: unit?.measurements[0]?.lineId ?? '',
    reason: 'Voided elsewhere',
  });
  return inspectionUnitId;
}

describe('characteristic capture screen', () => {
  it("#1418 TC1 shows a row per characteristic of each unit, in the characteristic's own unit", async () => {
    renderScreen(await startedApi());
    for (const unitName of ['Unit 1', 'Unit 2']) {
      await userEvent.click(await screen.findByRole('button', { name: unitName }));
      expect(await screen.findByRole('heading', { name: new RegExp(unitName) })).toBeVisible();
      expect(await valueOf('Length')).toHaveValue('');
      expect(await valueOf('Mass')).toHaveValue('');
      expect(document.querySelector('input[name="length-unit"]')).toHaveValue('MTR');
      expect(document.querySelector('input[name="mass-unit"]')).toHaveValue('KGM');
    }
  });

  it('#1418 TC2 sends the value and the chosen unit as typed', async () => {
    const api = await startedApi();
    const recordResult = vi.spyOn(api, 'recordResult');
    renderScreen(api);
    await valueOf('Length');
    await userEvent.click(screen.getByRole('combobox', { name: 'Unit for Length' }));
    await userEvent.click(await screen.findByTitle('cm'));
    await save('Length', '12.5');
    await waitFor(() => expect(recordResult).toHaveBeenCalledOnce());
    expect(recordResult.mock.calls[0]?.[0]).toMatchObject({
      characteristicCode: 'length',
      value: { value: '12.5', unit: 'CMT' },
    });
  });

  it("#1418 TC3 shows the server's refusal in the row and keeps the value", async () => {
    const api = await startedApi();
    vi.spyOn(api, 'recordResult').mockResolvedValue({
      ok: false,
      failure: captureErrors.characteristicUnitInvalid,
    });
    renderScreen(api);
    await save('Length', '12.5');
    expect(await screen.findByText(captureErrors.characteristicUnitInvalid.message)).toBeVisible();
    expect(await valueOf('Length')).toHaveValue('12.5');
    expect(await valueOf('Length')).toHaveAccessibleDescription(
      captureErrors.characteristicUnitInvalid.message,
    );
  });

  it('#1418 TC4 empties the row when its value is voided with a reason', async () => {
    const api = await startedApi();
    const voidLine = vi.spyOn(api, 'voidLine');
    renderScreen(api);
    await save('Length', '12.5');
    await voidLength();
    expect(await screen.findByRole('button', { name: 'Save Length' })).toBeInTheDocument();
    expect(await valueOf('Length')).toHaveValue('');
    expect(voidLine.mock.calls[0]?.[0]).toMatchObject({ reason: 'Typed wrong' });
  });

  it('#1418 TC5 shows the verdict and the figures with their limits once the unit is finished', async () => {
    renderScreen(await startedApi());
    await recordBoth('21');
    await userEvent.click(screen.getByRole('button', { name: 'Finish unit' }));
    expect(await screen.findByText('Fail')).toBeVisible();
    expect(screen.getByText('21.0 · limit 20')).toBeVisible();
    expect(screen.getByText('4.0')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Void Length' })).not.toBeInTheDocument();
  });

  it('#1418 TC6 only shows the values to someone who may not capture', async () => {
    const api = await startedApi();
    const unitId = (await api.run(requestId))?.units[0]?.inspectionUnitId ?? '';
    await api.recordResult({
      commandId: newCommandId(),
      businessDate: '2026-12-01',
      inspectionUnitId: unitId,
      characteristicCode: 'length',
      value: { value: '12.500000', unit: 'MTR' },
    });
    renderScreen(api, false);
    expect(await valueOf('Length')).toHaveAttribute('readonly');
    expect(await valueOf('Length')).toHaveValue('12.5');
    expect(await valueOf('Mass')).toHaveAttribute('readonly');
    expect(screen.getByRole('combobox', { name: 'Unit for Mass' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /^(Save|Void)/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Finish unit' })).toBeDisabled();
  });

  it('#1418 TC7 has no accessibility violations with a recorded, an empty and an unsaved row', async () => {
    const { container } = renderScreen(await startedApi());
    await save('Length', '12.5');
    await screen.findByRole('button', { name: 'Void Length' });
    await userEvent.type(await valueOf('Mass'), '4');
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });

  it('#1418 TC7 moves the focus to the row that a save or a void changed', async () => {
    renderScreen(await startedApi());
    await save('Length', '12.5');
    await screen.findByRole('button', { name: 'Void Length' });
    await waitFor(async () => expect(await valueOf('Length')).toHaveFocus());
    await voidLength();
    await screen.findByRole('button', { name: 'Save Length' });
    await waitFor(async () => expect(await valueOf('Length')).toHaveFocus());
  });

  it('#1418 keeps the screen and resends the same command after a lost answer and a failed read', async () => {
    const api = await startedApi();
    const recordResult = vi.spyOn(api, 'recordResult').mockRejectedValueOnce(new Error('offline'));
    renderScreen(api);
    await valueOf('Length');
    vi.spyOn(api, 'run').mockRejectedValueOnce(new Error('offline'));
    await save('Length', '12.5');
    expect(await screen.findByText(/^Not saved\./)).toBeVisible();
    expect(screen.getByText(/could not be read again/)).toBeVisible();
    expect(await valueOf('Length')).toHaveValue('12.5');
    await userEvent.click(screen.getByRole('button', { name: 'Save Length' }));
    await screen.findByRole('button', { name: 'Void Length' });
    const [first, second] = recordResult.mock.calls.map(([command]) => command.commandId);
    expect(second).toBe(first);
    expect(screen.queryByText(/could not be read again/)).not.toBeInTheDocument();
  });

  it('#1418 TC4 empties the row and records anew after the answer of the first save was lost', async () => {
    const api = await startedApi();
    const applyRecord = api.recordResult.bind(api);
    const recordResult = vi.spyOn(api, 'recordResult').mockImplementationOnce(async (command) => {
      await applyRecord(command);
      throw new Error('offline');
    });
    renderScreen(api);
    await save('Length', '12.5');
    await screen.findByRole('button', { name: 'Void Length' });
    expect(screen.queryByText(/^Not saved\./)).not.toBeInTheDocument();
    await voidLength();
    await screen.findByRole('button', { name: 'Save Length' });
    expect(await valueOf('Length')).toHaveValue('');
    await save('Length', '12.5');
    expect(await screen.findByRole('button', { name: 'Void Length' })).toBeInTheDocument();
    const [first, second] = recordResult.mock.calls.map(([command]) => command.commandId);
    expect(second).not.toBe(first);
  });

  it('#1418 says why a save was refused when someone else recorded the characteristic first', async () => {
    const api = await startedApi();
    const applyRecord = api.recordResult.bind(api);
    vi.spyOn(api, 'recordResult').mockImplementationOnce(async (command) => {
      const value = { value: '13', unit: 'MTR' };
      await applyRecord({ ...command, commandId: newCommandId(), value });
      return { ok: false, failure: captureErrors.characteristicAlreadyRecorded };
    });
    renderScreen(api);
    await save('Length', '12.5');
    await screen.findByRole('button', { name: 'Void Length' });
    expect(await valueOf('Length')).toHaveValue('13');
    expect(await valueOf('Length')).toHaveAccessibleDescription(
      new RegExp(captureErrors.characteristicAlreadyRecorded.message),
    );
  });

  it('#1418 records anew when someone else voided the reading whose answer was lost', async () => {
    const api = await startedApi();
    const applyRecord = api.recordResult.bind(api);
    const recordResult = vi.spyOn(api, 'recordResult').mockImplementationOnce(async (command) => {
      await applyRecord(command);
      throw new Error('offline');
    });
    renderScreen(api);
    await save('Length', '12.5');
    await screen.findByRole('button', { name: 'Void Length' });
    await voidElsewhere(api);
    vi.spyOn(api, 'finishUnit').mockResolvedValue({
      ok: false,
      failure: captureErrors.measurementsMissing,
    });
    await userEvent.click(screen.getByRole('button', { name: 'Finish unit' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Save Length' }));
    expect(await screen.findByRole('button', { name: 'Void Length' })).toBeInTheDocument();
    const [first, second] = recordResult.mock.calls.map(([command]) => command.commandId);
    expect(second).not.toBe(first);
  });

  it('#1418 never voids the reading that someone else recorded in the meantime', async () => {
    const api = await startedApi();
    renderScreen(api);
    await save('Length', '12.5');
    await screen.findByRole('button', { name: 'Void Length' });
    vi.spyOn(api, 'voidLine').mockImplementationOnce(async () => {
      const unitId = await voidElsewhere(api);
      await api.recordResult({
        commandId: newCommandId(),
        businessDate: '2026-12-01',
        inspectionUnitId: unitId,
        characteristicCode: 'length',
        value: { value: '14', unit: 'MTR' },
      });
      return { ok: false, failure: captureErrors.lineAlreadyVoided };
    });
    await voidLength();
    await waitFor(async () => expect(await valueOf('Length')).toHaveValue('14'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await valueOf('Length')).toHaveAccessibleDescription(
      new RegExp(captureErrors.lineAlreadyVoided.message),
    );
  });

  it('#1418 finishes neither the unit nor the lot while a typed reading is not saved', async () => {
    renderScreen(await startedApi());
    await userEvent.type(await valueOf('Length'), '12.5');
    expect(screen.getByRole('button', { name: 'Finish unit' })).toBeDisabled();
    expect(
      screen.getByText('Save or clear these values before finishing: Unit 1 Length.'),
    ).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Unit 2' }));
    expect(screen.getByRole('button', { name: 'Finish unit' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Finish lot' })).toBeDisabled();
  });

  it('#1418 keeps an unsaved reading when another unit is picked', async () => {
    renderScreen(await startedApi());
    await userEvent.type(await valueOf('Length'), '12.5');
    await userEvent.click(screen.getByRole('button', { name: 'Unit 2' }));
    expect(await valueOf('Length')).toHaveValue('');
    await userEvent.click(screen.getByRole('button', { name: 'Unit 1' }));
    expect(await valueOf('Length')).toHaveValue('12.5');
  });

  it('#1418 stays on the unit until its finish is answered', async () => {
    const api = await startedApi();
    const refusal = { ok: false as const, failure: captureErrors.measurementsMissing };
    let answer: (outcome: typeof refusal) => void = () => undefined;
    vi.spyOn(api, 'finishUnit').mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderScreen(api);
    await userEvent.click(await screen.findByRole('button', { name: 'Finish unit' }));
    expect(screen.getByRole('button', { name: 'Unit 2' })).toBeDisabled();
    answer(refusal);
    expect(await screen.findByText(captureErrors.measurementsMissing.message)).toBeVisible();
    await userEvent.type(await valueOf('Length'), '1');
    expect(screen.queryByText(captureErrors.measurementsMissing.message)).not.toBeInTheDocument();
  });

  it('#1418 finishes the lot from its dialog, which counts the finished units', async () => {
    const api = await startedApi();
    const { onFinished } = renderScreen(api);
    for (const unitName of ['Unit 1', 'Unit 2']) {
      await userEvent.click(await screen.findByRole('button', { name: unitName }));
      await recordBoth('12.5');
      await userEvent.click(screen.getByRole('button', { name: 'Finish unit' }));
      await waitFor(() =>
        expect(screen.queryByRole('button', { name: 'Void Length' })).not.toBeInTheDocument(),
      );
    }
    const dialog = await openFinishLot();
    expect(dialog.getByText('Unit finished: 2 of 2.')).toBeInTheDocument();
    await userEvent.click(await dialog.findByRole('button', { name: /Finish lot$/ }));
    await waitFor(() => expect(onFinished).toHaveBeenCalledOnce());
    expect((await api.run(requestId))?.lotResult?.verdict).toBe('pass');
  });

  it('#1418 shows why the lot was refused', async () => {
    const { onFinished } = renderScreen(await startedApi());
    await valueOf('Length');
    const dialog = await openFinishLot();
    await userEvent.click(await dialog.findByRole('button', { name: /Finish lot$/ }));
    expect(await dialog.findByText(captureErrors.unitNotFinished.message)).toBeInTheDocument();
    expect(onFinished).not.toHaveBeenCalled();
  });

  it('#1418 finishes the lot again with the same command when no answer came', async () => {
    const api = await startedApi();
    const finishInspection = vi
      .spyOn(api, 'finishInspection')
      .mockRejectedValueOnce(new Error('offline'));
    renderScreen(api);
    await valueOf('Length');
    const dialog = await openFinishLot();
    await userEvent.click(await dialog.findByRole('button', { name: /Finish lot$/ }));
    expect(await dialog.findByText(/^Not saved\./)).toBeInTheDocument();
    await userEvent.click(await dialog.findByRole('button', { name: /Finish lot$/ }));
    await waitFor(() => expect(finishInspection).toHaveBeenCalledTimes(2));
    const [first, second] = finishInspection.mock.calls.map(([command]) => command);
    expect(second).toEqual(first);
  });
});
