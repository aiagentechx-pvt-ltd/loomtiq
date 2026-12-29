import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import type { UploadFileResult } from './upload-file';
import { PhotoCapture, type PhotoCaptureProps } from './photo-capture';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

type Stored = { id: string; name: string; sizeBytes: number };

const storedBody = { attachmentId: 'a-1' };

function StatefulPhotoCapture({
  initial = [],
  minCount = 1,
  maxCount = 3,
  disabled = false,
  upload,
  onUnstoredChange,
}: {
  initial?: readonly Stored[];
  minCount?: number;
  maxCount?: number;
  disabled?: boolean;
  upload: (file: File) => Promise<UploadFileResult>;
  onUnstoredChange?: PhotoCaptureProps<Stored>['onUnstoredChange'];
}) {
  const [value, setValue] = useState<readonly Stored[]>(initial);

  return (
    <UiKitProvider colorScheme="light">
      <PhotoCapture
        value={value}
        onChange={setValue}
        minCount={minCount}
        maxCount={maxCount}
        disabled={disabled}
        upload={upload}
        onUnstoredChange={onUnstoredChange}
        toStored={(_body, file) => ({
          id: file.name,
          name: file.name,
          sizeBytes: file.size,
        })}
        storedMeta={(item) => ({ name: item.name, sizeBytes: item.sizeBytes })}
      />
    </UiKitProvider>
  );
}

function fileInput(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector('input[type="file"]');
  if (!(input instanceof HTMLInputElement)) {
    throw new Error('Photo capture is missing its file input');
  }
  return input;
}

function pickFile(input: HTMLElement, file: File) {
  fireEvent.change(input, { target: { files: [file] } });
}

function thumbIn(row: HTMLElement): HTMLImageElement | undefined {
  const image = row.querySelector('img.lq-photo-capture-thumb');
  if (image === null) {
    return undefined;
  }
  if (!(image instanceof HTMLImageElement)) {
    throw new Error('Photo thumb is not an image');
  }
  return image;
}

