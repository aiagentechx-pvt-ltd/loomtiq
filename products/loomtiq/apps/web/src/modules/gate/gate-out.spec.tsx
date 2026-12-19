import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createGateSample,
  GateScreen,
  MemoryGateApi,
  type GatePhotoUpload,
} from '@loomtiq/gate/ui';
import { newCommandId } from '@loomtiq/ui/form';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

/** The sample visit has no details, as a visit recorded before details existed. */
function sampleApi() {
  const sample = createGateSample();
  return { api: new MemoryGateApi({ withSampleVisit: true, choices: [sample.choice] }), sample };
}

/** The sample vehicle plus a second one, gated in with a gross weight of 14,820 kg. */
async function gateInWeighedVehicle(sample: ReturnType<typeof createGateSample>) {
  const other = {
    expectedReceiptId: '0199b2a0-7c31-7abc-8def-210000000002',
    expectedReceiptNumber: 'ER-7702',
    supplier: sample.choice.supplier,
  };
  const weighed = new MemoryGateApi({
    withSampleVisit: true,
    choices: [sample.choice, other],
  });
  const result = await weighed.recordGateIn({
    commandId: newCommandId(),
    businessDate: '2026-12-19',
    vehicleRef: 'TRK-9001',
    driverName: 'Asha',
    expectedReceiptIds: [other.expectedReceiptId],
    details: {
      driverPhone: null,
      containerRef: null,
      sealRef: null,
      invoiceRef: null,
      deliveryNoteRef: null,
      grossWeight: { value: '14820', unit: 'KGM' },
      invoiceGrossWeight: null,
      checks: [],
      photoFileIds: [],
    },
  });
  expect(result.ok).toBe(true);
  return { api: weighed, other };
}

function renderGate(
  api: MemoryGateApi,
  sample: ReturnType<typeof createGateSample>,
  options: { canIn?: boolean; scheme?: 'light' | 'dark'; uploadPhoto?: GatePhotoUpload } = {},
) {
  const view = render(
    <UiKitProvider timeZone="UTC" colorScheme={options.scheme ?? 'light'}>
      <GateScreen
        api={api}
        expectedReceiptChoices={[sample.choice]}
        loadWaiting={async () => [sample.waitingStatus]}
        canRecordGateIn={options.canIn ?? true}
        canRecordGateOut
        uploadPhoto={options.uploadPhoto}
      />
    </UiKitProvider>,
  );
  return screen.findByRole('heading', { name: 'Vehicles on site' }).then(() => view);
}

function chooseDirection(name: 'Gate in' | 'Gate out') {
  fireEvent.click(screen.getByRole('radio', { name }));
}

function figure(label: string): string {
  const term = screen.getByText(label, { selector: 'dt' });
  return term.nextElementSibling?.textContent ?? '';
}

