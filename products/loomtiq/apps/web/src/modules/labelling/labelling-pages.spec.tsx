import type { ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import JobHistoryPage from './job-history-page';
import PrinterPage from './printer-page';

const session = vi.hoisted(
  (): { grants: { module: string; menu: string; actions: string[] }[] } => ({ grants: [] }),
);

vi.mock('@loomtiq/labelling/ui', async (importOriginal) => {
  const original = await importOriginal<typeof import('@loomtiq/labelling/ui')>();
  return { ...original, httpLabellingApi: () => new original.MemoryLabellingApi() };
});

vi.mock('../../session/session', () => ({
  useSession: () => ({
    menu: { menus: session.grants } satisfies Pick<MenuResponse, 'menus'>,
  }),
}));

afterEach(() => {
  cleanup();
  session.grants = [];
});

function show(page: ReactNode) {
  render(<UiKitProvider timeZone="UTC">{page}</UiKitProvider>);
}

describe('#924 labelling pages', () => {
  it('#924 TC1 opens the printer setup with labelling.printer.view, and offers Add only with save', async () => {
    session.grants = [{ module: 'labelling', menu: 'printer', actions: ['view'] }];
    show(<PrinterPage />);
    expect(await screen.findByText('Goods-in 1')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add a printer' })).toBeNull();
    cleanup();

    session.grants = [{ module: 'labelling', menu: 'printer', actions: ['view', 'save'] }];
    show(<PrinterPage />);
    expect(await screen.findByRole('button', { name: 'Add a printer' })).toBeInTheDocument();
  });

  it('#924 TC1 denies the printer setup and the print log without labelling.printer.view', () => {
    session.grants = [{ module: 'labelling', menu: 'print', actions: ['save'] }];
    show(<PrinterPage />);
    expect(screen.getByText(/AUTH-005/)).toBeInTheDocument();
    cleanup();
    show(<JobHistoryPage />);
    expect(screen.getByText(/AUTH-005/)).toBeInTheDocument();
  });

  it('#924 TC1 opens the print log with labelling.printer.view', async () => {
    session.grants = [{ module: 'labelling', menu: 'printer', actions: ['view'] }];
    show(<JobHistoryPage />);
    expect(await screen.findByText('Nothing printed yet')).toBeInTheDocument();
  });
});
