import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { IntegrationBacklog } from '@loomtiq/contracts';
import { MemoryIntegrationApi } from '@loomtiq/integration/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { PostingsTile } from './postings-tile';

/** A branch with a connection, and the backlog the server counts there. */
async function connectedBranch(backlog: Partial<IntegrationBacklog> = {}) {
  const api = new MemoryIntegrationApi({ withSampleConnections: true });
  api.backlog = vi.fn(() =>
    Promise.resolve({ pending: 0, failed: 0, olderThanOneDay: 0, ...backlog }),
  );
  const [row] = (await api.health()).rows;
  if (row === undefined) {
    throw new Error('The sample store has no connection.');
  }
  return { api, branchId: row.branch.id, connectionId: row.connection.id };
}

function renderTile({
  api,
  branchId,
}: Pick<Awaited<ReturnType<typeof connectedBranch>>, 'api' | 'branchId'>) {
  const onOpen = vi.fn();
  render(
    <UiKitProvider timeZone="UTC">
      <PostingsTile api={api} branchId={branchId} onOpen={onOpen} />
    </UiKitProvider>,
  );
  return onOpen;
}

const loadedStatus = 'ERP postings pending / failed: loaded';

afterEach(cleanup);

describe('the postings tile', () => {
  it('#1283 TC1 adds pending and failed, and says how many failed and how many are old', async () => {
    renderTile(await connectedBranch({ pending: 8, failed: 6, olderThanOneDay: 6 }));

    await screen.findByText(loadedStatus);

    expect(screen.getByRole('button')).toHaveTextContent(
      'ERP postings pending / failed146 failed, 6 older than 24 h',
    );
  });

  it('#1283 TC1 shows zeros at a connected branch where everything was posted', async () => {
    renderTile(await connectedBranch());

    await screen.findByText(loadedStatus);

    expect(screen.getByRole('button')).toHaveTextContent(
      'ERP postings pending / failed00 failed, 0 older than 24 h',
    );
  });

  it('#1283 TC2 is not drawn, and does not count, at a branch without a connection', async () => {
    const { api } = await connectedBranch();
    const health = vi.spyOn(api, 'health');
    renderTile({ api, branchId: 'branch-without-connection' });

    await waitFor(() => {
      expect(health).toHaveResolved();
    });

    expect(screen.queryByRole('button')).toBeNull();
    expect(api.backlog).not.toHaveBeenCalled();
  });

  it('#1283 TC4 opens the connection of the branch', async () => {
    const { connectionId, ...branch } = await connectedBranch();
    const onOpen = renderTile(branch);
    await screen.findByText(loadedStatus);

    await userEvent.setup().click(screen.getByRole('button'));

    expect(onOpen).toHaveBeenCalledExactlyOnceWith(connectionId);
  });

  it('#1283 TC4 still shows the figures when the connections did not load, and opens all of them', async () => {
    const { api, branchId } = await connectedBranch({ pending: 2 });
    vi.spyOn(api, 'health').mockRejectedValue(new Error('The connections are not there.'));
    const onOpen = renderTile({ api, branchId });

    await userEvent.setup().click(await screen.findByRole('button', { name: /0 failed/ }));

    expect(onOpen).toHaveBeenCalledExactlyOnceWith(undefined);
  });
});
