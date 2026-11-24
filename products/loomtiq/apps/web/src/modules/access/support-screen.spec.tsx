import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { SupportScreen, type SupportApi, type Ticket } from '@loomtiq/access/ui';
import { settleGrid, stubGridViewport } from '../../test/grid-layout';

beforeAll(() => {
  stubGridViewport();
});

afterEach(async () => {
  await settleGrid();
});

const REQUESTER = [{ module: 'support', menu: 'tickets', actions: ['view', 'save'] }];
const DESK = [...REQUESTER, { module: 'support', menu: 'desk', actions: ['view', 'edit'] }];
const DESK_VIEW_ONLY = [...REQUESTER, { module: 'support', menu: 'desk', actions: ['view'] }];
const MODULES = [
  { id: 'workforce', label: 'Workforce' },
  { id: 'master-data', label: 'Master data' },
];

function ticket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: 't1',
    number: 'TKT26/1001/42',
    employee: { code: 'E1001', name: 'Asha Rao' },
    branchId: null,
    module: 'workforce',
    moduleLabel: 'Workforce',
    category: 'transaction-error',
    description: 'The leave form fails on save.',
    priority: 'high',
    status: 'open',
    context: { screen: 'workforce/leave', recordRef: 'LV-9', requestId: 'req-1' },
    attachments: [{ id: 'a1', name: 'error.png', size: 2048, contentType: 'image/png' }],
    history: [{ at: '2026-11-21T09:14:00.000Z', status: 'open', note: null, by: 'Asha Rao' }],
    createdAt: '2026-11-21T09:14:00.000Z',
    updatedAt: '2026-11-21T09:14:00.000Z',
    version: 1,
    ...overrides,
  };
}

function makeApi(overrides: Partial<SupportApi> = {}): SupportApi {
  return {
    listTickets: vi
      .fn<SupportApi['listTickets']>()
      .mockResolvedValue({ ok: true, data: { rows: [ticket()], total: 1 } }),
    getTicket: vi.fn<SupportApi['getTicket']>().mockResolvedValue({ ok: true, data: ticket() }),
    createTicket: vi
      .fn<SupportApi['createTicket']>()
      .mockResolvedValue({ ok: true, data: ticket({ number: 'TKT26/1001/43' }) }),
    changeStatus: vi
      .fn<SupportApi['changeStatus']>()
      .mockResolvedValue({ ok: true, data: ticket({ status: 'in-progress', version: 2 }) }),
    uploadAttachment: vi.fn<SupportApi['uploadAttachment']>().mockImplementation((file) =>
      Promise.resolve({
        ok: true,
        data: { id: `id-${file.name}`, name: file.name, size: file.size, contentType: file.type },
      }),
    ),
    ...overrides,
  };
}

function renderScreen(api: SupportApi, grants = REQUESTER) {
  return render(
    <UiKitProvider>
      <SupportScreen api={api} grants={grants} modules={MODULES} />
    </UiKitProvider>,
  );
}

async function choose(label: string, option: string) {
  fireEvent.mouseDown(screen.getByRole('combobox', { name: label }));
  fireEvent.click(await screen.findByTitle(option));
}

function writeDescription(text: string) {
  fireEvent.change(screen.getByLabelText('What happened', { exact: false }), {
    target: { value: text },
  });
}

function attach(...files: File[]) {
  fireEvent.change(screen.getByLabelText('Attachments', { selector: 'input' }), {
    target: { files },
  });
}

function file(name: string, type: string, bytes = 100): File {
  return new File(['x'.repeat(bytes)], name, { type });
}

