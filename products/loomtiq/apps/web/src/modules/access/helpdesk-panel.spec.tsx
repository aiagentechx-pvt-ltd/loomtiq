import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { HelpdeskPanel, type SupportApi, type Ticket } from '@loomtiq/access/ui';

const MODULES = [
  { id: 'workforce', label: 'Workforce' },
  { id: 'master-data', label: 'Master data' },
];

function ticket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: 't43',
    number: 'TKT26/1001/43',
    employee: { code: 'E1001', name: 'Asha Rao' },
    branchId: null,
    module: 'workforce',
    moduleLabel: 'Workforce',
    category: 'application-issue',
    description: 'The leave form fails on save.',
    priority: 'medium',
    status: 'open',
    context: { screen: null, recordRef: null, requestId: null },
    attachments: [],
    history: [],
    createdAt: '2026-11-24T04:12:00.000Z',
    updatedAt: '2026-11-24T04:12:00.000Z',
    version: 1,
    ...overrides,
  };
}

function makeApi(overrides: Partial<SupportApi> = {}): SupportApi {
  return {
    listTickets: vi.fn<SupportApi['listTickets']>(),
    getTicket: vi.fn<SupportApi['getTicket']>(),
    createTicket: vi
      .fn<SupportApi['createTicket']>()
      .mockResolvedValue({ ok: true, data: ticket() }),
    changeStatus: vi.fn<SupportApi['changeStatus']>(),
    uploadAttachment: vi.fn<SupportApi['uploadAttachment']>().mockImplementation((file) =>
      Promise.resolve({
        ok: true,
        data: { id: `id-${file.name}`, name: file.name, size: file.size, contentType: file.type },
      }),
    ),
    ...overrides,
  };
}

function renderPanel(api: SupportApi, props: Partial<Parameters<typeof HelpdeskPanel>[0]> = {}) {
  const onClose = vi.fn();
  const onRaised = vi.fn();
  const openMine = vi.fn();
  render(
    <UiKitProvider>
      <HelpdeskPanel
        open
        api={api}
        modules={MODULES}
        onClose={onClose}
        onRaised={onRaised}
        myTickets={{ href: '/helpdesk/tickets', open: openMine }}
        {...props}
      />
    </UiKitProvider>,
  );
  return { onClose, onRaised, openMine };
}

const description = () => screen.getByLabelText('What happened', { exact: false });
const raiseButton = () => screen.getByRole('button', { name: 'Raise ticket' });
/** The drawer's corner close (first) and its footer Close (last) both ask before closing. */
const closeButtons = () => screen.getAllByRole('button', { name: 'Close' });

async function choose(label: string, option: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  fireEvent.click(await screen.findByTitle(option));
}

function attach(...files: File[]) {
  fireEvent.change(screen.getByLabelText('Attachments', { selector: 'input' }), {
    target: { files },
  });
}

function file(name: string, type = 'image/png', bytes = 100): File {
  return new File(['x'.repeat(bytes)], name, { type });
}

