import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import {
  FILE_UPLOAD_MAX_BYTES,
  packageIssueErrors,
  packageIssueLimits,
  type GoodsReceiptDetail,
} from '@loomtiq/contracts';
import { translate } from '@loomtiq/i18n';
import {
  answer,
  bodyOf,
  held,
  networkFailure,
  postsTo,
  readsOf,
  reply,
  scanCode,
  type Call,
} from '../testing/field-app-frame';
import { photoCamera, resetPhotoCamera } from '../testing/device-mock';
import {
  FLAG_PATH,
  OTHER_RECEIPT_ID,
  RECEIPT_ID,
  fileIdOf,
  packagesOf,
  press,
  receiptOf,
  receiptReply,
  renderReceive,
  runningUnloading,
  serverAnswers,
  stateOf,
  type Server,
} from './receive-test-kit';

const DOCK_CAMERA = 'dock camera';
jest.mock('@loomtiq/mobile-kit/device', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    ...jest.requireActual<typeof import('../testing/device-mock')>('../testing/device-mock'),
    BarcodeCamera: () => createElement(Text, null, 'dock camera'),
  };
});

beforeEach(resetPhotoCamera);

const FIRST_PACKAGE_ID = packagesOf().rows[0]?.packageId ?? '';
const WET = 'Wet package';
const ISSUE_ID = '0190a3c4-0000-7000-8000-0000000d0001';
const photo = (number: number) => translate('floor.receive.flag.photo', { number });
const photoFailed = (number: number) => translate('floor.receive.flag.photoFailed', { number });
const flagOn = (code: string) => translate('floor.receive.flag.about', { code });

const flagged = () =>
  reply({
    commandId: '0190a3c4-0000-7000-8000-000000000001',
    goodsReceiptId: RECEIPT_ID,
    packageId: FIRST_PACKAGE_ID,
    issueId: ISSUE_ID,
  });

const issueWithPhotos = (photoFileIds: string[]): GoodsReceiptDetail['packageIssues'][number] => ({
  issueId: ISSUE_ID,
  packageId: FIRST_PACKAGE_ID,
  packageCode: 'R-0001',
  packageLabel: 'SUP-0001',
  reason: { code: 'wet', label: WET },
  photoFileIds,
  flaggedAt: '2026-12-21T09:10:00.000Z',
  flaggedBy: { id: '0190a3c4-0000-7000-8000-0000000b0002', name: 'Ravi' },
});

/** Opens the screen and starts a flag on package R-0001. */
async function startFlag(server: Partial<Server> = {}) {
  const calls = serverAnswers({
    receipts: [receiptReply(runningUnloading)],
    posts: [flagged],
    ...server,
  });
  const view = await renderReceive();
  await screen.findByText('74 / 120');
  await scanCode('R-0001');
  await waitFor(() =>
    expect(stateOf('floor.receive.flagIssue')).toMatchObject({ disabled: false }),
  );
  await press('floor.receive.flagIssue');
  await fireEvent.press(await screen.findByRole('button', { name: WET }));
  return { ...view, calls };
}

async function takePhoto() {
  await press('floor.receive.flag.photoAdd');
  await press('floor.receive.flag.photoTake');
}

const flagBodies = (calls: Call[]) =>
  postsTo(calls)
    .filter((call) => call.url.endsWith(FLAG_PATH))
    .map(bodyOf);
/** The uploads that were started: one ticket each. */
const ticketsIn = (calls: Call[]) =>
  postsTo(calls).filter((call) => call.url.endsWith('/v1/files/uploads'));

