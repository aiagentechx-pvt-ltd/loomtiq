import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  HubScreen,
  integrationSampleIds,
  MemoryIntegrationApi,
  type HubScreenProps,
} from '@loomtiq/integration/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

function renderHub(props: Partial<HubScreenProps> = {}) {
  const handlers = { onConnect: vi.fn(), onOpenSettings: vi.fn(), onOpenErrors: vi.fn() };
  const view = render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <HubScreen
        api={new MemoryIntegrationApi({ withSampleConnections: true })}
        {...handlers}
        {...props}
      />
    </UiKitProvider>,
  );
  return { ...view, ...handlers };
}

async function cardOf(connectionName: string): Promise<HTMLElement> {
  const heading = await screen.findByRole('heading', { name: connectionName });
  const card = screen.getAllByRole('article').find((article) => article.contains(heading));
  if (!card) {
    throw new Error(`No card holds the heading ${connectionName}.`);
  }
  return card;
}

function flowRows(): string[][] {
  const table = screen.getByRole('table', { name: 'Outward flows' });
  return within(table)
    .getAllByRole('row')
    .map((row) => within(row).queryAllByRole('cell'))
    .filter((cells) => cells.length > 0)
    .map((cells) => cells.map((cell) => cell.textContent));
}

describe('connector hub', () => {
  it('#502 TC1 shows each connection with its state, its counts and its branch', async () => {
    renderHub();

    const healthy = await cardOf('First system');
    const failing = await cardOf('Second system');

    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(healthy).toHaveTextContent('Healthy');
    expect(healthy).toHaveTextContent('Adapter: File folder · Branch B-01');
    expect(healthy).toHaveTextContent('Sent, 24 h1,204');
    expect(healthy).toHaveTextContent('Last success1 Dec 2026, 10:42');
    expect(within(failing).getByText('Errors')).toBeInTheDocument();
    expect(failing).toHaveTextContent('Open errors14');
  });

  it('#502 TC1 opens the settings and the error queue of the connection on the card', async () => {
    const { onOpenSettings, onOpenErrors } = renderHub();
    const failing = await cardOf('Second system');

    await userEvent.click(within(failing).getByRole('button', { name: /^Errors \(14\)/ }));
    await userEvent.click(within(failing).getByRole('button', { name: /^Settings/ }));

    expect(onOpenErrors).toHaveBeenCalledExactlyOnceWith(integrationSampleIds.failingConnection);
    expect(onOpenSettings).toHaveBeenCalledExactlyOnceWith(integrationSampleIds.failingConnection);
  });

  it('#502 TC1 counts the open errors of every connection on the error queue button', async () => {
    const { onOpenErrors } = renderHub();

    await userEvent.click(await screen.findByRole('button', { name: 'Error queue (14)' }));

    expect(onOpenErrors).toHaveBeenCalledExactlyOnceWith();
  });

  it('#502 TC1 offers no button for what the user may not open', async () => {
    renderHub({ onConnect: undefined, onOpenSettings: undefined, onOpenErrors: undefined });

    await cardOf('First system');

    expect(screen.queryAllByRole('button')).toEqual([]);
  });

  it('#502 TC1 a paused connection says so before its errors', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });
    const { rows } = await api.health();
    vi.spyOn(api, 'health').mockResolvedValue({
      rows: rows.map((row) => ({ ...row, paused: true })),
    });
    renderHub({ api });

    expect(within(await cardOf('Second system')).getByText('Paused')).toBeInTheDocument();
  });

  it('#502 TC1 a connection with a paused flow and no error is Paused, not Healthy', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });
    const { rows } = await api.health();
    vi.spyOn(api, 'health').mockResolvedValue({
      rows: rows.map((row) => ({ ...row, openErrors: 0 })),
    });
    renderHub({ api });

    expect(within(await cardOf('Second system')).getByText('Paused')).toBeInTheDocument();
  });

  it('#502 TC1 a connection with every flow off is Off, not Healthy', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });
    const { rows } = await api.health();
    vi.spyOn(api, 'health').mockResolvedValue({
      rows: rows.map((row) => ({
        ...row,
        openErrors: 0,
        flows: row.flows.map((flow) => ({ ...flow, health: 'off' })),
      })),
    });
    renderHub({ api });

    expect(within(await cardOf('First system')).getByText('Off')).toBeInTheDocument();
  });

  it('#502 TC2 shows only the flows of the connection picked, each health in words', async () => {
    renderHub();
    await cardOf('First system');
    expect(flowRows()).toHaveLength(5);

    await userEvent.click(screen.getByRole('combobox', { name: 'Connection' }));
    await userEvent.click(await screen.findByTitle('Second system'));

    expect(flowRows().map((cells) => [cells[0], cells[1], cells.at(-1)])).toEqual([
      ['Goods receipt', 'Second system · B-02', 'Errors'],
      ['Issue to production', 'Second system · B-02', 'Paused'],
      ['Stock adjustment', 'Second system · B-02', 'Off'],
    ]);
    expect(flowRows().at(-1)?.[4]).toBe('Nothing sent yet');
  });

  it('#502 TC3 with no connection offers Connect once', async () => {
    const { onConnect } = renderHub({ api: new MemoryIntegrationApi() });

    expect(await screen.findByText('No system is connected yet')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '+ Connect a system' }));

    expect(onConnect).toHaveBeenCalledOnce();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('#502 TC3 reads the connections again after a failed read', async () => {
    const api = new MemoryIntegrationApi({ withSampleConnections: true });
    vi.spyOn(api, 'health').mockRejectedValueOnce(new Error('offline'));
    renderHub({ api });

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await cardOf('First system')).toBeInTheDocument();
  });

  it('#502 TC4 has no axe violations and names its sections with headings', async () => {
    const { container } = renderHub();
    await cardOf('First system');

    const results = await axe.run(container, { resultTypes: ['violations'] });

    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    expect(screen.getByRole('heading', { level: 1, name: 'Connector hub' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'System connections' })).toBeInTheDocument();
  });
});
