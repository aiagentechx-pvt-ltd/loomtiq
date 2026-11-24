import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { NoticeScreen, type Notice, type NoticeApi } from '@loomtiq/access/ui';

const FULL = [{ module: 'access', menu: 'notices', actions: ['view', 'save', 'edit'] }];
const VIEW_ONLY = [{ module: 'access', menu: 'notices', actions: ['view'] }];

function notice(overrides: Partial<Notice> = {}): Notice {
  return {
    id: 'n1',
    text: 'Planned maintenance on Sunday',
    validFrom: '2026-11-20T00:00:00.000Z',
    validTo: '2026-12-01T00:00:00.000Z',
    application: null,
    version: 3,
    ...overrides,
  };
}

function makeApi(overrides: Partial<NoticeApi> = {}): NoticeApi {
  return {
    listNotices: vi
      .fn<NoticeApi['listNotices']>()
      .mockResolvedValue({ ok: true, data: [notice()] }),
    createNotice: vi
      .fn<NoticeApi['createNotice']>()
      .mockResolvedValue({ ok: true, data: notice({ id: 'n2', version: 1 }) }),
    updateNotice: vi
      .fn<NoticeApi['updateNotice']>()
      .mockResolvedValue({ ok: true, data: notice({ version: 4 }) }),
    listApplications: vi.fn<NoticeApi['listApplications']>().mockResolvedValue({
      ok: true,
      data: [
        { id: 'web', name: 'Web' },
        { id: 'mobile', name: 'Field app' },
      ],
    }),
    ...overrides,
  };
}

function renderScreen(api: NoticeApi, grants = FULL, timeZone = 'UTC') {
  return render(
    <UiKitProvider timeZone={timeZone}>
      <NoticeScreen api={api} grants={grants} />
    </UiKitProvider>,
  );
}

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label, { exact: false }), { target: { value } });
}

function drawer(): HTMLElement {
  return screen.getByRole('dialog');
}

function dateInput(label: string): HTMLInputElement {
  return screen.getByLabelText(label, { exact: false, selector: 'input' });
}

/** Opens the date picker for `label` and clicks the day `iso` (`YYYY-MM-DD`). */
function pickDate(label: string, iso: string) {
  const input = dateInput(label);
  fireEvent.mouseDown(input);
  fireEvent.click(input);
  const cells = screen.getAllByTitle(iso);
  const cell = cells[cells.length - 1];
  if (!cell) {
    throw new Error(`no day ${iso}`);
  }
  fireEvent.click(cell);
}

