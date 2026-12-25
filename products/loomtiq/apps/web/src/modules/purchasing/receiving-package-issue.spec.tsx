import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  packageIssueErrors,
  purchasingLimits,
  type FlagPackageIssueInput,
  type GoodsReceiptDetail,
} from '@loomtiq/contracts';
import {
  createPurchasingReceivingSample,
  MemoryPurchasingApi,
  ReceivingScreen,
  receivingSampleIds,
  receivingSampleLocations,
  receivingSamplePeople,
  receivingSampleReasons,
  type PackageIssueWriteResult,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
});

const counter = { currentUserId: receivingSamplePeople.counter.id };
const answerLostText = 'The result is not known. Press again: sending it again is safe.';

/** Keeps every flag it is given, and can lose or refuse the answer to the next one. */
class FlagRecordingApi extends MemoryPurchasingApi {
  readonly flags: FlagPackageIssueInput[] = [];
  nextAnswer: 'given' | 'lost' | 'refused' = 'given';
  receiptReadFails = false;

  override async flagPackageIssue(
    command: FlagPackageIssueInput,
  ): Promise<PackageIssueWriteResult> {
    this.flags.push(command);
    const answer = this.nextAnswer;
    this.nextAnswer = 'given';
    if (answer === 'refused') {
      return { ok: false, failure: { ...packageIssueErrors.reasonUnknown } };
    }
    const saved = await super.flagPackageIssue(command);
    if (answer === 'lost') throw new Error('The network dropped.');
    return saved;
  }

  override goodsReceipt(id: string): Promise<GoodsReceiptDetail | null> {
    return this.receiptReadFails
      ? Promise.reject(new Error('The network dropped.'))
      : super.goodsReceipt(id);
  }
}

async function openDraftScreen(api: MemoryPurchasingApi) {
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <ReceivingScreen
        api={api}
        expectedReceiptId={receivingSampleIds.expectedReceipt}
        defaultLocationId={receivingSampleIds.location}
        locations={receivingSampleLocations}
        reasonOptions={receivingSampleReasons}
        canApprove={false}
        onConfirmed={vi.fn()}
      />
    </UiKitProvider>,
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Save draft' }));
  await screen.findByRole('table', { name: 'Packages' });
}

const rowOf = (code: string) => screen.getByRole('row', { name: new RegExp(code) });
const flagButton = (code: string) => screen.getByRole('button', { name: `Flag issue on ${code}` });
const photosNamed = (...names: string[]) =>
  names.map((name) => new File([name], name, { type: 'image/png' }));

/** Opens the dialog of a package, and chooses the reason Torn and the photos. */
async function fillFlag(code: string, photos: File[] = []) {
  await userEvent.click(flagButton(code));
  const dialog = await screen.findByRole('dialog');
  await userEvent.click(within(dialog).getByRole('combobox', { name: 'Reason' }));
  await userEvent.click(await screen.findByTitle('Torn'));
  if (photos.length > 0) {
    await userEvent.upload(within(dialog).getByLabelText('Photos of the issue'), photos);
  }
  return dialog;
}

/** The spinner of an earlier press can still be in the button's name. */
const sendFrom = (dialog: HTMLElement) =>
  userEvent.click(within(dialog).getByRole('button', { name: /Flag issue$/ }));

describe('package issues on the receiving screen', () => {
  it('#1751 TC1 shows the reason and the photo count', async () => {
    const api = new FlagRecordingApi(counter);
    await openDraftScreen(api);

    await sendFrom(await fillFlag('PKG-000002', photosNamed('side.png', 'top.png')));

    await waitFor(() => {
      expect(rowOf('PKG-000002')).toHaveTextContent('Torn 2 photos');
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(rowOf('PKG-000003')).not.toHaveTextContent('Torn');
    expect(api.flags).toHaveLength(1);
  });

  it('#1751 TC2 repeats a lost flag with its id', async () => {
    const api = new FlagRecordingApi(counter);
    await openDraftScreen(api);
    api.nextAnswer = 'lost';
    const dialog = await fillFlag('PKG-000002', photosNamed('side.png'));

    await sendFrom(dialog);
    expect(await within(dialog).findByText(answerLostText)).toBeInTheDocument();
    expect(within(dialog).queryByRole('combobox')).not.toBeInTheDocument();
    await sendFrom(dialog);

    await waitFor(() => {
      expect(rowOf('PKG-000002')).toHaveTextContent('Torn 1 photo');
    });
    const [lost, repeated] = api.flags;
    expect(repeated).toEqual(lost);
    expect(screen.getAllByText('Torn')).toHaveLength(1);
  });

  it('#1751 TC2 lets no other package be flagged until the lost flag is sent again', async () => {
    const api = new FlagRecordingApi(counter);
    await openDraftScreen(api);
    api.nextAnswer = 'lost';
    const dialog = await fillFlag('PKG-000002');
    await sendFrom(dialog);
    await within(dialog).findByText(answerLostText);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(flagButton('PKG-000003')).toBeDisabled();
    expect(flagButton('PKG-000002')).toBeEnabled();
    expect(rowOf('PKG-000002')).toHaveTextContent(answerLostText);
  });

  it('#1751 TC3 turns the action off without reasons', async () => {
    const sample = createPurchasingReceivingSample();
    sample.packageIssueReasons = [];
    await openDraftScreen(new MemoryPurchasingApi({ ...counter, sample }));

    expect(flagButton('PKG-000002')).toBeDisabled();
    expect(flagButton('PKG-000002')).toHaveAccessibleDescription(
      'No package issue reasons are set up, so a package cannot be flagged.',
    );
  });

  it('#1751 a refused flag keeps the dialog open with the reason of the refusal', async () => {
    const api = new FlagRecordingApi(counter);
    await openDraftScreen(api);
    api.nextAnswer = 'refused';
    const dialog = await fillFlag('PKG-000002');

    await sendFrom(dialog);

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      packageIssueErrors.reasonUnknown.message,
    );
    expect(within(dialog).getByRole('combobox', { name: 'Reason' })).toBeEnabled();
  });

  it('#1751 says that a saved issue could not be shown when the draft cannot be read again', async () => {
    const api = new FlagRecordingApi(counter);
    await openDraftScreen(api);
    const dialog = await fillFlag('PKG-000002');
    api.receiptReadFails = true;

    await sendFrom(dialog);

    expect(
      await screen.findByText(
        'The issue is saved, but this page could not show it. Reload the page.',
      ),
    ).toBeInTheDocument();
  });

  it('#1751 the photos of an issue count towards the photos of the receipt', async () => {
    const receiptPhotos = purchasingLimits.photosPerReceiptMax - 2;
    await openDraftScreen(new FlagRecordingApi(counter));
    await sendFrom(await fillFlag('PKG-000002', photosNamed('side.png', 'top.png')));
    await screen.findByText('2 photos');

    const names = Array.from({ length: receiptPhotos }, (_, index) => `photo-${index}.png`);
    await userEvent.upload(screen.getByLabelText('Receipt photos'), photosNamed(...names));

    expect(screen.getByLabelText('Receipt photos')).toBeDisabled();
  });
});
