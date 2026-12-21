import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DispositionScreen,
  httpQualityApi,
  MemoryQualityApi,
  readyRequestSample,
} from '@loomtiq/quality/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import {
  bodyOf,
  busyGateway,
  expiredSignIn,
  refusalAt,
  signInUnknownWords,
  unknownWords,
  type FetchStub,
} from '../lost-answer-fixtures';

afterEach(cleanup);

/** The ready request, with the decision sent through the real http client, set to reject the lot. */
async function rejectingScreen(fetchImpl: FetchStub) {
  const api = Object.assign(new MemoryQualityApi(), { decide: httpQualityApi(fetchImpl).decide });
  render(
    <UiKitProvider timeZone="UTC">
      <DispositionScreen
        api={api}
        requestId={readyRequestSample.requestId}
        canDecide
        onDecided={vi.fn()}
      />
    </UiKitProvider>,
  );
  fireEvent.click(await screen.findByRole('radio', { name: 'Reject the lot' }));
  fireEvent.change(reasonBox(), { target: { value: 'Damaged' } });
}

const reasonBox = () => screen.getByRole('textbox', { name: /Reason for rejecting/ });
const rejectButton = () => screen.getByRole('button', { name: /Confirm reject/ });

/** Presses once the last send is over, and waits for this one's words. */
async function pressReject(fetchImpl: FetchStub, words: string) {
  const sentBefore = fetchImpl.mock.calls.length;
  await waitFor(() => expect(rejectButton()).toBeEnabled());
  fireEvent.click(rejectButton());
  await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(sentBefore + 1));
  expect(await screen.findByText(words)).toBeInTheDocument();
}

describe('a quality decision whose answer is lost', () => {
  it('#967 TC4 after a 504 the form is locked and a second press sends the same decision', async () => {
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(busyGateway()));
    await rejectingScreen(fetchImpl);

    await pressReject(fetchImpl, unknownWords);
    expect(reasonBox()).toBeDisabled();
    for (const tile of screen.getAllByRole('radio')) {
      expect(tile).toBeDisabled();
    }
    await pressReject(fetchImpl, unknownWords);

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(bodyOf(fetchImpl, 0)).toMatchObject({ action: 'reject', reason: 'Damaged' });
    expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
  });

  it('#967 TC4 a lost answer, then an ended sign-in, then a press after sign-in send the same decision', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(expiredSignIn())
      .mockResolvedValueOnce(busyGateway());
    await rejectingScreen(fetchImpl);

    await pressReject(fetchImpl, unknownWords);
    await pressReject(fetchImpl, signInUnknownWords);
    expect(reasonBox()).toBeDisabled();
    await pressReject(fetchImpl, unknownWords);

    expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
    expect(bodyOf(fetchImpl, 2)).toEqual(bodyOf(fetchImpl, 0));
  });

  it('#967 TC4 a refused reason shows its message at the reason, unlocks the form and frees the id', async () => {
    const message = 'The reason is too long.';
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(refusalAt('reason', message)));
    await rejectingScreen(fetchImpl);

    await pressReject(fetchImpl, message);
    await waitFor(() => expect(reasonBox()).toHaveAccessibleDescription(message));
    expect(reasonBox()).toBeEnabled();
    await pressReject(fetchImpl, message);

    expect(bodyOf(fetchImpl, 1).commandId).not.toBe(bodyOf(fetchImpl, 0).commandId);
  });

  it('#967 TC4 a refusal about another field shows that sentence, not the general one', async () => {
    const message = 'The request is not waiting for a decision.';
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(refusalAt('requestId', message)));
    await rejectingScreen(fetchImpl);

    await pressReject(fetchImpl, message);

    expect(screen.queryByText('The request is not valid.')).not.toBeInTheDocument();
  });
});
