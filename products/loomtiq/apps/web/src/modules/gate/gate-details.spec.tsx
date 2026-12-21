import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { gateCommandErrors, type GateVisit, type RecordGateInInput } from '@loomtiq/contracts';
import { createGateSample, GateScreen, MemoryGateApi } from '@loomtiq/gate/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const weightUnits = [
  { value: 'KGM', label: 'kg' },
  { value: 'TNE', label: 't' },
];

/** The api keeps no visit, so a gate-in is recorded and read back from `onSite`. */
function recordingApi() {
  const sample = createGateSample();
  return { api: new MemoryGateApi({ choices: [sample.choice] }), sample };
}

/** The sample visit already holds the receipt, so the api refuses every send: a retry can be told from an edit. */
function refusingApi() {
  const sample = createGateSample();
  const api = new MemoryGateApi({ withSampleVisit: true, choices: [sample.choice] });
  const sent: RecordGateInInput[] = [];
  const original = api.recordGateIn.bind(api);
  api.recordGateIn = async (command) => {
    sent.push(command);
    return original(command);
  };
  return { api, sample, sent };
}

async function openForm(api: MemoryGateApi, sample: ReturnType<typeof createGateSample>) {
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <GateScreen
        api={api}
        expectedReceiptChoices={[sample.choice]}
        loadWaiting={async () => []}
        weightUnits={weightUnits}
        canRecordGateIn
        canRecordGateOut
      />
    </UiKitProvider>,
  );
  await screen.findByRole('heading', { name: 'Vehicles on site' });
}

function type(name: RegExp, value: string) {
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
}

function fillVehicle(sample: ReturnType<typeof createGateSample>) {
  fireEvent.click(
    screen.getByRole('checkbox', {
      name: `${sample.choice.expectedReceiptNumber} · ${sample.choice.supplier.code} ${sample.choice.supplier.name}`,
    }),
  );
  type(/^Vehicle/, 'TRK-9001');
  type(/^Driver name/, 'Asha');
}

async function recordedVisits(api: MemoryGateApi) {
  let rows: GateVisit[] = [];
  await waitFor(async () => {
    rows = (await api.onSite()).rows;
    expect(rows).toHaveLength(1);
  });
  return rows;
}

function gateIn() {
  fireEvent.click(screen.getByRole('button', { name: 'Gate in' }));
}

describe('gate-in details', () => {
  it('#727 TC1 sends every typed detail in the recorded command', async () => {
    const { api, sample } = recordingApi();
    await openForm(api, sample);
    fillVehicle(sample);
    type(/^Driver phone/, '555 0142');
    type(/^Container no\./, 'MSKU1234567');
    type(/^Seal no\./, 'SL-220931');
    type(/^Invoice no\./, 'INV-77');
    type(/^Gross weight/, '14820');
    type(/^Invoice gross weight/, '14760');
    gateIn();

    const [visit] = await recordedVisits(api);
    expect(visit?.details).toMatchObject({
      driverPhone: '555 0142',
      containerRef: 'MSKU1234567',
      sealRef: 'SL-220931',
      invoiceRef: 'INV-77',
      grossWeight: { value: '14820.000000', unit: 'KGM' },
      invoiceGrossWeight: { value: '14760.000000', unit: 'KGM' },
    });
  });

  it('#727 TC2 sends an untouched optional field as null', async () => {
    const { api, sample } = recordingApi();
    await openForm(api, sample);
    fillVehicle(sample);
    type(/^Seal no\./, 'SL-220931');
    gateIn();

    const [visit] = await recordedVisits(api);
    expect(visit?.details).toMatchObject({
      sealRef: 'SL-220931',
      driverPhone: null,
      containerRef: null,
      invoiceRef: null,
      deliveryNoteRef: null,
      grossWeight: null,
      invoiceGrossWeight: null,
    });
  });

  it('#727 sends the unit the guard chose for a weight', async () => {
    const { api, sample } = recordingApi();
    await openForm(api, sample);
    fillVehicle(sample);
    type(/^Gross weight/, '14.82');
    fireEvent.mouseDown(screen.getByRole('combobox', { name: /Unit for Gross weight/ }));
    fireEvent.click(await screen.findByTitle('t'));
    gateIn();

    const [visit] = await recordedVisits(api);
    expect(visit?.details?.grossWeight).toEqual({ value: '14.820000', unit: 'TNE' });
  });

  it('#727 shows a field error on a weight typed with a comma and sends nothing', async () => {
    const { api, sample, sent } = refusingApi();
    await openForm(api, sample);
    fillVehicle(sample);
    type(/^Gross weight/, '14,820');
    gateIn();

    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: /^Gross weight/ })).toHaveAttribute(
        'aria-invalid',
        'true',
      );
    });
    expect(screen.getByRole('textbox', { name: /^Invoice gross weight/ })).not.toHaveAttribute(
      'aria-invalid',
    );
    expect(sent).toHaveLength(0);
  });

  it('#727 TC3 keeps the command id on a retry and changes it when the seal is edited', async () => {
    const { api, sample, sent } = refusingApi();
    await openForm(api, sample);
    fillVehicle(sample);
    type(/^Seal no\./, 'SL-220931');
    gateIn();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // The refusal leaves the form's inputs in place.
    await screen.findByText(gateCommandErrors.expectedReceiptOnSite.message);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Gate in' })).not.toBeDisabled();
    });
    gateIn();
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent[1]?.commandId).toBe(sent[0]?.commandId);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Gate in' })).not.toBeDisabled();
    });
    type(/^Seal no\./, 'SL-220932');
    gateIn();
    await waitFor(() => {
      expect(sent).toHaveLength(3);
    });
    expect(sent[2]?.commandId).not.toBe(sent[0]?.commandId);
  });
});
