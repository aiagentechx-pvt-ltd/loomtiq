// @vitest-environment jsdom
import { createElement, useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import type { GatePassRegisterRow } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { stubResizeObserver } from './gate-screen-fixture';
import { gateSamplePasses, memoryPassRegister } from './memory-pass-register';
import type { PassRegisterFilter } from './pass-register-filter';
import { PassRegisterScreen, type PassRegisterScreenProps } from './pass-register-screen';

beforeEach(stubResizeObserver);
afterEach(cleanup);

type RegisterProps = Omit<PassRegisterScreenProps, 'filter' | 'onFilterChange'>;

function RegisterWithFilter(props: RegisterProps) {
  const [filter, setFilter] = useState<PassRegisterFilter>({ tab: 'all', search: '' });
  return createElement(PassRegisterScreen, { ...props, filter, onFilterChange: setFilter });
}

function renderRegister(
  props: Partial<RegisterProps> = {},
  colorScheme: 'light' | 'dark' = 'light',
) {
  return render(
    createElement(UiKitProvider, {
      timeZone: 'UTC',
      colorScheme,
      children: createElement(RegisterWithFilter, {
        api: { passRegister: memoryPassRegister() },
        ...props,
      }),
    }),
  );
}

async function listedNumbers(): Promise<string[]> {
  const table = await screen.findByRole('table', { name: 'Gate passes' });
  return within(table)
    .getAllByRole('button')
    .map((button) => button.textContent ?? '');
}

/** The whole tile a label stands on. */
function tileText(label: string): string {
  return screen.getByText(label).parentElement?.textContent ?? '';
}

/** Any number of passes issued now, the first direction and the second in turn. */
function passesOfToday(count: number): GatePassRegisterRow[] {
  const issuedAt = new Date().toISOString();
  return Array.from({ length: count }, (_, index) => {
    const sample = index % 2 === 0 ? gateSamplePasses[3] : gateSamplePasses[1];
    if (!sample) {
      throw new Error('The sample passes are missing.');
    }
    const seq = String(index).padStart(12, '0');
    return { ...sample, gatePassId: `0199b2a0-7c31-7abc-8def-${seq}`, issuedAt };
  });
}

describe('gate pass register', () => {
  it('#1812 TC1 filters by tab', async () => {
    renderRegister();
    expect(await listedNumbers()).toEqual(['GP-00014', 'GPO-00009', 'GPO-00008', 'GP-00013']);

    fireEvent.click(screen.getByRole('tab', { name: 'Outbound' }));

    await waitFor(async () => {
      expect(await listedNumbers()).toEqual(['GPO-00009', 'GPO-00008']);
    });
  });

  it('#1812 TC1 searches on the server once typing pauses', async () => {
    const passRegister = vi.fn(memoryPassRegister());
    renderRegister({ api: { passRegister } });
    await listedNumbers();

    const search = screen.getByRole('textbox');
    fireEvent.change(search, { target: { value: 'trk' } });
    fireEvent.change(search, { target: { value: ' trk-6610 ' } });

    await waitFor(async () => {
      expect(await listedNumbers()).toEqual(['GPO-00008']);
    });
    const searches = passRegister.mock.calls.flatMap(([query]) => query?.search ?? []);
    expect(searches).toEqual(['trk-6610']);
  });

  it('#1812 TC2 shows the selected pass with its document and Print', async () => {
    const onOpenDocument = vi.fn();
    renderRegister({ openDocumentOf: (row) => () => onOpenDocument(row.number) });
    const table = await screen.findByRole('table', { name: 'Gate passes' });
    fireEvent.click(within(table).getByText('TRK-6610'));

    expect(await screen.findByText('GPO-00008 · Second Customer')).not.toBeNull();
    for (const fact of ['Sunil P', 'SL-88119']) {
      expect(screen.getByText(fact)).not.toBeNull();
    }
    fireEvent.click(screen.getByRole('button', { name: 'DN-00008' }));
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    expect(onOpenDocument.mock.calls).toEqual([['GPO-00008'], ['GPO-00008']]);
  });

  it('#1812 TC2 offers no link and no Print where the document may not be opened', async () => {
    renderRegister({ openDocumentOf: () => undefined });

    expect(await screen.findByText('GP-00014 · First Supplier')).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Print' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'ER-7701' })).toBeNull();
  });

  it('#1812 TC2 offers no Print of a cancelled pass', async () => {
    renderRegister({ openDocumentOf: () => () => undefined });
    const table = await screen.findByRole('table', { name: 'Gate passes' });
    fireEvent.click(within(table).getByText('TRK-0410'));

    expect(await screen.findByRole('button', { name: 'ER-7702' })).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Print' })).toBeNull();
  });

  it('#1812 TC3 says why a tile is empty', async () => {
    renderRegister();
    await listedNumbers();

    expect(tileText('Waiting for approval')).toContain('Approvals are not built yet');
    expect(tileText('Returnable not back')).toContain('Returnable goods are not built yet');
  });

  it('#1812 TC3 counts the passes issued today', async () => {
    renderRegister({ api: { passRegister: memoryPassRegister(passesOfToday(5)) } });
    await waitFor(() => {
      expect(tileText('Inbound today')).toContain('3passes');
    });
    expect(tileText('Outbound today')).toContain('2passes');
  });

  it('#1812 TC3 says when more passes can be of today than were read', async () => {
    renderRegister({ api: { passRegister: memoryPassRegister(passesOfToday(502)) } });
    await waitFor(() => {
      expect(tileText('Inbound today')).toContain('250+');
    });
  });

  it('#1812 TC3 shows how the connected system stands', async () => {
    renderRegister({ postings: { kind: 'ready', backlog: { failed: 2, pending: 1 } } });
    await listedNumbers();
    expect(tileText('Connected system')).toContain('2 failed, 1 waiting');
  });

  it('#1812 TC3 says that no system is connected', async () => {
    renderRegister({ postings: { kind: 'not_connected' } });
    await listedNumbers();
    expect(tileText('Connected system')).toContain('No system is connected');
  });

  it('#1812 TC4 offers a retry', async () => {
    const readPasses = memoryPassRegister();
    let isOffline = true;
    renderRegister({
      api: {
        passRegister: (query) =>
          isOffline ? Promise.reject(new Error('offline')) : readPasses(query),
      },
    });
    expect(await screen.findByText('The gate passes could not be loaded')).not.toBeNull();
    expect(screen.getByText('The passes of today could not be loaded')).not.toBeNull();

    isOffline = false;
    for (const retry of screen.getAllByRole('button', { name: /retry|try again/i })) {
      fireEvent.click(retry);
    }

    expect(await listedNumbers()).toHaveLength(4);
    await waitFor(() => {
      expect(tileText('Inbound today')).toContain('passes issued today');
    });
  });

  it.each(['light', 'dark'] as const)('#1812 has no axe violations in %s', async (colorScheme) => {
    const { container } = renderRegister({}, colorScheme);
    await listedNumbers();

    const { violations } = await axe.run(container, { resultTypes: ['violations'] });
    expect(violations).toEqual([]);
  });
});
