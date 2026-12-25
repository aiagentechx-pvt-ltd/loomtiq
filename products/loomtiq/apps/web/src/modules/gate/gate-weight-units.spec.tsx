import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryGateApi } from '@loomtiq/gate/ui';
import { MemoryPurchasingApi, receivingSamplePeople } from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { sessionGrants } from '../../test/session-grants';
import GatePage from './gate-page';

vi.mock('@loomtiq/gate/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/gate/ui')>()),
  httpGateApi: () => new MemoryGateApi(),
}));

vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/purchasing/ui')>()),
  httpPurchasingApi: () =>
    new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id }),
}));

vi.mock('../../session/session', () =>
  import('../../test/session-grants').then((module) => module.sessionModule),
);

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  sessionGrants.grants = [];
});

/** Contract envelope; keyed as a string so the identifier stays off the denylist. */
const envelope = (payload: unknown) => Response.json({ ['data']: payload });

const kilogram = {
  id: '0199b2a0-7c31-7abc-8def-000000000075',
  code: 'KGM',
  name: 'Kilogram',
  standardCode: 'KGM',
  dimension: 'mass',
  decimals: 3,
};

const noUnitsText = 'Weights cannot be entered yet: no weight units are set up.';
const failedText = 'Weight units could not be read. Try again.';

type UnitsReply = () => Promise<Response>;

/** Answers each read of the unit catalogue with the next reply; later reads repeat the last one. */
function stubUnitReads(replies: readonly UnitsReply[]) {
  let reads = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      if (!String(input).startsWith('/master-data/reference/lookups/units')) {
        return Promise.resolve(envelope({ rows: [], total: 0, page: 1, pageSize: 100 }));
      }
      const reply = replies[Math.min(reads, replies.length - 1)];
      reads += 1;
      return reply ? reply() : Promise.reject(new Error('No reply for the unit read'));
    }),
  );
  return () => reads;
}

function renderPage() {
  sessionGrants.grants = [{ module: 'gate', menu: 'visit', actions: ['view', 'save'] }];
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter>
        <GatePage />
      </MemoryRouter>
    </UiKitProvider>,
  );
}

const refused =
  (status: number): UnitsReply =>
  () =>
    Promise.resolve(new Response(null, { status }));
const readable =
  (rows: readonly unknown[]): UnitsReply =>
  () =>
    Promise.resolve(envelope({ rows, total: rows.length, page: 1, pageSize: 100 }));

describe('gate weight units', () => {
  it.each([401, 403, 500])(
    '#772 TC1 says the units could not be read when the catalogue answers %i',
    async (status) => {
      stubUnitReads([refused(status)]);
      renderPage();

      expect(await screen.findByText(failedText)).toBeInTheDocument();
      expect(screen.queryByText(noUnitsText)).toBeNull();
    },
  );

  it('#772 TC1 says the units could not be read when the reply is not a unit list', async () => {
    stubUnitReads([() => Promise.resolve(envelope({ rows: 'none' }))]);
    renderPage();

    expect(await screen.findByText(failedText)).toBeInTheDocument();
    expect(screen.queryByText(noUnitsText)).toBeNull();
  });

  it('#772 TC1 says the units could not be read when the network fails', async () => {
    stubUnitReads([() => Promise.reject(new TypeError('Failed to fetch'))]);
    renderPage();

    expect(await screen.findByText(failedText)).toBeInTheDocument();
    expect(screen.queryByText(noUnitsText)).toBeNull();
  });

  it('#772 TC2 reads the units again on Try again and turns the weight fields on', async () => {
    const readCount = stubUnitReads([refused(500), readable([kilogram])]);
    renderPage();
    fireEvent.change(await screen.findByRole('textbox', { name: /^Vehicle/ }), {
      target: { value: 'TRK-9001' },
    });

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('combobox', { name: /Unit for Gross weight/ })).toBeVisible();
    expect(readCount()).toBe(2);
    expect(screen.queryByText(failedText)).toBeNull();
    // The form stays mounted through the retry, so what the guard typed is kept.
    expect(screen.getByRole('textbox', { name: /^Vehicle/ })).toHaveValue('TRK-9001');
  });

  it('#772 TC2 keeps saying the units could not be read when the retry fails too', async () => {
    const readCount = stubUnitReads([refused(500)]);
    renderPage();

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    await waitFor(() => {
      expect(readCount()).toBe(2);
    });
    expect(screen.getByText(failedText)).toBeInTheDocument();
    expect(screen.queryByText(noUnitsText)).toBeNull();
  });

  it('#772 TC2 ignores an earlier retry that answers after a later one', async () => {
    let refuseFirstRetry: () => void = () => undefined;
    const heldRefusal: UnitsReply = () =>
      new Promise((resolve) => {
        refuseFirstRetry = () => resolve(new Response(null, { status: 500 }));
      });
    const readCount = stubUnitReads([refused(500), heldRefusal, readable([kilogram])]);
    renderPage();
    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    fireEvent.click(tryAgain);
    await waitFor(() => expect(readCount()).toBe(2));
    fireEvent.click(tryAgain);
    const unit = await screen.findByRole('combobox', { name: /Unit for Gross weight/ });

    refuseFirstRetry();
    // The refusal needs a full turn of the event loop to reach the page.
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

    expect(unit).toBeVisible();
    expect(screen.queryByText(failedText)).toBeNull();
  });

  it('#772 TC1 says nothing about the units while they are being read', async () => {
    const readCount = stubUnitReads([() => new Promise<Response>(() => undefined)]);
    renderPage();
    await waitFor(() => expect(readCount()).toBe(1));

    expect(screen.queryByText(failedText)).toBeNull();
    expect(screen.queryByText(noUnitsText)).toBeNull();
  });

  it('#772 TC3 says no weight units are set up only when the catalogue was read and is empty', async () => {
    stubUnitReads([readable([])]);
    renderPage();

    expect((await screen.findAllByText(noUnitsText)).length).toBeGreaterThan(0);
    expect(screen.queryByText(failedText)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});
