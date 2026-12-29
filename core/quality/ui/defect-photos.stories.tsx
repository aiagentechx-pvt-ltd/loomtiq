import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent } from 'storybook/test';
import { qualityLimits } from '@loomtiq/contracts';
import { SectionCard, Stack } from '@loomtiq/ui/form';
import { DefectPhotoLinks } from './defect-photo-links';
import { DefectPhotos, type DefectPhoto, type DefectPhotosProps } from './defect-photos';
import { MemoryPhotos } from './memory-photos';

const unitId = '0199b2a0-7c31-7abc-8def-0a0000000001';
const lineId = '0199b2a0-7c31-7abc-8def-0b0000000001';
const photoFileIds = [
  '0199b2a0-7c31-7abc-8def-0d0000000001',
  '0199b2a0-7c31-7abc-8def-0d0000000002',
];

const TOO_LARGE = { code: 'FILE-SIZE', message: 'The file is larger than 10 MB.' };

/** A photo called `large.jpg` is refused, as the server refuses one over its size limit. */
const memoryPhotos = new MemoryPhotos();
const storeSmallPhotos: DefectPhotosProps['uploadPhoto'] = (file) =>
  Promise.resolve(
    file.name === 'large.jpg' ? { ok: false, failure: TOO_LARGE } : memoryPhotos.store(file),
  );

function PhotosOfADefect(props: Pick<DefectPhotosProps, 'uploadPhoto' | 'disabled'>) {
  const [photos, setPhotos] = useState<readonly DefectPhoto[]>([]);
  return (
    <SectionCard title="Hole">
      <Stack>
        <DefectPhotos {...props} photos={photos} onChange={setPhotos} />
        <DefectPhotoLinks
          inspectionUnitId={unitId}
          line={{ lineId, photoFileIds }}
          defectLabel="Hole"
        />
      </Stack>
    </SectionCard>
  );
}

const meta = {
  title: 'Quality/Defect photos',
  component: PhotosOfADefect,
  args: { uploadPhoto: storeSmallPhotos },
} satisfies Meta<typeof PhotosOfADefect>;
export default meta;
type Story = StoryObj<typeof meta>;

/** One blue-grey pixel, so that each row has a picture to show. */
const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPoX7EfAAPAAfdBlZR2AAAAAElFTkSuQmCC';

async function pick(canvasElement: HTMLElement, names: readonly string[]) {
  const input = canvasElement.querySelector<HTMLInputElement>('input[type="file"]');
  if (input === null) throw new Error('The photo control has no file input.');
  const pixel = Uint8Array.from(atob(PIXEL), (character) => character.charCodeAt(0));
  const files = names.map((name) => new File([pixel], name, { type: 'image/png' }));
  await userEvent.upload(input, files);
}

/** No photo yet; a recorded defect lists its saved photos as links. */
export const Empty: Story = {};

/** One photo is stored and one was refused: its row offers Retry, and the reason is shown. */
export const OneRefused: Story = {
  play: ({ canvasElement }) => pick(canvasElement, ['hole.jpg', 'large.jpg']),
};

/** Five photos: nothing more can be added, and the words say so. */
export const Full: Story = {
  play: ({ canvasElement }) =>
    pick(
      canvasElement,
      Array.from({ length: qualityLimits.defectPhotosMax }, (_, index) => `hole-${index + 1}.jpg`),
    ),
};

/** The port cannot store a photo. */
export const NoUpload: Story = { args: { uploadPhoto: undefined } };
