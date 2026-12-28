import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DefectPhotoLinks,
  DefectPhotos,
  httpInspectionApi,
  MemoryInspectionApi,
  type DefectPhoto,
  type DefectPhotosProps,
} from '@loomtiq/quality/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

type Upload = NonNullable<DefectPhotosProps['uploadPhoto']>;

const unitId = '0199b2a0-7c31-7abc-8def-0a0000000001';
const lineId = '0199b2a0-7c31-7abc-8def-0b0000000001';
const fileIds = ['0199b2a0-7c31-7abc-8def-0d0000000001', '0199b2a0-7c31-7abc-8def-0d0000000002'];
const TOO_LARGE = { code: 'FILE-SIZE', message: 'The file is larger than 10 MB.' };

const photoNamed = (name: string) => new File([name], name, { type: 'image/jpeg' });

function showControl(props: Pick<DefectPhotosProps, 'uploadPhoto' | 'disabled'>) {
  const onPhotos = vi.fn<(photos: readonly DefectPhoto[]) => void>();
  const onPendingChange = vi.fn<NonNullable<DefectPhotosProps['onPendingChange']>>();
  function Control() {
    const [photos, setPhotos] = useState<readonly DefectPhoto[]>([]);
    return (
      <DefectPhotos
        {...props}
        photos={photos}
        onChange={(next) => {
          setPhotos(next);
          onPhotos(next);
        }}
        onPendingChange={onPendingChange}
      />
    );
  }
  const { container } = render(
    <UiKitProvider timeZone="UTC">
      <Control />
    </UiKitProvider>,
  );
  function pick(...names: string[]) {
    const input = container.querySelector('input[type="file"]');
    if (input === null) throw new Error('The control has no file input.');
    fireEvent.change(input, { target: { files: names.map(photoNamed) } });
  }
  return { pick, onPhotos, onPendingChange };
}

describe('photos of a defect', () => {
  const memory = new MemoryInspectionApi();
  const store: Upload = (file) => memory.uploadPhoto(file);

  it('#2077 TC1 TC8 uploads a picked photo, says so, and gives its file id once stored', async () => {
    const { pick, onPhotos } = showControl({ uploadPhoto: store });
    pick('hole.jpg');
    expect(screen.getByRole('status')).toHaveTextContent('Photos uploading: 1');
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Photos stored: 1'));
    const [stored] = onPhotos.mock.lastCall?.[0] ?? [];
    expect(stored).toMatchObject({ name: 'hole.jpg' });
    expect(memory.photos.read(stored?.id ?? '')?.name).toBe('hole.jpg');
  });

  it('#2077 TC2 takes five photos and refuses the sixth with the limit', async () => {
    const { pick, onPhotos } = showControl({ uploadPhoto: store });
    pick('1.jpg', '2.jpg', '3.jpg', '4.jpg', '5.jpg', '6.jpg');
    expect(await screen.findByText('A defect takes at most 5 photos.')).toBeVisible();
    await waitFor(() => expect(onPhotos.mock.lastCall?.[0]).toHaveLength(5));
    expect(screen.getByRole('button', { name: 'Add photo' })).toBeDisabled();
  });

  it('#2077 TC3 TC8 keeps a refused photo pending, with the reason, until its retry is stored', async () => {
    const upload = vi.fn(store).mockResolvedValueOnce({ ok: false, failure: TOO_LARGE });
    const { pick, onPendingChange } = showControl({ uploadPhoto: upload });
    pick('hole.jpg');
    expect(await screen.findByText(TOO_LARGE.message)).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Photos not uploaded: 1.');
    expect(onPendingChange).toHaveBeenLastCalledWith('failed');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(screen.getByRole('status')).toHaveTextContent('Photos uploading: 1');
    expect(onPendingChange).toHaveBeenLastCalledWith('uploading');
    await waitFor(() => expect(onPendingChange).toHaveBeenLastCalledWith(null));
    expect(screen.queryByText(TOO_LARGE.message)).toBeNull();
  });

  it('#2077 TC3 keeps the reason of a refused photo while another one is stored', async () => {
    const upload = vi.fn(store).mockResolvedValueOnce({ ok: false, failure: TOO_LARGE });
    const { pick, onPhotos } = showControl({ uploadPhoto: upload });
    pick('hole.jpg');
    await screen.findByText(TOO_LARGE.message);
    pick('stain.jpg');
    await waitFor(() => expect(onPhotos.mock.lastCall?.[0]).toHaveLength(1));
    expect(screen.getByText(TOO_LARGE.message)).toBeVisible();
  });

  it('#2077 TC3 is not pending any more once the refused photo is removed', async () => {
    const { pick, onPendingChange } = showControl({
      uploadPhoto: () => Promise.resolve({ ok: false, failure: TOO_LARGE }),
    });
    pick('hole.jpg');
    fireEvent.click(await screen.findByRole('button', { name: 'Remove hole.jpg' }));
    expect(onPendingChange).toHaveBeenLastCalledWith(null);
  });

  it('#2077 TC4 links each saved photo of a defect', () => {
    render(
      <UiKitProvider timeZone="UTC">
        <DefectPhotoLinks
          inspectionUnitId={unitId}
          line={{ lineId, photoFileIds: fileIds }}
          defectLabel="Hole"
        />
      </UiKitProvider>,
    );
    const links = screen.getAllByRole('link', { name: /^Photo \d of Hole/ });
    expect(links.map((link) => link.getAttribute('href'))).toEqual(
      fileIds.map(
        (fileId) => `/v1/quality/inspection-units/${unitId}/defects/${lineId}/photos/${fileId}`,
      ),
    );
  });

  it('#2077 TC5 is off and says why where photos cannot be stored', () => {
    showControl({});
    const button = screen.getByRole('button', { name: 'Take photo' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('Photos cannot be stored here.');
  });

  it('#2077 TC6 takes nothing while it is disabled', () => {
    const { pick, onPhotos } = showControl({ uploadPhoto: store, disabled: true });
    pick('hole.jpg');
    expect(screen.getByRole('button', { name: 'Take photo' })).toBeDisabled();
    expect(onPhotos).not.toHaveBeenCalled();
  });
});

describe('storing a photo over HTTP', () => {
  const [attachmentId = ''] = fileIds;
  const answer = (status: number, body: unknown) => Response.json(body, { status });
  const ticket = { uploadId: 'up-1', url: '/files/up-1', method: 'PUT', headers: {} };
  const attachment = { attachmentId, name: 'hole.jpg', size: 8, contentType: 'image/jpeg' };

  function upload(fetchImpl: typeof fetch) {
    const { uploadPhoto } = httpInspectionApi(fetchImpl);
    if (!uploadPhoto) throw new Error('The HTTP port stores no photos.');
    return uploadPhoto(photoNamed('hole.jpg'));
  }

  it('#2077 TC7 takes the three upload steps and answers the attachment', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(answer(201, { ['data']: ticket }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(answer(201, { ['data']: attachment }));
    expect(await upload(fetchImpl)).toEqual({
      ok: true,
      result: { id: attachmentId, name: 'hole.jpg' },
    });
    expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual([
      '/files/uploads',
      '/files/up-1',
      '/files/uploads/up-1/complete',
    ]);
  });

  it('#2077 TC7 keeps the words of a refused photo', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(answer(413, TOO_LARGE));
    expect(await upload(fetchImpl)).toMatchObject({ ok: false, failure: TOO_LARGE });
  });
});