describe('PhotoCapture', () => {
  it('#548 TC1 picks a photo, shows Uploading… without a progress bar and a stored size, then remove before saving', async () => {
    let resolveUpload: ((result: UploadFileResult) => void) | undefined;
    const upload = vi.fn(
      () =>
        new Promise<UploadFileResult>((resolve) => {
          resolveUpload = resolve;
        }),
    );

    const { container, unmount } = render(<StatefulPhotoCapture upload={upload} />);

    const file = new File([new Uint8Array(2048)], 'gate.jpg', { type: 'image/jpeg' });
    pickFile(fileInput(container), file);

    expect(screen.getByText('Uploading…')).toBeInTheDocument();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(container.querySelector('.lq-photo-capture-thumb')).toBeTruthy();
    if (!resolveUpload) {
      throw new Error('upload did not start');
    }

    resolveUpload({ ok: true, body: storedBody });
    await waitFor(() => expect(screen.getByText('2.0 KB')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Remove gate.jpg' }));
    expect(screen.queryByText('gate.jpg')).toBeNull();
    expect(screen.getByText('0 of 3')).toBeInTheDocument();
    unmount();
  });

  it('#548 TC2 shows the count and the minimum required as catalogue text', () => {
    render(
      <StatefulPhotoCapture
        initial={[{ id: 'a-0', name: 'one.jpg', sizeBytes: 100 }]}
        minCount={2}
        maxCount={4}
        upload={vi.fn()}
      />,
    );

    expect(screen.getByText('1 of 4')).toBeInTheDocument();
    expect(screen.getByText('At least 2 required')).toBeInTheDocument();
  });

  it('#548 TC3 keeps other uploads when one fails and offers Retry', async () => {
    const upload = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, body: storedBody })
      .mockResolvedValueOnce({ ok: false, step: 'bytes', body: null });

    const { container } = render(
      <StatefulPhotoCapture upload={upload} minCount={0} maxCount={3} />,
    );
    pickFile(fileInput(container), new File(['a'], 'first.jpg', { type: 'image/jpeg' }));
    pickFile(fileInput(container), new File(['b'], 'second.jpg', { type: 'image/jpeg' }));

    await waitFor(() => expect(screen.getByText('first.jpg')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Did not upload'));

    const list = screen.getByRole('list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);

    upload.mockResolvedValueOnce({ ok: true, body: storedBody });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(screen.getByText('second.jpg')).toBeInTheDocument();
  });

  it('#548 TC1 removes a photo while its upload is still pending and leaves the stored list unchanged', async () => {
    let resolveUpload: ((result: UploadFileResult) => void) | undefined;
    const upload = vi.fn(
      () =>
        new Promise<UploadFileResult>((resolve) => {
          resolveUpload = resolve;
        }),
    );

    const { container } = render(
      <StatefulPhotoCapture upload={upload} minCount={0} maxCount={1} />,
    );
    pickFile(fileInput(container), new File(['g'], 'gate.jpg', { type: 'image/jpeg' }));

    expect(screen.getByText('Uploading…')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove gate.jpg' }));
    expect(screen.getByText('0 of 1')).toBeInTheDocument();
    expect(screen.queryByText('gate.jpg')).toBeNull();

    const finishUpload = resolveUpload;
    if (!finishUpload) {
      throw new Error('upload did not start');
    }
    await act(async () => {
      finishUpload({ ok: true, body: storedBody });
    });

    expect(screen.queryByText('gate.jpg')).toBeNull();
    expect(screen.getByText('0 of 1')).toBeInTheDocument();
  });

  it('#548 TC1 paints the new thumb on the uploaded row when a photo is already stored', async () => {
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      if (!(blob instanceof File)) {
        throw new Error('createObjectURL expected a file');
      }
      return `blob:${blob.name}`;
    });
    const revokeObjectUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const upload = vi.fn().mockResolvedValue({ ok: true, body: storedBody });

    const { container } = render(
      <StatefulPhotoCapture
        initial={[{ id: 'seal', name: 'seal.jpg', sizeBytes: 100 }]}
        upload={upload}
        minCount={0}
        maxCount={3}
      />,
    );
    pickFile(fileInput(container), new File(['g'], 'gate.jpg', { type: 'image/jpeg' }));

    await waitFor(() => expect(screen.queryByText('Uploading…')).toBeNull());

    const rows = within(screen.getByRole('list')).getAllByRole('listitem');
    const sealRow = rows[0];
    const gateRow = rows[1];
    if (!sealRow || !gateRow) {
      throw new Error('expected the stored photo and the uploaded photo');
    }
    expect(within(sealRow).getByText('seal.jpg')).toBeInTheDocument();
    expect(thumbIn(sealRow)).toBeUndefined();
    const gateThumb = thumbIn(gateRow);
    if (!gateThumb) {
      throw new Error('uploaded photo has no thumb');
    }
    expect(gateThumb.getAttribute('src')).toBe('blob:gate.jpg');

    fireEvent.click(screen.getByRole('button', { name: 'Remove seal.jpg' }));
    expect(revokeObjectUrl).not.toHaveBeenCalledWith('blob:gate.jpg');
    const remaining = within(screen.getByRole('list')).getAllByRole('listitem');
    const onlyRow = remaining[0];
    if (!onlyRow) {
      throw new Error('expected the uploaded photo to remain');
    }
    expect(thumbIn(onlyRow)?.getAttribute('src')).toBe('blob:gate.jpg');
  });

  it('#548 TC3 shows the alert and Retry when the upload is rejected', async () => {
    const upload = vi.fn().mockRejectedValue(new Error('offline'));
    const { container } = render(
      <StatefulPhotoCapture upload={upload} minCount={0} maxCount={3} />,
    );
    pickFile(fileInput(container), new File(['a'], 'gate.jpg', { type: 'image/jpeg' }));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Did not upload'));
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByText('Uploading…')).toBeNull();
  });

  it('#548 TC3 shows no Retry on a failed row while the control is disabled', async () => {
    const upload = vi.fn().mockResolvedValue({ ok: false, step: 'bytes', body: null });
    const { container, rerender } = render(
      <StatefulPhotoCapture upload={upload} minCount={0} maxCount={3} />,
    );
    pickFile(fileInput(container), new File(['b'], 'second.jpg', { type: 'image/jpeg' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument());

    rerender(<StatefulPhotoCapture upload={upload} minCount={0} maxCount={3} disabled />);

    expect(screen.getByRole('alert')).toHaveTextContent('Did not upload');
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('#2077 TC3 reports how many photos are uploading and how many failed, until none is left', async () => {
    const onUnstoredChange = vi.fn();
    const upload = vi.fn().mockResolvedValue({ ok: false, step: 'bytes', body: null });
    const { container } = render(
      <StatefulPhotoCapture upload={upload} onUnstoredChange={onUnstoredChange} />,
    );
    pickFile(fileInput(container), new File(['a'], 'gate.jpg', { type: 'image/jpeg' }));
    expect(onUnstoredChange).toHaveBeenLastCalledWith({ uploading: 1, failed: 0 });
    await waitFor(() =>
      expect(onUnstoredChange).toHaveBeenLastCalledWith({ uploading: 0, failed: 1 }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove gate.jpg' }));
    expect(onUnstoredChange).toHaveBeenLastCalledWith({ uploading: 0, failed: 0 });
  });
});

describe('PhotoCapture accessibility (#768)', () => {
  it.each(['light', 'dark'] as const)(
    '#768 TC1 has no axe violations in %s, the hidden file input included',
    async (scheme) => {
      const { container } = render(
        <UiKitProvider colorScheme={scheme}>
          <PhotoCapture
            value={[]}
            onChange={() => undefined}
            minCount={1}
            maxCount={3}
            upload={async () => ({ ok: true, body: storedBody })}
            toStored={(_body, file) => ({ id: file.name, name: file.name, sizeBytes: file.size })}
            storedMeta={(item: Stored) => ({ name: item.name, sizeBytes: item.sizeBytes })}
          />
        </UiKitProvider>,
      );
      const results = await axe.run(container, { resultTypes: ['violations'] });
      expect(results.violations).toEqual([]);
    },
  );
});
