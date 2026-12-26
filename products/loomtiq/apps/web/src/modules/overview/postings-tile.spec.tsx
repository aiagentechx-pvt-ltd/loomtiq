import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { IntegrationBacklog } from '@loomtiq/contracts';
import { MemoryIntegrationApi } from '@loomtiq/integration/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { TellPageProvider, useFiguresOnPage, type TellPage } from './exported-figures';
import { PostingsTile } from './postings-tile';

/** A branch with a connection, and the backlog the server counts there. */
async function connectedBranch(backlog: Partial<IntegrationBacklog> = {}) {
  const api = new MemoryIntegrationApi({ withSampleConnections: true });
  const countBacklog = vi.fn(() =>
    Promise.resolve({ pending: 0, failed: 0, olderThanOneDay: 0, ...backlog }),
  );
  const [row] = (await api.health()).rows;
  if (row === undefined) {
    throw new Error('The sample store has no connection.');
  }
  return {
    api: Object.assign(api, { backlog: countBacklog }),
    branchId: row.branch.id,
    connectionId: row.connection.id,
  };
}

function renderTile({
  api,
  branchId,
}: Pick<Awaited<ReturnType<typeof connectedBranch>>, 'api' | 'branchId'>) {
  const onOpenPath = vi.fn();
  render(
    <UiKitProvider timeZone="UTC">
      <PostingsTile api={api} branchId={branchId} onOpenPath={onOpenPath} />
    </UiKitProvider>,
  );
  return onOpenPath;
}

const loadedStatus = 'Postings pending / failed: loaded';

afterEach(cleanup);

describe('the postings tile', () => {
  it('#1283 TC1 adds pending and failed, and says how many failed and how many are old', async () => {
    renderTile(await connectedBranch({ pending: 8, failed: 6, olderThanOneDay: 6 }));

    await screen.findByText(loadedStatus);

    expect(screen.getByRole('button')).toHaveTextContent(
      'Postings pending / failed146 failed, 6 older than 24 h',
    );
  });

  it.each([
    { counted: { pending: 1, failed: 1 }, isBad: true },
    { counted: { pending: 1, olderThanOneDay: 1 }, isBad: true },
    { counted: { pending: 1 }, isBad: false },
  ])(
    '#1283 TC1 draws the detail of $counted in the bad tone: $isBad',
    async ({ counted, isBad }) => {
      const { api, branchId } = await connectedBranch(counted);
      // A failed read is always drawn in the bad tone, so its colour is the one to compare with.
      api.backlog.mockRejectedValueOnce(new Error('The count is not there.'));
      renderTile({ api, branchId });
      const badColour = (await screen.findByText('Did not load. Try again')).style.color;

      await userEvent.setup().click(screen.getByRole('button'));

      const detail = await screen.findByText(/older than 24 h$/);
      expect(detail.style.color === badColour).toBe(isBad);
    },
  );

  it('#1283 TC1 shows zeros at a connected branch where everything was posted', async () => {
    renderTile(await connectedBranch());

    await screen.findByText(loadedStatus);

    expect(screen.getByRole('button')).toHaveTextContent(
      'Postings pending / failed00 failed, 0 older than 24 h',
    );
  });

  it('#1283 TC1 says when the count did not load, and reads again when it is pressed', async () => {
    const { api, branchId } = await connectedBranch({ pending: 2 });
    api.backlog.mockRejectedValueOnce(new Error('The count is not there.'));
    const onOpenPath = renderTile({ api, branchId });

    await userEvent.setup().click(await screen.findByRole('button', { name: /Did not load/ }));

    expect(await screen.findByText('0 failed, 0 older than 24 h')).toBeVisible();
    expect(onOpenPath).not.toHaveBeenCalled();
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

  it('#1285 TC1 keeps the export waiting until the connections are known, then takes the tile off', async () => {
    const { api } = await connectedBranch();
    const tellPage = vi.fn<TellPage>();
    render(
      <UiKitProvider timeZone="UTC">
        <TellPageProvider tellPage={tellPage}>
          <PostingsTile api={api} branchId="branch-without-connection" onOpenPath={vi.fn()} />
        </TellPageProvider>
      </UiKitProvider>,
    );
    expect(tellPage).toHaveBeenLastCalledWith('postings', { kind: 'loading' });

    await waitFor(() => {
      expect(tellPage).toHaveBeenLastCalledWith('postings', undefined);
    });
  });

  it('#1756 TC1 tells the export of a loaded count once, not on every render of the page', async () => {
    const { api, branchId } = await connectedBranch({ pending: 2 });
    let pageRenders = 0;
    function Page() {
      pageRenders += 1;
      const { tellPage } = useFiguresOnPage();
      return (
        <TellPageProvider tellPage={tellPage}>
          <PostingsTile api={api} branchId={branchId} onOpenPath={vi.fn()} />
        </TellPageProvider>
      );
    }
    render(
      <UiKitProvider timeZone="UTC">
        <Page />
      </UiKitProvider>,
    );
    await screen.findByText(loadedStatus);
    const rendersWhenLoaded = pageRenders;

    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

    expect(pageRenders - rendersWhenLoaded).toBeLessThanOrEqual(1);
  });

  it('#1283 TC4 opens the connection of the branch', async () => {
    const { connectionId, ...branch } = await connectedBranch();
    const onOpenPath = renderTile(branch);
    await screen.findByText(loadedStatus);

    await userEvent.setup().click(screen.getByRole('button'));

    expect(onOpenPath).toHaveBeenCalledExactlyOnceWith(
      `/connectors/runs?connection=${connectionId}`,
    );
  });

  it('#1283 TC4 still shows the figures when the connections did not load, and opens all of them', async () => {
    const { api, branchId } = await connectedBranch({ pending: 2 });
    vi.spyOn(api, 'health').mockRejectedValue(new Error('The connections are not there.'));
    const onOpenPath = renderTile({ api, branchId });

    await userEvent.setup().click(await screen.findByRole('button', { name: /0 failed/ }));

    expect(onOpenPath).toHaveBeenCalledExactlyOnceWith('/connectors/runs');
  });
});