describe('Sign-in notices screen', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-22T06:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows loading, then the notices with their application and inclusive last day', async () => {
    renderScreen(makeApi());
    expect(screen.getByText('Loading')).toBeTruthy();
    expect(await screen.findByText('Planned maintenance on Sunday')).toBeTruthy();
    expect(screen.getByText('Every application')).toBeTruthy();
    expect(screen.getByText('20 Nov 2026')).toBeTruthy();
    // validTo is the start of 1 Dec, so the last day shown is 30 Nov.
    expect(screen.getByText('30 Nov 2026')).toBeTruthy();
  });

  it('shows "No end date", and an unknown application without its raw id', async () => {
    const api = makeApi({
      listNotices: vi.fn<NoticeApi['listNotices']>().mockResolvedValue({
        ok: true,
        data: [notice({ validTo: null, application: 'kiosk' })],
      }),
    });
    renderScreen(api);
    expect(await screen.findByText('No end date')).toBeTruthy();
    expect(await screen.findByText('Another application')).toBeTruthy();
    expect(screen.queryByText('kiosk')).toBeNull();
  });

  it('says when the applications cannot be loaded', async () => {
    renderScreen(
      makeApi({
        listApplications: vi
          .fn<NoticeApi['listApplications']>()
          .mockResolvedValue({ ok: false, failure: { code: 'AUTH-005', message: 'no' } }),
      }),
    );
    expect(await screen.findByText(/The list of applications could not be loaded/)).toBeTruthy();
  });

  it('shows notice text as text, never as markup', async () => {
    const api = makeApi({
      listNotices: vi.fn<NoticeApi['listNotices']>().mockResolvedValue({
        ok: true,
        data: [notice({ text: '<img src=x onerror=alert(1)>' })],
      }),
    });
    const { container } = renderScreen(api);
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
  });

  it('asks for the tab the person picks, and drops a late answer for the old tab', async () => {
    let answerCurrent: (value: Awaited<ReturnType<NoticeApi['listNotices']>>) => void = () =>
      undefined;
    const listNotices = vi.fn<NoticeApi['listNotices']>().mockImplementation((state) =>
      state === 'current'
        ? new Promise((resolve) => {
            answerCurrent = resolve;
          })
        : Promise.resolve({ ok: true, data: [notice({ id: 's1', text: 'Scheduled one' })] }),
    );
    renderScreen(makeApi({ listNotices }));
    fireEvent.click(screen.getByRole('tab', { name: 'Scheduled' }));
    expect(await screen.findByText('Scheduled one')).toBeTruthy();
    await act(async () => {
      answerCurrent({ ok: true, data: [notice({ text: 'Current one' })] });
      await Promise.resolve();
    });
    expect(screen.queryByText('Current one')).toBeNull();
    expect(screen.getByText('Scheduled one')).toBeTruthy();
  });

  it('shows one create button on an empty list, and a retryable error', async () => {
    const empty = makeApi({
      listNotices: vi.fn<NoticeApi['listNotices']>().mockResolvedValue({ ok: true, data: [] }),
    });
    const first = renderScreen(empty);
    expect(await screen.findByText('There are no notices here.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'New notice' })).toHaveLength(1);
    first.unmount();

    const listNotices = vi
      .fn<NoticeApi['listNotices']>()
      .mockResolvedValueOnce({ ok: false, failure: { code: 'AUTH-005', message: 'no' } })
      .mockResolvedValueOnce({ ok: true, data: [notice()] });
    renderScreen(makeApi({ listNotices }));
    expect(await screen.findByText('The notices could not be loaded. Code AUTH-005')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Planned maintenance on Sunday')).toBeTruthy();
  });

  it('refuses empty text and text over 500 characters on the text field', async () => {
    const api = makeApi();
    renderScreen(api);
    fireEvent.click(await screen.findByRole('button', { name: 'New notice' }));

    fireEvent.click(within(drawer()).getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('Enter the notice text.')).toBeTruthy();

    type('Notice text', 'x'.repeat(501));
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('The notice text can be at most 500 characters.')).toBeTruthy();
    expect(api.createNotice).not.toHaveBeenCalled();
  });

  it('in Asia/Kolkata sends whole branch days, with the end as the start of the next day', async () => {
    const api = makeApi();
    renderScreen(api, FULL, 'Asia/Kolkata');
    fireEvent.click(await screen.findByRole('button', { name: 'New notice' }));
    type('Notice text', 'Back online on the 25th');
    pickDate('First day', '2026-11-25');
    pickDate('Last day', '2026-11-25');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(api.createNotice).toHaveBeenCalledTimes(1);
    });
    expect(api.createNotice).toHaveBeenCalledWith({
      text: 'Back online on the 25th',
      validFrom: '2026-11-24T18:30:00.000Z',
      validTo: '2026-11-25T18:30:00.000Z',
      application: null,
    });
  });

  it('in Asia/Kolkata opens a notice on the branch days it was saved with', async () => {
    const api = makeApi({
      listNotices: vi.fn<NoticeApi['listNotices']>().mockResolvedValue({
        ok: true,
        data: [
          notice({ validFrom: '2026-11-19T18:30:00.000Z', validTo: '2026-11-30T18:30:00.000Z' }),
        ],
      }),
    });
    renderScreen(api, FULL, 'Asia/Kolkata');
    expect(await screen.findByText('20 Nov 2026')).toBeTruthy();
    expect(screen.getByText('30 Nov 2026')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(dateInput('First day').value).toBe('20 Nov 2026');
    expect(dateInput('Last day').value).toBe('30 Nov 2026');
    type('Notice text', 'Moved');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(api.updateNotice).toHaveBeenCalledWith(
        'n1',
        expect.objectContaining({
          validFrom: '2026-11-19T18:30:00.000Z',
          validTo: '2026-11-30T18:30:00.000Z',
        }),
      );
    });
  });

  it('refuses a last day before the first day, on the last-day field', async () => {
    const api = makeApi();
    renderScreen(api);
    fireEvent.click(await screen.findByRole('button', { name: 'New notice' }));
    type('Notice text', 'Hello');
    pickDate('First day', '2026-11-25');
    pickDate('Last day', '2026-11-24');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('The last day must not be before the first day.')).toBeTruthy();
    expect(api.createNotice).not.toHaveBeenCalled();
  });

  it('creates a notice for every application, starting today, and refreshes the list', async () => {
    const api = makeApi();
    renderScreen(api);
    fireEvent.click(await screen.findByRole('button', { name: 'New notice' }));
    type('Notice text', '  Back online at 6 pm  ');
    expect(screen.getByText('19 of 500 characters')).toBeTruthy();
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Create' }));
    await waitFor(() => {
      expect(api.createNotice).toHaveBeenCalledTimes(1);
    });
    expect(api.createNotice).toHaveBeenCalledWith({
      text: 'Back online at 6 pm',
      validFrom: '2026-11-22T00:00:00.000Z',
      validTo: null,
      application: null,
    });
    expect(await screen.findByText('The notice was created.')).toBeTruthy();
    expect(vi.mocked(api.listNotices).mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('sends one request when Create is clicked twice', async () => {
    let finish: () => void = () => undefined;
    const api = makeApi({
      createNotice: vi.fn<NoticeApi['createNotice']>().mockImplementation(
        () =>
          new Promise((resolve) => {
            finish = () => {
              resolve({ ok: true, data: notice({ id: 'n2' }) });
            };
          }),
      ),
    });
    renderScreen(api);
    fireEvent.click(await screen.findByRole('button', { name: 'New notice' }));
    type('Notice text', 'Hello there');
    const form = document.getElementById('notice-form') as HTMLFormElement;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(api.createNotice).toHaveBeenCalledTimes(1);
    // The button stays while saving, so keyboard focus is not dropped to the page.
    expect(screen.getByRole('button', { name: 'Create' })).toBeTruthy();
    await act(async () => {
      finish();
      await Promise.resolve();
    });
  });

  it('saves an edit with the version it read', async () => {
    const api = makeApi();
    renderScreen(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    type('Notice text', 'Maintenance moved to Monday');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(api.updateNotice).toHaveBeenCalledTimes(1);
    });
    expect(api.updateNotice).toHaveBeenCalledWith(
      'n1',
      expect.objectContaining({ text: 'Maintenance moved to Monday', version: 3 }),
    );
    expect(await screen.findByText('The notice was saved.')).toBeTruthy();
  });

  it('shows a server field message on that field, with no extra summary', async () => {
    const api = makeApi({
      createNotice: vi.fn<NoticeApi['createNotice']>().mockResolvedValue({
        ok: false,
        failure: {
          code: 'WRITE-001',
          message: 'Invalid input',
          fields: [{ field: 'application', message: 'Choose a known application.' }],
        },
      }),
    });
    renderScreen(api);
    fireEvent.click(await screen.findByRole('button', { name: 'New notice' }));
    type('Notice text', 'Hello');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Create' }));
    const message = await screen.findByText('Choose a known application.');
    const field = screen.getByRole('combobox', { name: 'Application' });
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(message).toBeTruthy();
    expect(screen.queryByText('Invalid input')).toBeNull();
  });

  it('keeps what was typed when someone else saved first, and saves on their version', async () => {
    const updateNotice = vi
      .fn<NoticeApi['updateNotice']>()
      .mockResolvedValueOnce({
        ok: false,
        failure: {
          code: 'WRITE-003',
          message: 'Someone saved first',
          conflict: {
            version: 4,
            changedBy: { type: 'user', displayName: 'Ravi Kumar' },
            changedAt: '2026-11-22T05:00:00.000Z',
            server: null,
          },
        },
      })
      .mockResolvedValueOnce({ ok: true, data: notice({ version: 5 }) });
    const api = makeApi({ updateNotice });
    renderScreen(api);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    type('Notice text', 'Mine');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Save' }));
    expect(
      await screen.findByText(/Ravi Kumar saved this notice while you were editing/),
    ).toBeTruthy();
    expect(
      (screen.getByLabelText('Notice text', { exact: false }) as HTMLTextAreaElement).value,
    ).toBe('Mine');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(updateNotice).toHaveBeenLastCalledWith(
        'n1',
        expect.objectContaining({ text: 'Mine', version: 4 }),
      );
    });
  });

  it('asks before closing a drawer with unsaved changes', async () => {
    renderScreen(makeApi());
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    type('Notice text', 'Changed');
    fireEvent.click(within(drawer()).getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Unsaved changes')).toBeTruthy();
  });

  it('without save or edit rights shows no create button and a read-only drawer', async () => {
    const api = makeApi();
    renderScreen(api, VIEW_ONLY);
    await screen.findByText('Planned maintenance on Sunday');
    expect(screen.queryByRole('button', { name: 'New notice' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'View' }));
    expect(within(drawer()).getByText('Notice')).toBeTruthy();
    expect(within(drawer()).queryByRole('button', { name: 'Save' })).toBeNull();
    expect(dateInput('First day').disabled).toBe(true);
    expect(dateInput('Last day').disabled).toBe(true);
    expect(api.updateNotice).not.toHaveBeenCalled();
  });
});