describe('Support tickets', () => {
  describe('raising a ticket', () => {
    it('raises a ticket with its attachments and shows the system number', async () => {
      const api = makeApi();
      renderScreen(api);
      await choose('Module', 'Workforce');
      await choose('Priority', 'Critical');
      writeDescription('  The leave form fails on save.  ');
      attach(file('error.png', 'image/png'), file('log.txt', 'text/plain'));
      expect(await screen.findByRole('button', { name: 'Remove log.txt' })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Raise ticket' }));
      await waitFor(() => {
        expect(api.createTicket).toHaveBeenCalledTimes(1);
      });
      expect(api.createTicket).toHaveBeenCalledWith({
        module: 'workforce',
        category: 'application-issue',
        description: 'The leave form fails on save.',
        priority: 'critical',
        attachmentIds: ['id-error.png', 'id-log.txt'],
      });
      expect(await screen.findByText('Ticket TKT26/1001/43 was raised.')).toBeTruthy();
    });

    it('needs a module and a description of 10 to 4000 characters', async () => {
      const api = makeApi();
      renderScreen(api);
      writeDescription('too short');
      fireEvent.click(screen.getByRole('button', { name: 'Raise ticket' }));
      expect(await screen.findByText('Choose the module the problem is in.')).toBeTruthy();
      expect(screen.getByText('Describe the problem in 10 to 4000 characters.')).toBeTruthy();
      expect(api.createTicket).not.toHaveBeenCalled();
    });

    it('refuses a file of the wrong type or over 10 MB before uploading', async () => {
      const api = makeApi();
      renderScreen(api);
      attach(file('setup.exe', 'application/x-msdownload'));
      expect(
        await screen.findByText('setup.exe is not a PNG, JPEG, PDF or plain text file.'),
      ).toBeTruthy();
      attach(file('big.pdf', 'application/pdf', 10 * 1024 * 1024 + 1));
      expect(await screen.findByText('big.pdf is larger than 10 MB.')).toBeTruthy();
      expect(api.uploadAttachment).not.toHaveBeenCalled();
    });

    it('takes at most five attachments', async () => {
      const api = makeApi();
      renderScreen(api);
      attach(...['1', '2', '3', '4', '5', '6'].map((n) => file(`${n}.txt`, 'text/plain')));
      expect(await screen.findByText('A ticket can have at most 5 attachments.')).toBeTruthy();
      await waitFor(() => {
        expect(api.uploadAttachment).toHaveBeenCalledTimes(5);
      });
    });

    it('keeps the draft and its attachments when another tab is opened and closed', async () => {
      renderScreen(makeApi());
      await choose('Module', 'Workforce');
      writeDescription('The leave form fails on save.');
      attach(file('error.png', 'image/png'));
      expect(await screen.findByRole('button', { name: 'Remove error.png' })).toBeTruthy();
      fireEvent.click(screen.getByRole('tab', { name: 'My tickets' }));
      await screen.findByText('TKT26/1001/42');
      fireEvent.click(screen.getByRole('tab', { name: 'Raise a ticket' }));
      expect(
        (screen.getByLabelText('What happened', { exact: false }) as HTMLTextAreaElement).value,
      ).toBe('The leave form fails on save.');
      expect(screen.getByRole('button', { name: 'Remove error.png' })).toBeTruthy();
    });

    it('reports a draft, and asks before the page is left', async () => {
      const onDirtyChange = vi.fn();
      const onLeavingStay = vi.fn();
      const onLeavingLeave = vi.fn();
      const props = {
        api: makeApi(),
        grants: REQUESTER,
        modules: MODULES,
        onDirtyChange,
        onLeavingStay,
        onLeavingLeave,
      };
      const { rerender } = render(
        <UiKitProvider>
          <SupportScreen {...props} />
        </UiKitProvider>,
      );
      writeDescription('Something broke');
      expect(onDirtyChange).toHaveBeenLastCalledWith(true);
      fireEvent.click(screen.getByRole('tab', { name: 'My tickets' }));
      rerender(
        <UiKitProvider>
          <SupportScreen {...props} leaving />
        </UiKitProvider>,
      );
      // The draft is shown, so a refusal from saving in the dialog is seen.
      expect(
        screen.getByRole('tab', { name: 'Raise a ticket' }).getAttribute('aria-selected'),
      ).toBe('true');
      fireEvent.click(await screen.findByRole('button', { name: 'Stay here' }));
      expect(onLeavingStay).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
      expect(onLeavingLeave).toHaveBeenCalledTimes(1);
      expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    });

    it('sends one ticket when Raise ticket is clicked twice', async () => {
      let finish: () => void = () => undefined;
      const api = makeApi({
        createTicket: vi.fn<SupportApi['createTicket']>().mockImplementation(
          () =>
            new Promise((resolve) => {
              finish = () => {
                resolve({ ok: true, data: ticket({ number: 'TKT26/1001/43' }) });
              };
            }),
        ),
      });
      renderScreen(api);
      await choose('Module', 'Workforce');
      writeDescription('The leave form fails on save.');
      const form = screen.getByRole('form', { name: 'Raise a ticket' });
      fireEvent.submit(form);
      fireEvent.submit(form);
      expect(api.createTicket).toHaveBeenCalledTimes(1);
      await act(async () => {
        finish();
        await Promise.resolve();
      });
    });

    it('keeps the draft when the ticket is refused, with the message on its field', async () => {
      const api = makeApi({
        createTicket: vi.fn<SupportApi['createTicket']>().mockResolvedValue({
          ok: false,
          failure: {
            code: 'WRITE-001',
            message: 'Invalid',
            fields: [
              { field: 'description', message: 'Say what you were doing.' },
              { field: 'attachmentIds', message: 'An attachment has expired.' },
            ],
          },
        }),
      });
      renderScreen(api);
      await choose('Module', 'Workforce');
      writeDescription('The leave form fails on save.');
      fireEvent.click(screen.getByRole('button', { name: 'Raise ticket' }));
      expect(await screen.findByText('Say what you were doing.')).toBeTruthy();
      expect(screen.getByText('An attachment has expired.')).toBeTruthy();
      expect(
        (screen.getByLabelText('What happened', { exact: false }) as HTMLTextAreaElement).value,
      ).toBe('The leave form fails on save.');
    });

    it('gives two files with the same name their own attachments', async () => {
      let count = 0;
      const api = makeApi({
        uploadAttachment: vi.fn<SupportApi['uploadAttachment']>().mockImplementation((upload) => {
          count += 1;
          return Promise.resolve({
            ok: true,
            data: {
              id: `id-${String(count)}`,
              name: upload.name,
              size: 1,
              contentType: upload.type,
            },
          });
        }),
      });
      renderScreen(api);
      await choose('Module', 'Workforce');
      writeDescription('The leave form fails on save.');
      attach(file('shot.png', 'image/png'), file('shot.png', 'image/png'));
      await waitFor(() => {
        expect(screen.getAllByRole('button', { name: 'Remove shot.png' })).toHaveLength(2);
      });
      fireEvent.click(screen.getByRole('button', { name: 'Raise ticket' }));
      await waitFor(() => {
        expect(api.createTicket).toHaveBeenCalledWith(
          expect.objectContaining({ attachmentIds: ['id-1', 'id-2'] }),
        );
      });
    });

    it('takes no more files while uploads run, so the limit holds', async () => {
      const api = makeApi({
        uploadAttachment: vi
          .fn<SupportApi['uploadAttachment']>()
          .mockImplementation(() => new Promise(() => undefined)),
      });
      renderScreen(api);
      attach(file('1.txt', 'text/plain'));
      const input = screen.getByLabelText('Attachments', { selector: 'input' });
      await waitFor(() => {
        expect((input as HTMLInputElement).disabled).toBe(true);
      });
      expect(screen.getByText('Attachments still uploading: 1')).toBeTruthy();
    });

    it('says which file failed to upload and leaves it off the ticket', async () => {
      const api = makeApi({
        uploadAttachment: vi
          .fn<SupportApi['uploadAttachment']>()
          .mockResolvedValue({ ok: false, failure: { code: 'WRITE-001', message: 'no' } }),
      });
      renderScreen(api);
      attach(file('error.png', 'image/png'));
      expect(await screen.findByText('error.png could not be uploaded. Try again.')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Remove error.png' })).toBeNull();
    });
  });

  describe('the ticket list', () => {
    it('lists my tickets with their status and priority', async () => {
      const api = makeApi();
      renderScreen(api);
      fireEvent.click(screen.getByRole('tab', { name: 'My tickets' }));
      expect(await screen.findByText('TKT26/1001/42')).toBeTruthy();
      expect(api.listTickets).toHaveBeenLastCalledWith({
        scope: 'mine',
        status: undefined,
        page: 1,
        pageSize: 25,
      });
      expect(screen.getByText('Open')).toBeTruthy();
      expect(screen.getByText('High')).toBeTruthy();
      expect(screen.getByText('Workforce')).toBeTruthy();
      expect(screen.queryByText('E1001 · Asha Rao')).toBeNull();
    });

    it('filters by status', async () => {
      const api = makeApi();
      renderScreen(api);
      fireEvent.click(screen.getByRole('tab', { name: 'My tickets' }));
      await screen.findByText('TKT26/1001/42');
      await choose('Status', 'Resolved');
      await waitFor(() => {
        expect(api.listTickets).toHaveBeenLastCalledWith(
          expect.objectContaining({ scope: 'mine', status: 'resolved', page: 1 }),
        );
      });
    });

    it('opens a ticket with its context, attachments and history, and no status change', async () => {
      renderScreen(makeApi());
      fireEvent.click(screen.getByRole('tab', { name: 'My tickets' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Open TKT26/1001/42' }));
      const panel = screen.getByRole('dialog');
      expect(within(panel).getByText('workforce/leave')).toBeTruthy();
      expect(within(panel).getByText('error.png (2 KB)')).toBeTruthy();
      expect(within(panel).getByRole('list', { name: 'History' })).toBeTruthy();
      expect(within(panel).queryByRole('form', { name: 'Change status' })).toBeNull();
    });

    it('drops a late answer for an earlier filter', async () => {
      let answerFirst: (value: Awaited<ReturnType<SupportApi['listTickets']>>) => void = () =>
        undefined;
      const listTickets = vi
        .fn<SupportApi['listTickets']>()
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              answerFirst = resolve;
            }),
        )
        .mockResolvedValue({
          ok: true,
          data: { rows: [ticket({ id: 't2', number: 'TKT-NEW' })], total: 1 },
        });
      renderScreen(makeApi({ listTickets }));
      fireEvent.click(screen.getByRole('tab', { name: 'My tickets' }));
      await choose('Status', 'Open');
      expect(await screen.findByText('TKT-NEW')).toBeTruthy();
      await act(async () => {
        answerFirst({ ok: true, data: { rows: [ticket({ number: 'TKT-OLD' })], total: 1 } });
        await Promise.resolve();
      });
      expect(screen.queryByText('TKT-OLD')).toBeNull();
    });

    it('shows a module it does not know without its raw id', async () => {
      renderScreen(
        makeApi({
          listTickets: vi.fn<SupportApi['listTickets']>().mockResolvedValue({
            ok: true,
            data: { rows: [ticket({ module: 'food-ops' })], total: 1 },
          }),
        }),
      );
      fireEvent.click(screen.getByRole('tab', { name: 'My tickets' }));
      expect(await screen.findByText('Another module')).toBeTruthy();
      expect(screen.queryByText('food-ops')).toBeNull();
    });

    it('shows a retryable error', async () => {
      const listTickets = vi
        .fn<SupportApi['listTickets']>()
        .mockResolvedValueOnce({ ok: false, failure: { code: 'AUTH-005', message: 'no' } })
        .mockResolvedValue({ ok: true, data: { rows: [ticket()], total: 1 } });
      renderScreen(makeApi({ listTickets }));
      fireEvent.click(screen.getByRole('tab', { name: 'My tickets' }));
      expect(
        await screen.findByText('The tickets could not be loaded. Code AUTH-005'),
      ).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(await screen.findByText('TKT26/1001/42')).toBeTruthy();
    });
  });

  describe('the support desk', () => {
    it('is not offered without support.desk.view', () => {
      renderScreen(makeApi());
      expect(screen.queryByRole('tab', { name: 'Support desk' })).toBeNull();
    });

    it('lists every ticket with who raised it', async () => {
      const api = makeApi();
      renderScreen(api, DESK);
      fireEvent.click(screen.getByRole('tab', { name: 'Support desk' }));
      expect(await screen.findByText('E1001 · Asha Rao')).toBeTruthy();
      expect(api.listTickets).toHaveBeenLastCalledWith(expect.objectContaining({ scope: 'all' }));
    });

    it('changes a status with a note and the version read', async () => {
      const api = makeApi();
      renderScreen(api, DESK);
      fireEvent.click(screen.getByRole('tab', { name: 'Support desk' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Open TKT26/1001/42' }));
      await choose('New status', 'In progress');
      fireEvent.change(screen.getByLabelText('Note', { exact: false }), {
        target: { value: ' Looking into it ' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save status' }));
      await waitFor(() => {
        expect(api.changeStatus).toHaveBeenCalledWith('t1', {
          status: 'in-progress',
          note: 'Looking into it',
          version: 1,
        });
      });
      expect(await screen.findByText('Ticket TKT26/1001/42 was updated.')).toBeTruthy();
    });

    it('asks for a different status before saving', async () => {
      const api = makeApi();
      renderScreen(api, DESK);
      fireEvent.click(screen.getByRole('tab', { name: 'Support desk' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Open TKT26/1001/42' }));
      fireEvent.click(screen.getByRole('button', { name: 'Save status' }));
      expect(await screen.findByText('Choose a different status.')).toBeTruthy();
      expect(api.changeStatus).not.toHaveBeenCalled();
    });

    function conflictWith(server: unknown) {
      return {
        ok: false as const,
        failure: {
          code: 'WRITE-003',
          message: 'Someone saved first',
          conflict: {
            version: 2,
            changedBy: { type: 'user' as const, displayName: 'Ravi Kumar' },
            changedAt: '2026-11-22T05:00:00.000Z',
            server,
          },
        },
      };
    }

    const CLOSED_BY_RAVI = ticket({
      status: 'closed',
      version: 2,
      history: [
        { at: '2026-11-21T09:14:00.000Z', status: 'open', note: null, by: 'Asha Rao' },
        {
          at: '2026-11-22T05:00:00.000Z',
          status: 'closed',
          note: 'Duplicate of TKT26/1001/40',
          by: 'Ravi Kumar',
        },
      ],
    });

    it('after a conflict shows the ticket as it now is, keeps the status and note, and saves on its version', async () => {
      const changeStatus = vi
        .fn<SupportApi['changeStatus']>()
        .mockResolvedValueOnce(conflictWith(CLOSED_BY_RAVI))
        .mockResolvedValueOnce({ ok: true, data: ticket({ status: 'resolved', version: 3 }) });
      const api = makeApi({ changeStatus });
      renderScreen(api, DESK);
      fireEvent.click(screen.getByRole('tab', { name: 'Support desk' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Open TKT26/1001/42' }));
      await choose('New status', 'Resolved');
      fireEvent.change(screen.getByLabelText('Note', { exact: false }), {
        target: { value: 'Fixed in the latest release' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Save status' }));
      expect(await screen.findByText(/Ravi Kumar updated this ticket on/)).toBeTruthy();
      const panel = screen.getByRole('dialog');
      expect(await within(panel).findByText('Duplicate of TKT26/1001/40')).toBeTruthy();
      expect(within(panel).getByText(/· Closed · Ravi Kumar/)).toBeTruthy();
      expect((screen.getByLabelText('Note', { exact: false }) as HTMLTextAreaElement).value).toBe(
        'Fixed in the latest release',
      );
      fireEvent.click(screen.getByRole('button', { name: 'Save status' }));
      await waitFor(() => {
        expect(changeStatus).toHaveBeenLastCalledWith('t1', {
          status: 'resolved',
          note: 'Fixed in the latest release',
          version: 2,
        });
      });
    });

    it('after a conflict without the ticket, reads the list again and shows the fresh row', async () => {
      const listTickets = vi
        .fn<SupportApi['listTickets']>()
        .mockResolvedValueOnce({ ok: true, data: { rows: [ticket()], total: 1 } })
        .mockResolvedValue({ ok: true, data: { rows: [CLOSED_BY_RAVI], total: 1 } });
      const changeStatus = vi
        .fn<SupportApi['changeStatus']>()
        .mockResolvedValueOnce(conflictWith(null));
      renderScreen(makeApi({ listTickets, changeStatus }), DESK);
      fireEvent.click(screen.getByRole('tab', { name: 'Support desk' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Open TKT26/1001/42' }));
      await choose('New status', 'Resolved');
      fireEvent.click(screen.getByRole('button', { name: 'Save status' }));
      expect(await screen.findByText(/close the ticket and open it again/)).toBeTruthy();
      const panel = await screen.findByRole('dialog');
      expect(await within(panel).findByText('Duplicate of TKT26/1001/40')).toBeTruthy();
    });

    it('refuses a status the newer ticket already has', async () => {
      const changeStatus = vi
        .fn<SupportApi['changeStatus']>()
        .mockResolvedValueOnce(conflictWith(CLOSED_BY_RAVI));
      renderScreen(makeApi({ changeStatus }), DESK);
      fireEvent.click(screen.getByRole('tab', { name: 'Support desk' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Open TKT26/1001/42' }));
      await choose('New status', 'Closed');
      fireEvent.click(screen.getByRole('button', { name: 'Save status' }));
      expect(await screen.findByText('Duplicate of TKT26/1001/40')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Save status' }));
      expect(await screen.findByText('Choose a different status.')).toBeTruthy();
      expect(changeStatus).toHaveBeenCalledTimes(1);
    });

    it('stays closed when the panel is closed while a status save runs', async () => {
      let finish: () => void = () => undefined;
      const changeStatus = vi.fn<SupportApi['changeStatus']>().mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = () => {
              resolve({ ok: true, data: ticket({ status: 'in-progress', version: 2 }) });
            };
          }),
      );
      renderScreen(makeApi({ changeStatus }), DESK);
      fireEvent.click(screen.getByRole('tab', { name: 'Support desk' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Open TKT26/1001/42' }));
      await choose('New status', 'In progress');
      fireEvent.click(screen.getByRole('button', { name: 'Save status' }));
      fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[0] as HTMLElement);
      await act(async () => {
        finish();
        await Promise.resolve();
      });
      expect(await screen.findByText('Ticket TKT26/1001/42 was updated.')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Save status' })).toBeNull();
    });

    it('shows a history status it does not know without its raw code', async () => {
      renderScreen(
        makeApi({
          listTickets: vi.fn<SupportApi['listTickets']>().mockResolvedValue({
            ok: true,
            data: {
              rows: [
                ticket({
                  history: [
                    { at: '2026-11-21T09:14:00.000Z', status: 'toString', note: null, by: 'Bot' },
                  ],
                }),
              ],
              total: 1,
            },
          }),
        }),
        DESK,
      );
      fireEvent.click(screen.getByRole('tab', { name: 'Support desk' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Open TKT26/1001/42' }));
      expect(await screen.findByText(/· Another status · Bot/)).toBeTruthy();
    });

    it('is not offered on support.desk.view without support.tickets.view', () => {
      renderScreen(makeApi(), [
        { module: 'support', menu: 'tickets', actions: ['save'] },
        { module: 'support', menu: 'desk', actions: ['view', 'edit'] },
      ]);
      expect(screen.queryByRole('tab', { name: 'Support desk' })).toBeNull();
    });

    it('without support.desk.edit shows tickets but no status change', async () => {
      renderScreen(makeApi(), DESK_VIEW_ONLY);
      fireEvent.click(screen.getByRole('tab', { name: 'Support desk' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Open TKT26/1001/42' }));
      expect(screen.queryByRole('button', { name: 'Save status' })).toBeNull();
    });
  });

  it('without any support right says so', () => {
    renderScreen(makeApi(), []);
    expect(screen.getByText('You do not have access to support tickets.')).toBeTruthy();
  });
});
