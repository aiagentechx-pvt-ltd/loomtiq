// @vitest-environment jsdom
import { createElement, useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { gateLimits } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { VisitPhotos, type GatePhotoUpload, type VisitPhoto } from './visit-photos';

afterEach(cleanup);

const PHOTO_MAX = gateLimits.photosPerVisitMax;
const countText = (current: number) => `${String(current)} of ${String(PHOTO_MAX)}`;

function photoId(index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(index).padStart(12, '0')}`;
}

function Harness(props: {
  initial?: readonly VisitPhoto[];
  uploadPhoto?: GatePhotoUpload;
  seen?: (photos: readonly VisitPhoto[]) => void;
  scheme?: 'light' | 'dark';
}) {
  const [photos, setPhotos] = useState<readonly VisitPhoto[]>(props.initial ?? []);
  return createElement(UiKitProvider, {
    timeZone: 'UTC',
    colorScheme: props.scheme ?? 'light',
    children: createElement(VisitPhotos, {
      photos,
      maxCount: gateLimits.photosPerVisitMax,
      uploadPhoto: props.uploadPhoto,
      onChange: (next: readonly VisitPhoto[]) => {
        setPhotos(next);
        props.seen?.(next);
      },
    }),
  });
}

function storedPhotos(count: number): VisitPhoto[] {
  return Array.from({ length: count }, (_, index) => ({
    id: photoId(index + 1),
    name: `p${String(index + 1)}.jpg`,
    sizeBytes: 1,
  }));
}

function numberedUpload(): GatePhotoUpload {
  let count = 0;
  return async (file) => {
    count += 1;
    return { ok: true, photo: { id: photoId(count), name: file.name } };
  };
}

function fileInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) throw new Error('The photo control has no file input');
  return input;
}

function describedBy(control: HTMLElement): string | null {
  const id = control.getAttribute('aria-describedby');
  return id ? (document.getElementById(id)?.textContent ?? null) : null;
}

describe('visit photos', () => {
  it('#728 TC3 keeps the ids of three uploaded photos', async () => {
    const seen = vi.fn();
    const { container } = render(createElement(Harness, { uploadPhoto: numberedUpload(), seen }));
    const files = ['a.jpg', 'b.jpg', 'c.jpg'].map(
      (name) => new File(['x'], name, { type: 'image/jpeg' }),
    );
    fireEvent.change(fileInput(container), { target: { files } });

    await waitFor(() => {
      expect(screen.getByText(countText(3))).not.toBeNull();
    });
    const last: readonly VisitPhoto[] = seen.mock.calls.at(-1)?.[0] ?? [];
    expect(last.map((photo) => photo.id).sort()).toEqual([photoId(1), photoId(2), photoId(3)]);
  });

  it('#728 TC3 takes one of two picked photos at nine and stops at the limit', async () => {
    const upload = vi.fn(numberedUpload());
    const initial = storedPhotos(PHOTO_MAX - 1);
    const { container } = render(createElement(Harness, { initial, uploadPhoto: upload }));

    fireEvent.change(fileInput(container), {
      target: {
        files: ['a.jpg', 'b.jpg'].map((name) => new File(['x'], name, { type: 'image/jpeg' })),
      },
    });

    await waitFor(() => {
      expect(screen.getByText(countText(PHOTO_MAX))).not.toBeNull();
    });
    expect(upload).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Add photo' }).hasAttribute('disabled')).toBe(true);
  });

  it('#728 TC3 shows a stored id that is not a UUID as a failed photo that can be retried', async () => {
    const seen = vi.fn();
    const badId: GatePhotoUpload = async (file) => ({
      ok: true,
      photo: { id: 'not-a-uuid', name: file.name },
    });
    const { container } = render(createElement(Harness, { uploadPhoto: badId, seen }));
    fireEvent.change(fileInput(container), {
      target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] },
    });

    await screen.findByRole('button', { name: /^Retry/ });
    expect(seen).not.toHaveBeenCalled();
  });

  it('#728 TC3 refuses a photo whose id is already attached', async () => {
    const seen = vi.fn();
    const initial = storedPhotos(1);
    const sameId: GatePhotoUpload = async (file) => ({
      ok: true,
      photo: { id: photoId(1), name: file.name },
    });
    const { container } = render(createElement(Harness, { initial, uploadPhoto: sameId, seen }));
    fireEvent.change(fileInput(container), {
      target: { files: [new File(['x'], 'again.jpg', { type: 'image/jpeg' })] },
    });

    await screen.findByRole('button', { name: /^Retry/ });
    expect(seen).not.toHaveBeenCalled();
  });

  it('#728 TC5 turns the add button off and describes it by its reason without an upload', () => {
    render(createElement(Harness, {}));
    const add = screen.getByRole('button', { name: 'Add photos (seal, vehicle)' });
    expect(add.hasAttribute('disabled')).toBe(true);
    expect(describedBy(add)).toBe('Photos cannot be added yet: no photo storage is connected.');
  });

  it.each(['light', 'dark'] as const)('#728 TC7 has no axe violations in %s', async (scheme) => {
    const withUpload = render(createElement(Harness, { uploadPhoto: numberedUpload(), scheme }));
    const kitResults = await axe.run(withUpload.container, { resultTypes: ['violations'] });
    expect(kitResults.violations).toEqual([]);
    withUpload.unmount();
    const without = render(createElement(Harness, { scheme }));
    const results = await axe.run(without.container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
