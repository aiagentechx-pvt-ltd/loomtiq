import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGateSample, GateScreen, httpGateApi, MemoryGateApi } from '@loomtiq/gate/ui';
import {
  afterMidnight,
  bodyOf,
  busyGateway,
  cleanUpAndRestoreClock,
  expiredSignIn,
  isLeaveWarned,
  refusalAt,
  startJustBeforeMidnight,
  unknownWords,
  type FetchStub,
} from '../lost-answer-fixtures';
import { SignedIn } from '../signed-in';

beforeEach(startJustBeforeMidnight);
afterEach(cleanUpAndRestoreClock);

const sample = createGateSample();

/** The in-memory reads, with every command sent through the real http client. */
async function openGate(
  fetchImpl: FetchStub,
  { personId, canRecordGateOut = true }: { personId?: string; canRecordGateOut?: boolean } = {},
) {
  cleanup();
  const { recordGateIn, recordGateOut } = httpGateApi(fetchImpl);
  const api = Object.assign(
    new MemoryGateApi({ withSampleVisit: true, choices: [sample.choice] }),
    { recordGateIn, recordGateOut },
  );
  render(
    <SignedIn personId={personId}>
      <GateScreen
        api={api}
        expectedReceiptChoices={[sample.choice]}
        loadWaiting={async () => [sample.waitingStatus]}
        canRecordGateIn
        canRecordGateOut={canRecordGateOut}
      />
    </SignedIn>,
  );
  await screen.findByRole('button', { name: 'TRK-4471' });
}

const vehicle = () => screen.getByRole('textbox', { name: /^Vehicle/ });
const gateInButton = () => screen.getByRole('button', { name: /Gate in$/ });
const onSiteRow = () => {
  const row = screen.getByRole('button', { name: 'TRK-4471' }).closest('tr');
  if (row === null) throw new Error('The vehicle button is not in a table row');
  return within(row);
};
const gateOutButton = () => onSiteRow().getByRole('button', { name: /Gate out$/ });

function fillGateIn() {
  fireEvent.click(screen.getAllByRole('checkbox')[0] ?? document.body);
  fireEvent.change(vehicle(), { target: { value: 'TRK-5000' } });
  fireEvent.change(screen.getByRole('textbox', { name: /^Driver name/ }), {
    target: { value: 'Asha' },
  });
}

async function pressAndRead(button: () => HTMLElement, words: string) {
  await waitFor(() => {
    expect(button()).toBeEnabled();
  });
  fireEvent.click(button());
  expect(await screen.findByText(words)).toBeInTheDocument();
}

describe('a gate command whose answer is lost', () => {
  it.each([
    { name: 'gate-in', fill: fillGateIn, button: gateInButton },
    { name: 'gate-out', fill: () => undefined, button: gateOutButton },
  ])('#975 TC3 $name: a press after midnight sends the same body', async ({ fill, button }) => {
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(busyGateway()));
    await openGate(fetchImpl);
    fill();
    await pressAndRead(button, unknownWords);

    vi.setSystemTime(afterMidnight);
    fireEvent.click(button());

    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    expect(bodyOf(fetchImpl, 0)).toMatchObject({ businessDate: '2026-12-14' });
    expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
  });

  it('#975 TC3 gate-in: the form is locked while the result is not known, and free after a refusal', async () => {
    const reason = 'The vehicle is already on site.';
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(busyGateway())
      .mockResolvedValueOnce(refusalAt('vehicleRef', reason));
    await openGate(fetchImpl);
    fillGateIn();
    await pressAndRead(gateInButton, unknownWords);
    expect(vehicle()).toBeDisabled();
    for (const check of screen.getAllByRole('checkbox')) {
      expect(check).toBeDisabled();
    }

    await pressAndRead(gateInButton, 'The request is not valid.');

    expect(vehicle()).toBeEnabled();
    expect(vehicle()).toHaveValue('TRK-5000');
  });

  it('#975 TC3 gate-out: a refusal and an ended sign-in show at the vehicle', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(expiredSignIn())
      .mockResolvedValueOnce(refusalAt('gateVisitId', 'The vehicle has left.'));
    await openGate(fetchImpl);

    await pressAndRead(gateOutButton, 'Your sign-in has ended. Sign in again, then try again.');
    await pressAndRead(gateOutButton, 'The request is not valid.');

    expect(onSiteRow().getByRole('alert')).toBeInTheDocument();
  });

  it('#975 TC1 gate-in: the same visit is offered with its vehicle to the same person only', async () => {
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(busyGateway()));
    await openGate(fetchImpl);
    fillGateIn();
    await pressAndRead(gateInButton, unknownWords);

    await openGate(fetchImpl, { personId: 'person-2' });
    expect(screen.queryByRole('button', { name: 'Send it again' })).toBeNull();

    await openGate(fetchImpl);
    expect(screen.getByText(/^TRK-5000/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send it again' }));

    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
  });

  it('#975 TC1 gate-out: the same gate-out is offered below its vehicle', async () => {
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(busyGateway()));
    await openGate(fetchImpl);
    await pressAndRead(gateOutButton, unknownWords);

    await openGate(fetchImpl);
    expect(screen.getByText(/^TRK-4471 · /)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send it again' }));

    await waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2));
    expect(bodyOf(fetchImpl, 1)).toEqual(bodyOf(fetchImpl, 0));
  });

  it('#1077 TC2 gate-out: a person who may not record it is offered nothing and may leave the page', async () => {
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(busyGateway()));
    await openGate(fetchImpl);
    await pressAndRead(gateOutButton, unknownWords);
    expect(isLeaveWarned()).toBe(true);

    await openGate(fetchImpl, { canRecordGateOut: false });

    expect(screen.queryByRole('button', { name: 'Send it again' })).toBeNull();
    expect(isLeaveWarned()).toBe(false);
  });

  it.each([
    { name: 'gate-in', fill: fillGateIn, button: gateInButton },
    { name: 'gate-out', fill: () => undefined, button: gateOutButton },
  ])(
    '#1077 TC3 $name: the offer says that the time recorded is the time of the resend',
    async ({ fill, button }) => {
      const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(busyGateway()));
      await openGate(fetchImpl);
      fill();
      await pressAndRead(button, unknownWords);

      await openGate(fetchImpl);

      expect(
        screen.getByText(/the time recorded will be the time you send it again\./),
      ).toBeInTheDocument();
    },
  );
});