describe('Helpdesk raise panel', () => {
  it('starts empty, in a panel named Raise a ticket, with the screen module chosen', () => {
    renderPanel(makeApi(), { defaultModule: 'master-data' });
    const form = screen.getByRole('form', { name: 'Raise a ticket' });
    expect(within(form).getByTitle('Master data')).toBeTruthy();
    expect(description()).toHaveValue('');
    expect(raiseButton()).toBeEnabled();
  });

  it('says a required field is missing when it is left, and on Raise moves focus to it', async () => {
    const api = makeApi();
    renderPanel(api);
    fireEvent.blur(description());
    expect(await screen.findByText('Describe the problem in 10 to 4000 characters.')).toBeTruthy();
    fireEvent.click(raiseButton());
    expect(await screen.findByText('Choose the module the problem is in.')).toBeTruthy();
    expect(api.createTicket).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(document.activeElement?.getAttribute('aria-invalid')).toBe('true');
    });
  });

  it('shows a WRITE-001 on the field it names, and keeps the draft', async () => {
    const api = makeApi({
      createTicket: vi.fn<SupportApi['createTicket']>().mockResolvedValue({
        ok: false,
        failure: {
          code: 'WRITE-001',
          message: 'The request is not valid.',
          fields: [{ field: 'description', message: 'Say what you were doing.' }],
        },
      }),
    });
    renderPanel(api);
    await choose('Module', 'Workforce');
    fireEvent.change(description(), { target: { value: 'The leave form fails on save.' } });
    fireEvent.click(raiseButton());
    expect(await screen.findByText('Say what you were doing.')).toBeTruthy();
    expect(description()).toHaveAttribute('aria-invalid', 'true');
    expect(description()).toHaveValue('The leave form fails on save.');
  });

  it('says when an upload failed and keeps the other files', async () => {
    const api = makeApi({
      uploadAttachment: vi.fn<SupportApi['uploadAttachment']>().mockImplementation((upload) =>
        Promise.resolve(
          upload.name === 'broken.png'
            ? { ok: false, failure: { code: 'FILE-UPLOAD', message: 'The file was not stored.' } }
            : {
                ok: true,
                data: { id: 'a1', name: upload.name, size: upload.size, contentType: upload.type },
              },
        ),
      ),
    });
    renderPanel(api);
    attach(file('shot.png'), file('broken.png'));
    expect(await screen.findByText('broken.png could not be uploaded. Try again.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove shot.png' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Remove broken.png' })).toBeNull();
  });

  it('refuses a sixth attachment', async () => {
    const api = makeApi();
    renderPanel(api);
    attach(...['1', '2', '3', '4', '5', '6'].map((name) => file(`${name}.png`)));
    expect(await screen.findByText('A ticket can have at most 5 attachments.')).toBeTruthy();
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(5);
    });
    expect(api.uploadAttachment).toHaveBeenCalledTimes(5);
    expect(screen.queryByRole('button', { name: 'Remove 6.png' })).toBeNull();
    expect(screen.getByLabelText('Attachments', { selector: 'input' })).toBeDisabled();
  });

  it('shows the sending state, then the raised ticket number, with the request id sent', async () => {
    let finish: () => void = () => undefined;
    const api = makeApi({
      createTicket: vi.fn<SupportApi['createTicket']>().mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = () => resolve({ ok: true, data: ticket() });
          }),
      ),
    });
    const { onRaised, openMine, onClose } = renderPanel(api, { requestId: 'req-42' });
    await choose('Module', 'Workforce');
    fireEvent.change(description(), { target: { value: 'The leave form fails on save.' } });
    attach(file('shot.png'));
    await screen.findByRole('button', { name: 'Remove shot.png' });
    fireEvent.click(raiseButton());
    expect(await screen.findByText('Sending the ticket…')).toBeTruthy();
    expect(raiseButton()).toBeDisabled();
    expect(api.createTicket).toHaveBeenCalledWith(
      {
        module: 'workforce',
        category: 'application-issue',
        description: 'The leave form fails on save.',
        priority: 'medium',
        attachmentIds: ['id-shot.png'],
      },
      { requestId: 'req-42' },
    );
    await act(async () => {
      finish();
      await Promise.resolve();
    });
    const raised = await screen.findByText('Ticket TKT26/1001/43 was raised.');
    expect(raised.closest('[role="status"]')).toBe(document.activeElement);
    expect(onRaised).toHaveBeenCalledWith(expect.objectContaining({ number: 'TKT26/1001/43' }));
    const mine = screen.getByRole('link', { name: 'View my tickets' });
    expect(mine).toHaveAttribute('href', '/helpdesk/tickets');
    fireEvent.click(mine);
    expect(openMine).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('asks before closing with text typed: Stay keeps it, Discard closes', async () => {
    const { onClose } = renderPanel(makeApi());
    fireEvent.change(description(), { target: { value: 'Half typed' } });
    fireEvent.click(closeButtons().at(-1) as HTMLElement);
    expect(await screen.findByText('Unsaved changes')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stay here' }));
    expect(onClose).not.toHaveBeenCalled();
    expect(description()).toHaveValue('Half typed');

    fireEvent.click(closeButtons()[0] as HTMLElement);
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes at once when nothing is typed', () => {
    const { onClose } = renderPanel(makeApi());
    fireEvent.click(closeButtons().at(-1) as HTMLElement);
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