describe('gate out card', () => {
  it('#729 TC1 swaps the New gate-in card for the Gate out card and back', async () => {
    const { api, sample } = sampleApi();
    await renderGate(api, sample);
    expect(screen.getByRole('heading', { name: 'New gate-in' })).toBeInTheDocument();

    chooseDirection('Gate out');
    expect(screen.queryByRole('heading', { name: 'New gate-in' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Gate out' })).toHaveLength(1);

    chooseDirection('Gate in');
    expect(screen.getByRole('heading', { name: 'New gate-in' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { name: 'Gate out' })).toHaveLength(1);
  });

  it('#729 TC2 shows no New gate-in card in either tab without gate.visit.save', async () => {
    const { api, sample } = sampleApi();
    await renderGate(api, sample, { canIn: false });
    expect(screen.queryByRole('heading', { name: 'New gate-in' })).not.toBeInTheDocument();

    chooseDirection('Gate out');
    expect(screen.queryByRole('heading', { name: 'New gate-in' })).not.toBeInTheDocument();
  });

  it('#729 TC3 shows the stored gross weight and the other three figures as Not set', async () => {
    const sample = createGateSample();
    const weighed = await gateInWeighedVehicle(sample);
    await renderGate(weighed.api, sample);

    fireEvent.click(await screen.findByRole('button', { name: 'TRK-9001' }));

    expect(screen.getByRole('heading', { name: 'Gate out — TRK-9001' })).toBeInTheDocument();
    // quantityText keeps the stored digits; KIT-13 #763 trims the zeros and groups, so it will read '14,820 kg'.
    expect(figure('Gross in')).toBe('14820.000000 kg');
    expect(figure('Tare out')).toBe('Not set');
    expect(figure('Net received')).toBe('Not set');
    expect(figure('Invoice net')).toBe('Not set');
  });

  it('#729 TC4 shows Gross in as Not set for a visit recorded before details existed', async () => {
    const { api, sample } = sampleApi();
    await renderGate(api, sample);

    fireEvent.click(await screen.findByRole('button', { name: 'TRK-4471' }));

    expect(figure('Gross in')).toBe('Not set');
  });

  it('#729 TC5 asks to select a vehicle and shows no figures while none is selected', async () => {
    const { api, sample } = sampleApi();
    await renderGate(api, sample);
    chooseDirection('Gate out');

    expect(screen.getByText('Select a vehicle to see its gate-out figures')).toBeInTheDocument();
    expect(screen.queryByText('Gross in')).not.toBeInTheDocument();
  });

  it('#729 TC6 records a gate-out in one click and then asks to select a vehicle again', async () => {
    const { api, sample } = sampleApi();
    await renderGate(api, sample);
    chooseDirection('Gate out');
    fireEvent.click(await screen.findByRole('button', { name: 'TRK-4471' }));
    expect(screen.getByRole('heading', { name: 'Gate out — TRK-4471' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Gate out' }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'TRK-4471' })).not.toBeInTheDocument();
    });
    expect(screen.getByText('Select a vehicle to see its gate-out figures')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Gate out' })).toBeInTheDocument();
  });

  it('#729 TC6 keeps the selected vehicle when another vehicle is gated out', async () => {
    const sample = createGateSample();
    const { api } = await gateInWeighedVehicle(sample);
    await renderGate(api, sample);
    chooseDirection('Gate out');
    fireEvent.click(await screen.findByRole('button', { name: 'TRK-4471' }));

    const otherRow = (await screen.findByRole('button', { name: 'TRK-9001' })).closest('tr');
    if (otherRow === null) throw new Error('The vehicle button is not in a table row');
    fireEvent.click(within(otherRow).getByRole('button', { name: 'Gate out' }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'TRK-9001' })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('heading', { name: 'Gate out — TRK-4471' })).toBeInTheDocument();
  });

  it('#729 TC7 selects a vehicle with Tab and Enter, and the switch moves with an arrow', async () => {
    const user = userEvent.setup();
    const { api, sample } = sampleApi();
    await renderGate(api, sample);
    const vehicle = await screen.findByRole('button', { name: 'TRK-4471' });

    for (let press = 0; press < 80 && document.activeElement !== vehicle; press++) {
      await user.tab();
    }
    expect(vehicle).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading', { name: 'Gate out — TRK-4471' })).toBeInTheDocument();
    expect(vehicle).toHaveAttribute('aria-current', 'true');

    const group = screen.getByRole('radiogroup', { name: 'Direction' });
    for (let press = 0; press < 80 && !group.contains(document.activeElement); press++) {
      await user.tab({ shift: true });
    }
    expect(group.contains(document.activeElement)).toBe(true);
    await user.keyboard('{ArrowRight}');

    expect(screen.queryByRole('heading', { name: 'New gate-in' })).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Gate out' })).toBeChecked();
  });

  it('#729 TC8 says gate out can be recorded at any time and never that it waits for unloading', async () => {
    const { api, sample } = sampleApi();
    await renderGate(api, sample);
    fireEvent.click(await screen.findByRole('button', { name: 'TRK-4471' }));

    expect(
      screen.getByText('Gate out can be recorded at any time. The time on site is kept.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/after unloading/i)).not.toBeInTheDocument();
  });

  it('#729 keeps a half-filled gate-in form while Gate out is shown', async () => {
    const { api, sample } = sampleApi();
    await renderGate(api, sample);
    fireEvent.change(screen.getByRole('textbox', { name: /^Vehicle/ }), {
      target: { value: 'TRK-5000' },
    });
    const check = screen.getAllByRole('checkbox')[0] as HTMLElement;
    fireEvent.click(check);

    chooseDirection('Gate out');
    expect(screen.queryByRole('textbox', { name: /^Vehicle/ })).not.toBeInTheDocument();
    chooseDirection('Gate in');

    expect(screen.getByRole('textbox', { name: /^Vehicle/ })).toHaveValue('TRK-5000');
    expect(screen.getAllByRole('checkbox')[0]).toBeChecked();
  });

  it('#729 lands a photo upload held open across a switch in the kept gate-in form', async () => {
    const { api, sample } = sampleApi();
    let finish: (id: string) => void = () => undefined;
    const stored = new Promise<string>((resolve) => {
      finish = resolve;
    });
    const uploadPhoto: GatePhotoUpload = async (file) => ({
      ok: true,
      photo: { id: await stored, name: file.name },
    });
    await renderGate(api, sample, { uploadPhoto });
    const input = document.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement))
      throw new Error('The photo control has no file input');
    fireEvent.change(input, {
      target: { files: [new File(['x'], 'front.jpg', { type: 'image/jpeg' })] },
    });
    await screen.findByText('Wait for the photos to finish uploading');

    chooseDirection('Gate out');
    finish('0199b2a0-7c31-7abc-8def-000000000007');
    await act(async () => {
      await Promise.resolve();
    });
    chooseDirection('Gate in');

    await waitFor(() => {
      expect(screen.queryByText('Wait for the photos to finish uploading')).not.toBeInTheDocument();
    });
    expect(screen.getByText('front.jpg')).toBeInTheDocument();
  });

  it.each(['light', 'dark'] as const)(
    '#729 TC9 has no axe violations on Gate out with a vehicle selected in %s',
    async (scheme) => {
      const { api, sample } = sampleApi();
      const { container } = await renderGate(api, sample, { scheme });
      chooseDirection('Gate out');
      fireEvent.click(await screen.findByRole('button', { name: 'TRK-4471' }));
      expect(screen.getByRole('heading', { name: 'Gate out — TRK-4471' })).toBeInTheDocument();

      const { violations } = await axe.run(container, { resultTypes: ['violations'] });
      expect(violations).toEqual([]);
    },
  );
});