describe('#1781 photos with a flag', () => {
  it('#1781 TC1 sends the photos with the flag', async () => {
    const { calls } = await startFlag({
      receipts: [
        receiptReply(runningUnloading),
        () =>
          reply({
            ...receiptOf(runningUnloading),
            packageIssues: [issueWithPhotos([fileIdOf(1), fileIdOf(2)])],
          }),
      ],
    });
    await takePhoto();
    await takePhoto();
    expect(screen.getByText(photo(2))).toBeTruthy();
    await press('floor.receive.flag.send');

    expect(
      await screen.findByText(translate('floor.receive.flag.photoCount', { count: 2 })),
    ).toBeTruthy();
    expect(flagBodies(calls)).toMatchObject([
      { packageId: FIRST_PACKAGE_ID, reasonCode: 'wet', photoFileIds: [fileIdOf(1), fileIdOf(2)] },
    ]);
    expect(readsOf(calls, '/content')).toHaveLength(2);
    expect(screen.queryByText(photo(1))).toBeNull();
  });

  it('#1781 TC2 flags without a camera', async () => {
    photoCamera.allowed = false;
    const { calls } = await startFlag();
    await press('floor.receive.flag.photoAdd');
    expect(await screen.findByText(translate('floor.receive.flag.photoRefused'))).toBeTruthy();
    await press('floor.receive.flag.send');
    await waitFor(() => expect(flagBodies(calls)).toMatchObject([{ photoFileIds: [] }]));
  });

  it('#1781 TC3 keeps the flag when a photo fails', async () => {
    const stored = { name: 'photo.jpg', size: 3, contentType: 'image/jpeg' };
    const { calls } = await startFlag({
      completes: [
        () => reply({ ...stored, attachmentId: fileIdOf(1) }),
        networkFailure,
        () => reply({ ...stored, attachmentId: fileIdOf(2) }),
      ],
    });
    await takePhoto();
    await takePhoto();
    await press('floor.receive.flag.send');

    expect(await screen.findByText(photoFailed(2))).toBeTruthy();
    expect(flagBodies(calls)).toEqual([]);
    expect(screen.getByText(flagOn('R-0001'))).toBeTruthy();
    expect(screen.getByText(WET)).toBeTruthy();
    expect(screen.getByText(photo(1))).toBeTruthy();
    expect(screen.getByText(photo(2))).toBeTruthy();

    await press('floor.receive.flag.send');
    await waitFor(() =>
      expect(flagBodies(calls)).toMatchObject([{ photoFileIds: [fileIdOf(1), fileIdOf(2)] }]),
    );
    // Each photo was uploaded once: the second send finished what the first one started.
    expect(ticketsIn(calls)).toHaveLength(2);
  });

  it('#1781 TC3 a photo that fails can be removed, and the flag goes without it', async () => {
    const { calls } = await startFlag({ completes: [networkFailure] });
    await takePhoto();
    await press('floor.receive.flag.send');
    await screen.findByText(photoFailed(1));
    await fireEvent.press(screen.getByRole('button', { name: photo(1) }));
    expect(screen.queryByText(photoFailed(1))).toBeNull();
    await press('floor.receive.flag.send');
    await waitFor(() => expect(flagBodies(calls)).toMatchObject([{ photoFileIds: [] }]));
  });

  it('#1781 TC3 a photo above the size limit asks for another one', async () => {
    const tooLarge = FILE_UPLOAD_MAX_BYTES + 1;
    photoCamera.takePhoto = () =>
      Promise.resolve({
        uri: 'file:///cache/large.jpg',
        name: 'large.jpg',
        contentType: 'image/jpeg',
        bytes: new Uint8Array(tooLarge),
      });
    const { calls } = await startFlag();
    await takePhoto();
    await press('floor.receive.flag.send');
    expect(
      await screen.findByText(translate('floor.receive.flag.photoTooLarge', { number: 1 })),
    ).toBeTruthy();
    expect(ticketsIn(calls)).toEqual([]);
  });

  it('#1781 TC3 a sign-in that ended is not called a fault of the photo', async () => {
    await startFlag({ completes: [() => answer(401, { code: 'unauthorized', message: 'No.' })] });
    await takePhoto();
    await press('floor.receive.flag.send');
    expect(await screen.findByText(translate('floor.receive.action.signedOut'))).toBeTruthy();
    expect(screen.queryByText(photoFailed(1))).toBeNull();
    expect(screen.getByText(photo(1))).toBeTruthy();
  });

  it('#1781 a refused flag keeps its reason and photos, and does not upload them again', async () => {
    const { code, message } = packageIssueErrors.reasonUnknown;
    const { calls } = await startFlag({
      posts: [networkFailure, () => answer(422, { code, message }), flagged],
    });
    await takePhoto();
    await press('floor.receive.flag.send');
    // With no answer only the same flag can be sent, so the started one is not on show.
    await screen.findByText(translate('floor.receive.record.unknown'));
    expect(screen.queryByText(photo(1))).toBeNull();
    await press('floor.receive.flag.sendAgain');
    await screen.findByText(message);
    expect(await screen.findByText(photo(1))).toBeTruthy();
    await waitFor(() =>
      expect(stateOf('floor.receive.flag.send')).toMatchObject({ disabled: false }),
    );
    await press('floor.receive.flag.send');
    await waitFor(() => expect(flagBodies(calls)).toHaveLength(3));
    expect(ticketsIn(calls)).toHaveLength(1);
    const [first, second, third] = flagBodies(calls);
    expect(second).toEqual(first);
    expect(third?.['commandId']).not.toBe(first?.['commandId']);
  });

  it('#1781 a scan leaves a started flag and its open camera on their own package', async () => {
    const { calls } = await startFlag();
    await press('floor.receive.flag.photoAdd');
    await scanCode('R-0002');
    await press('floor.receive.flag.photoTake');
    expect(await screen.findByText(flagOn('R-0001'))).toBeTruthy();
    expect(stateOf('floor.receive.flagIssue')).toMatchObject({ disabled: true });
    await press('floor.receive.flag.send');
    await waitFor(() =>
      expect(flagBodies(calls)).toMatchObject([
        { packageId: FIRST_PACKAGE_ID, photoFileIds: [fileIdOf(1)] },
      ]),
    );
  });

  it('#1781 a flag given up leaves no photo for the next one', async () => {
    const { calls } = await startFlag();
    await takePhoto();
    await press('floor.receive.flag.keep');
    await press('floor.receive.flagIssue');
    await fireEvent.press(await screen.findByRole('button', { name: WET }));
    expect(screen.queryByText(photo(1))).toBeNull();
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([]);
  });

  it('#1781 a flag takes five photos and no more', async () => {
    await startFlag();
    for (let taken = 0; taken < packageIssueLimits.photosPerIssueMax; taken += 1) {
      await takePhoto();
    }
    expect(screen.getByText(photo(packageIssueLimits.photosPerIssueMax))).toBeTruthy();
    expect(stateOf('floor.receive.flag.photoAdd')).toMatchObject({ disabled: true });
  });

  it('#1781 a photo the device could not take is said, and can be tried again', async () => {
    const works = photoCamera.takePhoto;
    photoCamera.takePhoto = () => Promise.reject(new Error('The camera is busy.'));
    await startFlag();
    await takePhoto();
    expect(await screen.findByText(translate('floor.receive.flag.photoNotTaken'))).toBeTruthy();
    photoCamera.takePhoto = works;
    await press('floor.receive.flag.photoTake');
    expect(await screen.findByText(photo(1))).toBeTruthy();
  });

  it('#1781 a flag whose worker left while the photos went up is not sent', async () => {
    const upload = held();
    const { calls, showReceipt } = await startFlag({ completes: [upload.answer] });
    await takePhoto();
    await press('floor.receive.flag.send');
    expect(await screen.findByText(translate('floor.receive.flag.sending'))).toBeTruthy();
    await showReceipt(OTHER_RECEIPT_ID);
    await act(async () => {
      upload.release(
        reply({
          attachmentId: fileIdOf(1),
          name: 'photo.jpg',
          size: 3,
          contentType: 'image/jpeg',
        }),
      );
      await Promise.resolve();
    });
    expect(flagBodies(calls)).toEqual([]);
  });

  it('#1781 the scan dock gives up its camera while a photo is taken', async () => {
    await startFlag();
    await fireEvent.press(screen.getByText(translate('floor.dock.mode.camera')));
    expect(screen.getByText(DOCK_CAMERA)).toBeTruthy();
    await press('floor.receive.flag.photoAdd');
    expect(screen.queryByText(DOCK_CAMERA)).toBeNull();
    await press('floor.receive.flag.photoClose');
    expect(screen.getByText(DOCK_CAMERA)).toBeTruthy();
  });
});
