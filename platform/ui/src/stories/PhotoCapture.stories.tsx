import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { PhotoCapture } from '../files/photo-capture';
import type { UploadFileResult } from '../files/upload-file';

type Stored = { attachmentId: string; name: string; sizeBytes: number };

function delay(ms: number) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function mockUpload(file: File, fail: boolean): Promise<UploadFileResult> {
  await delay(800);
  if (fail) {
    return { ok: false, step: 'bytes', body: null };
  }
  return {
    ok: true,
    body: { attachmentId: `att-${file.name}`, name: file.name },
  };
}

function storedFromUpload(body: unknown, file: File): Stored {
  if (typeof body !== 'object' || body === null) {
    return { attachmentId: file.name, name: file.name, sizeBytes: file.size };
  }
  const attachmentId =
    'attachmentId' in body && typeof body.attachmentId === 'string' ? body.attachmentId : file.name;
  const name = 'name' in body && typeof body.name === 'string' ? body.name : file.name;
  return { attachmentId, name, sizeBytes: file.size };
}

function PhotoCaptureDemo({
  minCount,
  maxCount,
  initial = [],
  failNextUpload = false,
}: {
  minCount: number;
  maxCount: number;
  initial?: readonly Stored[];
  failNextUpload?: boolean;
}) {
  const [value, setValue] = useState<readonly Stored[]>(initial);
  const [failOnce, setFailOnce] = useState(failNextUpload);

  const upload = async (file: File) => {
    const shouldFail = failOnce;
    if (failOnce) {
      setFailOnce(false);
    }
    return mockUpload(file, shouldFail);
  };

  return (
    <PhotoCapture
      value={value}
      onChange={setValue}
      minCount={minCount}
      maxCount={maxCount}
      upload={upload}
      toStored={storedFromUpload}
      storedMeta={(item) => ({ name: item.name, sizeBytes: item.sizeBytes })}
    />
  );
}

const meta = {
  title: 'PhotoCapture',
  component: PhotoCaptureDemo,
} satisfies Meta<typeof PhotoCaptureDemo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  args: { minCount: 2, maxCount: 2 },
};

export const OneStored: Story = {
  args: {
    minCount: 2,
    maxCount: 2,
    initial: [{ attachmentId: 'att-1', name: 'seal.jpg', sizeBytes: 184_320 }],
  },
};

export const MinRequired: Story = {
  args: { minCount: 2, maxCount: 4 },
};

export const FailedRow: Story = {
  args: { minCount: 0, maxCount: 3, failNextUpload: true },
};
