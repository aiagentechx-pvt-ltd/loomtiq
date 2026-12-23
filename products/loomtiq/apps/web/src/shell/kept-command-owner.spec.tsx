import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { HeldCommandNotice, useHeldCommand } from '@loomtiq/ui/form';
import { LayoutProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../session/menu';
import { ShellLayout } from './layout';
import { supplierMenu } from './party-test-menu';

const files = vi.hoisted((): { session: unknown } => ({ session: undefined }));

vi.mock('../session/session', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../session/session')>()),
  useSession: () => files.session,
}));

const command = { commandId: '0197a000-0000-7000-8000-000000000975' };
const commandPlace = {
  place: 'test.screen',
  schema: z.object({ commandId: z.uuid() }),
};

function SendingScreen() {
  const { offer, send, dropOffer } = useHeldCommand(commandPlace);
  const sendWithoutAnswer = () =>
    void send(command, () => Promise.reject(new Error('offline'))).catch(() => undefined);
  return (
    <>
      <button onClick={sendWithoutAnswer}>Send</button>
      <HeldCommandNotice
        offer={offer}
        isBusy={false}
        onSendAgain={sendWithoutAnswer}
        onDrop={dropOffer}
      />
    </>
  );
}

function signIn(user: Partial<MenuResponse['user']>) {
  files.session = {
    status: 'ready',
    menu: { ...supplierMenu, user: { ...supplierMenu.user, ...user } },
    locked: false,
    idle: null,
    dirty: false,
    goneBranchIds: [],
    switching: false,
    switched: null,
    switchFailure: null,
    setDirty: () => undefined,
  };
  const router = createMemoryRouter([
    {
      path: '/',
      element: <ShellLayout routes={[]} />,
      children: [{ index: true, element: <SendingScreen /> }],
    },
  ]);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LayoutProvider>
        <RouterProvider router={router} />
      </LayoutProvider>
    </QueryClientProvider>,
  );
}

const sendAgain = () => screen.queryByRole('button', { name: 'Send it again' });

describe('ShellLayout and a command whose answer was lost', () => {
  beforeEach(() => localStorage.clear());
  afterEach(cleanup);

  it('#975 TC1 offers it to the person who sent it after a new sign-in, and to nobody else', async () => {
    signIn({ id: 'person-1' });
    fireEvent.click(await screen.findByRole('button', { name: 'Send' }));
    cleanup();

    signIn({ id: 'person-2' });
    await screen.findByRole('button', { name: 'Send' });
    expect(sendAgain()).toBeNull();
    cleanup();

    signIn({ id: 'person-1' });
    await screen.findByRole('button', { name: 'Send' });
    expect(sendAgain()).toBeInTheDocument();
  });
});
