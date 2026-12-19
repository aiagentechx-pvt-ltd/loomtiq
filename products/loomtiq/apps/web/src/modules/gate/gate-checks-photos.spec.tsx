import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  gateCommandErrors,
  gateLimits,
  type GateVisit,
  type RecordGateInInput,
} from '@loomtiq/contracts';
import { createGateSample, GateInForm, MemoryGateApi } from '@loomtiq/gate/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const checkNames = [
  'Seal intact and number matches',
  'Invoice, packing list and transport document present',
  'Vehicle clean, no water damage visible',
  'Driver PPE and gate pass issued',
];

type Sample = ReturnType<typeof createGateSample>;
type Upload = NonNullable<React.ComponentProps<typeof GateInForm>['uploadPhoto']>;

function photoId(index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(index).padStart(12, '0')}`;
}

function numberedUpload(): Upload {
  let count = 0;
  return async (file) => {
    count += 1;
    return { ok: true, photo: { id: photoId(count), name: file.name } };
  };
}

/** An api that keeps the visit it records, and one that refuses every send so a retry can be told from an edit. */
function recordingApi(sample: Sample, refuse: boolean) {
  const api = new MemoryGateApi({ withSampleVisit: refuse, choices: [sample.choice] });
  const sent: RecordGateInInput[] = [];
  const original = api.recordGateIn.bind(api);
  api.recordGateIn = async (command) => {
    sent.push(command);
    return original(command);
  };
  return { api, sent };
}

function openForm(api: MemoryGateApi, sample: Sample, uploadPhoto?: Upload) {
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <GateInForm
        api={api}
        choices={[sample.choice]}
        uploadPhoto={uploadPhoto}
        onRecorded={() => undefined}
      />
    </UiKitProvider>,
  );
}

function fillVehicle(sample: Sample) {
  fireEvent.click(
    screen.getByRole('checkbox', {
      name: `${sample.choice.expectedReceiptNumber} · ${sample.choice.supplier.code} ${sample.choice.supplier.name}`,
    }),
  );
  fireEvent.change(screen.getByRole('textbox', { name: /^Vehicle/ }), {
    target: { value: 'TRK-9001' },
  });
  fireEvent.change(screen.getByRole('textbox', { name: /^Driver name/ }), {
    target: { value: 'Asha' },
  });
}

function gateIn() {
  fireEvent.click(screen.getByRole('button', { name: 'Gate in' }));
}

async function recordedVisit(api: MemoryGateApi): Promise<GateVisit | undefined> {
  let rows: GateVisit[] = [];
  await waitFor(async () => {
    rows = (await api.onSite()).rows;
    expect(rows).toHaveLength(1);
  });
  return rows[0];
}

const waitReason = 'Wait for the photos to finish uploading';

function pickPhotos(names: readonly string[]) {
  const input = document.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) throw new Error('The photo control has no file input');
  const files = names.map((name) => new File(['x'], name, { type: 'image/jpeg' }));
  fireEvent.change(input, { target: { files } });
}

/** An upload that stays open until the test resolves it with a photo id. */
function heldUpload() {
  let finish: (id: string) => void = () => undefined;
  const opened = new Promise<string>((resolve) => {
    finish = resolve;
  });
  const upload: Upload = async (file) => ({
    ok: true,
    photo: { id: await opened, name: file.name },
  });
  return { upload, resolve: finish };
}

async function addPhotos(names: readonly string[]) {
  pickPhotos(names);
  await screen.findByText(`${String(names.length)} of ${String(gateLimits.photosPerVisitMax)}`);
  // The count includes photos still uploading; Gate in turns on only once every upload is stored.
  await waitFor(() => {
    expect(screen.queryByText(waitReason)).toBeNull();
  });
}

async function waitForSends(sent: readonly RecordGateInInput[], count: number) {
  await waitFor(() => {
    expect(sent).toHaveLength(count);
  });
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Gate in' })).not.toBeDisabled();
  });
}

describe('gate-in security checklist and photos', () => {
  it('#728 TC1 sends three ticked and one unticked check as four answers with their keys', async () => {
    const sample = createGateSample();
    const { api } = recordingApi(sample, false);
    openForm(api, sample);
    fillVehicle(sample);
    for (const name of checkNames.slice(0, 3)) {
      fireEvent.click(screen.getByRole('checkbox', { name }));
    }
    gateIn();

    const visit = await recordedVisit(api);
    expect(visit?.details?.checks).toEqual([
      { key: 'seal_intact', passed: true },
      { key: 'documents_present', passed: true },
      { key: 'vehicle_clean', passed: true },
      { key: 'driver_ready', passed: false },
    ]);
  });

  it('#728 TC2 sends no answer when the checklist is untouched', async () => {
    const sample = createGateSample();
    const { api } = recordingApi(sample, false);
    openForm(api, sample);
    fillVehicle(sample);
    gateIn();

    const visit = await recordedVisit(api);
    expect(visit?.details?.checks).toEqual([]);
    expect(visit?.details?.photoFileIds).toEqual([]);
  });

  it('#728 TC3 sends the ids of three attached photos', async () => {
    const sample = createGateSample();
    const { api } = recordingApi(sample, false);
    openForm(api, sample, numberedUpload());
    fillVehicle(sample);
    await addPhotos(['a.jpg', 'b.jpg', 'c.jpg']);
    gateIn();

    const visit = await recordedVisit(api);
    expect(visit?.details?.photoFileIds.slice().sort()).toEqual([
      photoId(1),
      photoId(2),
      photoId(3),
    ]);
  });

  it('#728 TC6 keeps Gate in off with its reason while a photo uploads, then sends its id', async () => {
    const sample = createGateSample();
    const { api, sent } = recordingApi(sample, false);
    const held = heldUpload();
    openForm(api, sample, held.upload);
    fillVehicle(sample);
    pickPhotos(['a.jpg']);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Gate in' })).toBeDisabled();
    });
    expect(screen.getByText(waitReason)).not.toBeNull();
    held.resolve(photoId(1));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Gate in' })).not.toBeDisabled();
    });
    expect(screen.queryByText(waitReason)).toBeNull();
    gateIn();

    const visit = await recordedVisit(api);
    expect(visit?.details?.photoFileIds).toEqual([photoId(1)]);
    expect(sent).toHaveLength(1);
  });

  it('#728 TC6 starts the next form with no photos when an upload finishes after the gate-in', async () => {
    const sample = createGateSample();
    const { api } = recordingApi(sample, false);
    const original = api.recordGateIn.bind(api);
    let release: () => void = () => undefined;
    const recordingMayFinish = new Promise<void>((resolve) => {
      release = resolve;
    });
    api.recordGateIn = async (command) => {
      await recordingMayFinish;
      return original(command);
    };
    const held = heldUpload();
    openForm(api, sample, held.upload);
    fillVehicle(sample);
    gateIn();
    pickPhotos(['late.jpg']);
    await screen.findByText(waitReason);

    release();
    await recordedVisit(api);
    await waitFor(() => {
      expect(screen.queryByText(waitReason)).toBeNull();
    });
    held.resolve(photoId(7));
    await act(async () => {
      await Promise.resolve();
    });

    expect(screen.getByText(`0 of ${String(gateLimits.photosPerVisitMax)}`)).not.toBeNull();
    expect(screen.queryByText('late.jpg')).toBeNull();
    expect(screen.getByRole('button', { name: 'Gate in' })).not.toBeDisabled();
  });

  it('#728 TC4 keeps the command id on a retry and changes it when a check is ticked or a photo removed', async () => {
    const sample = createGateSample();
    const { api, sent } = recordingApi(sample, true);
    openForm(api, sample, numberedUpload());
    fillVehicle(sample);
    await addPhotos(['a.jpg', 'b.jpg']);
    gateIn();
    await screen.findByText(gateCommandErrors.expectedReceiptOnSite.message);
    await waitForSends(sent, 1);

    gateIn();
    await waitForSends(sent, 2);
    expect(sent[1]?.commandId).toBe(sent[0]?.commandId);

    fireEvent.click(screen.getByRole('checkbox', { name: checkNames[0] }));
    gateIn();
    await waitForSends(sent, 3);
    expect(sent[2]?.commandId).not.toBe(sent[1]?.commandId);

    fireEvent.click(screen.getAllByRole('button', { name: /^Remove/ })[0] as HTMLElement);
    gateIn();
    await waitForSends(sent, 4);
    expect(sent[3]?.commandId).not.toBe(sent[2]?.commandId);
    expect(sent[3]?.details.photoFileIds).toHaveLength(1);
  });

  it('#728 TC5 turns the photo control off with its reason when no upload is wired', () => {
    const sample = createGateSample();
    const { api } = recordingApi(sample, false);
    openForm(api, sample);

    expect(screen.getByRole('button', { name: 'Add photos (seal, vehicle)' })).toBeDisabled();
    expect(
      screen.getByText('Photos cannot be added yet: no photo storage is connected.'),
    ).not.toBeNull();
  });
});
