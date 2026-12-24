import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { integrationSetupErrors } from '@loomtiq/contracts';
import {
  integrationSampleIds,
  MemoryIntegrationApi,
  SetupScreen,
  type SetupScreenProps,
} from '@loomtiq/integration/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const connectionId = integrationSampleIds.healthyConnection;
const otherCommandId = '0199b2a0-7c31-7abc-8def-000000000099';

function renderSetup(props: Partial<SetupScreenProps> = {}) {
  const api = new MemoryIntegrationApi({ withSampleConnections: true });
  const shown = { api, connectionId, canSave: true, onOpenMapping: vi.fn(), ...props };
  const view = render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <SetupScreen {...shown} />
    </UiKitProvider>,
  );
  return { ...view, ...shown };
}

async function savedPage() {
  await screen.findByRole('heading', { name: 'System connection: First system' });
}

const button = (name: string) => screen.getByRole('button', { name });
const flowSwitch = (name: string) => screen.getByRole('checkbox', { name });
const press = (name: string) => userEvent.click(button(name));

async function retype(label: RegExp, text: string) {
  const field = screen.getByRole('textbox', { name: label });
  await userEvent.clear(field);
  await userEvent.type(field, text);
}

async function fillNewConnection(folder: string) {
  await userEvent.click(await screen.findByRole('radio', { name: 'File folder' }));
  await userEvent.type(screen.getByRole('textbox', { name: /^Name/ }), 'Branch system');
  await userEvent.type(screen.getByRole('textbox', { name: /^Folder/ }), folder);
  await userEvent.click(screen.getByRole('combobox', { name: /^Format/ }));
  await userEvent.click(await screen.findByTitle('json'));
}

