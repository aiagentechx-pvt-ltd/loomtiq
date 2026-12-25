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
import { SignedIn } from '../signed-in';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

const counter = { currentUserId: receivingSamplePeople.counter.id };
const answerLostText = 'The result is not known. Press again: sending it again is safe.';

/** Keeps every flag it is given, and can lose or refuse the answer to the next one. */
class FlagRecordingApi extends MemoryPurchasingApi {
  readonly flags: FlagPackageIssueInput[] = [];
  nextAnswer: 'given' | 'lost' | 'refused' = 'given';
  /** Holds each answer back until it settles. */
  answerWaitsFor: Promise<void> = Promise.resolve();
  receiptReadFails = false;

  override async flagPackageIssue(
    command: FlagPackageIssueInput,
  ): Promise<PackageIssueWriteResult> {
    this.flags.push(command);
    const answer = this.nextAnswer;
    this.nextAnswer = 'given';
    await this.answerWaitsFor;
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

function renderReceiving(api: MemoryPurchasingApi) {
  cleanup();
  render(
    <SignedIn>
      <ReceivingScreen
        api={api}
        expectedReceiptId={receivingSampleIds.expectedReceipt}
        defaultLocationId={receivingSampleIds.location}
        locations={receivingSampleLocations}
        reasonOptions={receivingSampleReasons}
        canApprove={false}
        onConfirmed={vi.fn()}
      />
    </SignedIn>,
  );
}

async function openDraftScreen(api: MemoryPurchasingApi) {
  renderReceiving(api);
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
        'The issue is saved, but this page could not show it yet. Save the draft to see it.',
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

  it('#1751 TC1 shows the issues of a draft that is opened again, and only shows them once it is confirmed', async () => {
    const api = new FlagRecordingApi(counter);
    await openDraftScreen(api);
    await sendFrom(await fillFlag('PKG-000002', photosNamed('side.png', 'top.png')));
    await screen.findByText('2 photos');

    renderReceiving(api);
    expect(await screen.findByText('2 photos')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Review & confirm GRN' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Confirm GRN' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Back to receiving' }));

    expect(await screen.findByText('2 photos')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Flag issue on/ })).not.toBeInTheDocument();
  });

  it('#1751 TC2 offers a lost flag again when the receipt is opened again', async () => {
    const api = new FlagRecordingApi(counter);
    await openDraftScreen(api);
    api.nextAnswer = 'lost';
    const dialog = await fillFlag('PKG-000002');
    await sendFrom(dialog);
    await within(dialog).findByText(answerLostText);

    renderReceiving(api);
    await userEvent.click(await screen.findByRole('button', { name: 'Send it again' }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Send it again' })).not.toBeInTheDocument();
    });
    const [lost, repeated] = api.flags;
    expect(repeated).toEqual(lost);
    expect(screen.getAllByText('Torn')).toHaveLength(1);
  });

  it('#1751 TC2 keeps the review closed until a lost flag is sent again', async () => {
    const api = new FlagRecordingApi(counter);
    await openDraftScreen(api);
    api.nextAnswer = 'lost';
    const dialog = await fillFlag('PKG-000002');
    await sendFrom(dialog);
    await within(dialog).findByText(answerLostText);
    expect(
      screen.getByRole('button', { name: 'Review & confirm GRN', hidden: true }),
    ).toBeDisabled();

    await sendFrom(dialog);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Review & confirm GRN' })).toBeEnabled();
    });
  });

  it('#1751 keeps the dialog of a flag open while its answer is on the way', async () => {
    let giveAnswer = () => {};
    const api = new FlagRecordingApi(counter);
    await openDraftScreen(api);
    api.answerWaitsFor = new Promise<void>((resolve) => {
      giveAnswer = resolve;
    });
    const dialog = await fillFlag('PKG-000002');
    await sendFrom(dialog);

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    giveAnswer();

    await waitFor(() => {
      expect(rowOf('PKG-000002')).toHaveTextContent('Torn');
    });
  });

  it('#1751 a package can still be weighed when the issue reasons cannot be read', async () => {
    const api = new MemoryPurchasingApi(counter);
    vi.spyOn(api, 'packageIssueReasons').mockRejectedValue(new Error('offline'));
    await openDraftScreen(api);

    expect(screen.getByRole('textbox', { name: 'Gross weight of PKG-000004' })).toBeEnabled();
    expect(flagButton('PKG-000002')).toBeDisabled();
    expect(flagButton('PKG-000002')).toHaveAccessibleDescription(
      'The package issue reasons could not be loaded, so a package cannot be flagged now.',
    );
  });
});
