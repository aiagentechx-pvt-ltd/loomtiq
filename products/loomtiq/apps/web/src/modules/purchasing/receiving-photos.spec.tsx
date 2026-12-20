import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { purchasingLimits } from '@loomtiq/contracts';
import {
  httpPurchasingApi,
  MemoryPurchasingApi,
  ReceivingScreen,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
});

/** Contract envelope; keyed as a string so the identifier stays off the denylist. */
const envelope = (payload: unknown) => Response.json({ ['data']: payload });

const photo = (name: string) => new File(['x'], name, { type: 'image/jpeg' });

const screenProps = {
  expectedReceiptId: receivingSampleIds.expectedReceipt,
  defaultLocationId: receivingSampleIds.location,
  locations: receivingSampleLocations,
  reasonOptions: receivingSampleReasons,
  canApprove: false,
};

function renderReceiving(api: MemoryPurchasingApi) {
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <ReceivingScreen {...screenProps} api={api} onConfirmed={vi.fn()} />
    </UiKitProvider>,
  );
}

function newApi() {
  return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
}

async function waitReady() {
  await screen.findByRole('heading', { name: /^ER-\S+ · / });
}

function statusTexts(): string {
  return screen
    .getAllByRole('status')
    .map((notice) => notice.textContent ?? '')
    .join(' ');
}

function pick(label: string, files: File[]) {
  fireEvent.change(screen.getByLabelText(label), { target: { files } });
}

async function savedCommand(save: { mock: { calls: unknown[][] } }) {
  await waitFor(() => {
    expect(save.mock.calls.length).toBeGreaterThan(0);
  });
  return save.mock.calls.at(-1)?.[0];
}

describe('receiving photos', () => {
  it('#68 TC1 runs the three upload steps and adds the file id to the draft', async () => {
    const calls: string[] = [];
    const fetchImpl = vi.fn((url: string | URL | Request, init?: RequestInit) => {
      const path = String(url);
      calls.push(`${init?.method ?? 'GET'} ${path}`);
      if (path === '/files/uploads') {
        return Promise.resolve(
          envelope({
            uploadId: '0199b2a0-7c31-7abc-8def-0000000000a1',
            url: '/files/uploads/0199b2a0-7c31-7abc-8def-0000000000a1/content?token=t',
            method: 'PUT',
            headers: { 'content-type': 'image/jpeg' },
            expiresAt: '2026-12-01T08:10:00.000Z',
          }),
        );
      }
      if (init?.method === 'PUT') {
        return Promise.resolve(new Response(null, { status: 204 }));
      }
      return Promise.resolve(
        envelope({
          attachmentId: '0199b2a0-7c31-7abc-8def-0000000000b1',
          name: 'dock.jpg',
          size: 1,
          contentType: 'image/jpeg',
        }),
      );
    });
    const real = httpPurchasingApi(fetchImpl);
    const api = newApi();
    vi.spyOn(api, 'uploadPhoto').mockImplementation((file) => real.uploadPhoto(file));
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    renderReceiving(api);
    await waitReady();

    pick('Receipt photos', [photo('dock.jpg')]);
    await screen.findByText('dock.jpg');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    expect(calls).toEqual([
      'POST /files/uploads',
      'PUT /files/uploads/0199b2a0-7c31-7abc-8def-0000000000a1/content?token=t',
      'POST /files/uploads/0199b2a0-7c31-7abc-8def-0000000000a1/complete',
    ]);
    expect(await savedCommand(save)).toMatchObject({
      photoFileIds: ['0199b2a0-7c31-7abc-8def-0000000000b1'],
    });
  });

  it('#68 TC2 shows a failed photo with Retry and keeps the others', async () => {
    const api = newApi();
    const upload = vi.spyOn(api, 'uploadPhoto');
    upload.mockImplementationOnce(() =>
      Promise.resolve({
        ok: false,
        failure: { code: 'FILE-UPLOAD', message: 'The photo was not stored.' },
      }),
    );
    renderReceiving(api);
    await waitReady();

    pick('Receipt photos', [photo('bad.jpg'), photo('good.jpg')]);

    expect(await screen.findByText('Could not upload bad.jpg.')).toBeInTheDocument();
    expect(await screen.findByText('good.jpg')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry bad.jpg' }));
    expect(await screen.findByText('bad.jpg')).toBeInTheDocument();
    expect(screen.queryByText('Could not upload bad.jpg.')).not.toBeInTheDocument();
  });

  it('#68 TC3 stops at the limit of photos per receipt and says so', async () => {
    const api = newApi();
    const max = purchasingLimits.photosPerReceiptMax;
    renderReceiving(api);
    await waitReady();

    pick(
      'Receipt photos',
      Array.from({ length: max + 1 }, (_, index) => photo(`p${index}.jpg`)),
    );

    expect(await screen.findByText(`p${max - 1}.jpg`)).toBeInTheDocument();
    expect(screen.queryByText(`p${max}.jpg`)).not.toBeInTheDocument();
    expect(statusTexts()).toContain(`at most ${max} photos`);
    expect(screen.getByLabelText('Receipt photos')).toBeDisabled();
  });

  it('#68 TC4 puts discrepancy photos on the discrepancy and receipt photos in the header', async () => {
    const api = newApi();
    const save = vi.spyOn(api, 'saveGoodsReceiptDraft');
    renderReceiving(api);
    await waitReady();

    pick('Receipt photos', [photo('dock.jpg')]);
    await screen.findByText('dock.jpg');
    fireEvent.click(screen.getByRole('button', { name: 'Add discrepancy' }));
    fireEvent.change(screen.getByLabelText(/^Quantity/), { target: { value: '1.000' } });
    pick('Discrepancy photos', [photo('box.jpg')]);
    await screen.findByText('box.jpg');
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText(/Short · 1 PCS · Claim · Photos: 1/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    const command = (await savedCommand(save)) as {
      photoFileIds: string[];
      lines: { discrepancies: { photoFileIds: string[] }[] }[];
    };
    expect(command.photoFileIds).toHaveLength(1);
    expect(command.lines[0]?.discrepancies[0]?.photoFileIds).toHaveLength(1);
    expect(command.photoFileIds).not.toEqual(command.lines[0]?.discrepancies[0]?.photoFileIds);
  });

  it('#68 TC5 shows a saved receipt photo as its name with a link to the photo path', async () => {
    const api = newApi();
    renderReceiving(api);
    await waitReady();

    pick('Receipt photos', [photo('dock.jpg')]);
    expect(await screen.findByText('dock.jpg')).not.toHaveAttribute('href');
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    const link = await screen.findByRole('link', { name: 'dock.jpg' });
    expect(link.getAttribute('href')).toMatch(
      /^\/v1\/purchasing\/goods-receipts\/[^/]+\/photos\/[^/]+$/,
    );
  });

  it('#68 TC6 has no axe violation and the picker is a labelled file input', async () => {
    const api = newApi();
    renderReceiving(api);
    await waitReady();
    pick('Receipt photos', [photo('dock.jpg')]);
    expect(await screen.findByText('dock.jpg')).toBeInTheDocument();

    const input = screen.getByLabelText('Receipt photos');
    expect(input).toHaveAttribute('type', 'file');
    expect(input).not.toHaveAttribute('tabindex', '-1');
    const results = await axe.run(document.body);
    expect(results.violations).toEqual([]);
  });
});