describe('connection setup', () => {
  it('#503 TC1 saves a new connection with the settings typed and shows every flow off', async () => {
    const api = new MemoryIntegrationApi();
    const create = vi.spyOn(api, 'createConnection');
    renderSetup({ api, connectionId: null });

    await fillNewConnection('branch/outbound');
    expect(flowSwitch('Goods receipt')).toBeDisabled();
    await press('Save changes');

    await screen.findByRole('heading', { name: 'System connection: Branch system' });
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      adapterKey: 'file',
      name: 'Branch system',
      settings: { folder: 'branch/outbound', format: 'json' },
      sandbox: false,
      retryWaitsMinutes: [5, 15, 60],
      sendsInParallelMax: 1,
    });
    expect(flowSwitch('Goods receipt')).toBeEnabled();
    for (const flow of screen.getAllByRole('checkbox')) {
      expect(flow).not.toBeChecked();
    }
  });

  it('#503 TC1 names every field that does not fit and sends nothing', async () => {
    const api = new MemoryIntegrationApi();
    const create = vi.spyOn(api, 'createConnection');
    renderSetup({ api, connectionId: null });

    await userEvent.click(await screen.findByRole('radio', { name: 'File folder' }));
    await retype(/^Waits between retries/, '5, soon');
    await press('Save changes');

    expect(screen.getByText('Enter a name of at most 80 characters.')).toBeInTheDocument();
    expect(screen.getAllByText('Fill in this field.')).toHaveLength(2);
    expect(screen.getByText(/Enter 1 to 5 waits in whole minutes/)).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
  });

  it('#503 TC1 a failed read after the first save offers the connection again, not an empty form', async () => {
    const api = new MemoryIntegrationApi();
    renderSetup({ api, connectionId: null });
    await fillNewConnection('branch/outbound');
    vi.spyOn(api, 'connections').mockRejectedValueOnce(new Error('No network'));

    await press('Save changes');
    expect(await screen.findByText('The connection could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    await press('Try again');

    await screen.findByRole('heading', { name: 'System connection: Branch system' });
  });

  it('#503 TC2 shows a refused folder on its field and keeps what was typed', async () => {
    renderSetup();
    await savedPage();

    await retype(/^Folder/, '../up');
    await press('Save changes');

    const { message } = integrationSetupErrors.settingsInvalid;
    expect(await screen.findByText(message)).toBeInTheDocument();
    const folder = screen.getByRole('textbox', { name: /^Folder/ });
    expect(folder).toHaveAccessibleDescription(expect.stringContaining(message));
    expect(folder).toHaveValue('../up');
  });

  it('#503 TC2 says when the branch already has a connection', async () => {
    renderSetup({ connectionId: null });

    await fillNewConnection('branch/outbound');
    await press('Save changes');

    expect(
      await screen.findByText(integrationSetupErrors.branchHasConnection.message),
    ).toBeInTheDocument();
  });

  it('#503 TC3 a flow the adapter lacks cannot be switched', async () => {
    renderSetup();
    await savedPage();

    expect(flowSwitch('Stock status change')).toBeDisabled();
    expect(screen.getByText(/this adapter cannot send it/)).toBeInTheDocument();
  });

  it('#503 TC3 switches a flow on', async () => {
    const { api } = renderSetup();
    const switchFlow = vi.spyOn(api, 'switchFlow');
    await savedPage();

    expect(flowSwitch('Stock adjustment')).not.toBeChecked();
    await userEvent.click(flowSwitch('Stock adjustment'));

    await waitFor(() => expect(flowSwitch('Stock adjustment')).toBeChecked());
    expect(switchFlow.mock.calls[0]?.[0]).toMatchObject({
      connectionId,
      flowKey: 'adjustment',
      state: 'on',
    });
  });

  it('#503 TC3 keeps what was typed when a flow is switched, and then saves it', async () => {
    const { api } = renderSetup();
    const edit = vi.spyOn(api, 'editConnection');
    await savedPage();

    await retype(/^Name/, 'Renamed system');
    await userEvent.click(flowSwitch('Stock adjustment'));
    await waitFor(() => expect(flowSwitch('Stock adjustment')).toBeChecked());
    await press('Save changes');

    await screen.findByRole('heading', { name: 'System connection: Renamed system' });
    // The sample's own time limit has no field here, so it goes back unchanged.
    expect(edit.mock.calls[0]?.[0]).toMatchObject({ version: 4, adapterTimeoutSeconds: 90 });
  });

  it("#503 TC3 after another person's change the flows still work, and saving over it is refused", async () => {
    const { api } = renderSetup();
    await savedPage();
    await retype(/^Name/, 'Renamed system');
    await api.setConnectionState({
      commandId: otherCommandId,
      connectionId,
      version: 3,
      state: 'paused',
    });

    await userEvent.click(flowSwitch('Stock adjustment'));
    await waitFor(() => expect(flowSwitch('Stock adjustment')).toBeChecked());
    // The page shows the connection as it is now, so its flows can be resumed without a reload.
    await press('Resume flows');
    await screen.findByText('Branch B-01 · Production · Active');
    expect(screen.getByRole('textbox', { name: /^Name/ })).toHaveValue('Renamed system');
    await press('Save changes');

    expect(
      await screen.findByText(integrationSetupErrors.connectionChanged.message),
    ).toBeInTheDocument();
  });

  it('#504 TC1 a connection without a unit mapping says to map the units first', async () => {
    renderSetup({ connectionId: integrationSampleIds.failingConnection });

    expect(await screen.findByText(/^No unit is mapped yet\./)).toBeInTheDocument();
    expect(button('Map data')).toBeEnabled();
  });

  it('#503 TC3 opens the unit mapping of the connection', async () => {
    const { onOpenMapping } = renderSetup();
    await savedPage();

    await press('Map data');

    expect(onOpenMapping).toHaveBeenCalledWith(connectionId);
  });

  it('#503 TC5 the steps show Live only while the connection sends', async () => {
    renderSetup();
    await savedPage();
    const current = () =>
      within(screen.getByRole('navigation', { name: 'Setup steps' }))
        .getAllByRole('listitem')
        .filter((step) => step.querySelector('[aria-current="step"]') !== null)
        .map((step) => step.textContent);

    expect(current()).toEqual([expect.stringContaining('Live')]);
    await press('Pause all flows');
    await screen.findByText('Branch B-01 · Production · Paused');

    expect(current()).toEqual([expect.stringContaining('Test')]);
  });

  it('#503 TC4 shows each step of the test with its result and its message', async () => {
    renderSetup();
    await savedPage();

    await press('Run test');

    const card = await screen.findByRole('region', { name: 'Test connection' });
    const steps = await within(card).findAllByRole('listitem');
    expect(steps.map((step) => step.textContent)).toEqual([
      'The folder is thereOK',
      'A file can be writtenThe folder first/outbound cannot be written to.Failed',
    ]);
    expect(card).toHaveTextContent('Last test 1 Dec 2026, 10:20');
  });

  it('#503 TC4 announces the result, and Run test keeps its place while it runs', async () => {
    const { api } = renderSetup();
    let answer: () => void = () => undefined;
    vi.spyOn(api, 'testConnection').mockReturnValueOnce(
      new Promise((resolve) => {
        answer = () =>
          void new MemoryIntegrationApi({ withSampleConnections: true })
            .testConnection(connectionId)
            .then(resolve);
      }),
    );
    await savedPage();
    const card = screen.getByRole('region', { name: 'Test connection' });
    const status = within(card).getByRole('status');

    await press('Run test');
    expect(within(card).getByRole('button')).toBeEnabled();
    expect(within(card).getByRole('button')).toHaveAttribute('aria-busy', 'true');
    expect(button('Save changes')).toBeDisabled();
    answer();

    expect(await within(status).findByText('A file can be written')).toBeInTheDocument();
  });

  it("#503 TC4 drops the result once another person's settings are shown", async () => {
    const { api } = renderSetup();
    await savedPage();
    await press('Run test');
    await screen.findByText('A file can be written');
    const { rows } = await api.connections();
    const saved = rows.find((row) => row.connectionId === connectionId);
    if (!saved) {
      throw new Error(`The sample has no connection ${connectionId}.`);
    }
    await api.editConnection({
      ...saved,
      commandId: otherCommandId,
      settings: { ...saved.settings, folder: 'moved' },
    });

    await userEvent.click(flowSwitch('Stock adjustment'));

    await waitFor(() =>
      expect(screen.getByRole('textbox', { name: /^Folder/ })).toHaveValue('moved'),
    );
    expect(screen.queryByText('A file can be written')).not.toBeInTheDocument();
  });

  it('#503 TC4 says when no result arrived', async () => {
    const { api } = renderSetup();
    vi.spyOn(api, 'testConnection').mockRejectedValue(new Error('No answer in time'));
    await savedPage();

    await press('Run test');

    expect(await screen.findByText('No result arrived. Run the test again.')).toBeInTheDocument();
    // The spinner's own name stays in the button here, because no transition ends in jsdom.
    expect(screen.getByRole('button', { name: /Run test$/ })).toBeEnabled();
  });

  it('#503 TC4 tests saved settings only', async () => {
    renderSetup();
    await savedPage();

    await retype(/^Name/, 'Renamed system');
    expect(button('Run test')).toBeDisabled();
    expect(button('Run test')).toHaveAccessibleDescription('Save or discard your changes first.');
    await press('Discard changes');

    await waitFor(() => expect(button('Run test')).toBeEnabled());
    expect(screen.getByRole('textbox', { name: /^Name/ })).toHaveValue('First system');
  });

  it('#503 TC4 discarded changes cannot be saved while the connection is read again', async () => {
    const { api } = renderSetup();
    await savedPage();
    await retype(/^Name/, 'Renamed system');
    vi.spyOn(api, 'connections').mockReturnValueOnce(new Promise(() => undefined));

    await press('Discard changes');

    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('#503 TC5 pauses and resumes the connection', async () => {
    renderSetup();
    await savedPage();

    await press('Pause all flows');
    expect(await screen.findByText('Branch B-01 · Production · Paused')).toBeInTheDocument();

    await press('Resume flows');
    expect(await screen.findByText('Branch B-01 · Production · Active')).toBeInTheDocument();
  });

  it('#503 TC5 a stale version is refused, and Reload shows the connection as it is now', async () => {
    const { api } = renderSetup();
    await savedPage();
    await api.switchFlow({
      commandId: otherCommandId,
      connectionId,
      flowKey: 'adjustment',
      state: 'on',
    });

    await press('Pause all flows');
    expect(
      await screen.findByText(integrationSetupErrors.connectionChanged.message),
    ).toBeInTheDocument();
    await press('Reload');
    await savedPage();

    await waitFor(() => expect(flowSwitch('Stock adjustment')).toBeChecked());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('#503 TC5 a lost answer locks the page and is sent again with the same command id', async () => {
    const { api } = renderSetup();
    const setState = vi
      .spyOn(api, 'setConnectionState')
      .mockRejectedValueOnce(new Error('No answer'));
    await savedPage();

    await press('Pause all flows');
    await screen.findByRole('alert');
    expect(button('Save changes')).toBeDisabled();
    expect(flowSwitch('Goods receipt')).toBeDisabled();
    await press('Send it again');

    expect(await screen.findByText('Branch B-01 · Production · Paused')).toBeInTheDocument();
    expect(setState.mock.calls[1]?.[0]).toEqual(setState.mock.calls[0]?.[0]);
  });

  it('#503 TC6 every field and switch has a name, and axe finds no violation', async () => {
    const { container } = renderSetup();
    await savedPage();

    const result = await axe.run(container, { resultTypes: ['violations'] });

    expect(result.violations).toEqual([]);
    for (const field of [...screen.getAllByRole('textbox'), ...screen.getAllByRole('checkbox')]) {
      expect(field).toHaveAccessibleName();
    }
  });

  it('#503 TC1 another connection starts without what was typed for the last one', async () => {
    const { api, rerender } = renderSetup();
    await savedPage();
    await retype(/^Name/, 'Renamed system');

    rerender(
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <SetupScreen api={api} connectionId={integrationSampleIds.failingConnection} canSave />
      </UiKitProvider>,
    );

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    await screen.findByRole('heading', { name: 'System connection: Second system' });
    expect(screen.getByRole('textbox', { name: /^Name/ })).toHaveValue('Second system');
  });

  it('#503 TC6 a user who may only look can change nothing', async () => {
    renderSetup({ canSave: false });
    await savedPage();

    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /^Name/ })).toBeDisabled();
    expect(flowSwitch('Goods receipt')).toBeDisabled();
    expect(button('Map data')).toBeEnabled();
  });
});
