import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import {
  SecurityLogScreen,
  securityRangeProblem,
  type SecurityEvent,
  type SecurityEventQuery,
  type SecurityLogApi,
} from '@loomtiq/access/ui';
import { settleGrid, stubGridViewport } from '../../test/grid-layout';

const VIEW = [{ module: 'audit', menu: 'security-events', actions: ['view'] }];

beforeAll(() => {
  stubGridViewport();
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-22T06:00:00.000Z'));
});

afterEach(async () => {
  vi.useRealTimers();
  await settleGrid();
});

afterAll(() => {
  vi.useRealTimers();
});

function event(overrides: Partial<SecurityEvent> = {}): SecurityEvent {
  return {
    id: 'e1',
    at: '2026-11-21T09:14:00.000Z',
    employeeCode: 'E1001',
    employeeName: 'Asha Rao',
    activity: 'branch-change',
    detail: 'Branch changed to Riverside',
    changes: [{ label: 'Branch', before: 'Harbourtown', after: 'Riverside' }],
    client: { ip: '10.0.0.4', userAgent: 'Firefox' },
    ...overrides,
  };
}

function makeApi(rows: SecurityEvent[] = [event()], total = rows.length): SecurityLogApi {
  return {
    listEvents: vi
      .fn<SecurityLogApi['listEvents']>()
      .mockResolvedValue({ ok: true, data: { rows, total } }),
  };
}

function renderScreen(api: SecurityLogApi, grants = VIEW, timeZone = 'Asia/Kolkata') {
  return render(
    <UiKitProvider timeZone={timeZone}>
      <SecurityLogScreen api={api} grants={grants} />
    </UiKitProvider>,
  );
}

function lastQuery(api: SecurityLogApi): SecurityEventQuery {
  const calls = vi.mocked(api.listEvents).mock.calls;
  const last = calls[calls.length - 1];
  if (!last) {
    throw new Error('no query');
  }
  return last[0];
}

function pickDate(label: string, iso: string) {
  const input = screen.getByLabelText(label, { exact: false, selector: 'input' });
  fireEvent.mouseDown(input);
  fireEvent.click(input);
  const cells = screen.getAllByTitle(iso);
  const cell = cells[cells.length - 1];
  if (!cell) {
    throw new Error(`no day ${iso}`);
  }
  fireEvent.click(cell);
}

describe('security range', () => {
  it('takes 92 days counting both ends, and refuses 93', () => {
    expect(securityRangeProblem('2026-01-01', '2026-04-02')).toBeNull();
    expect(securityRangeProblem('2026-01-01', '2026-04-03')).toBe('audit.security.error.range');
  });

  it('takes a single day, and refuses a last day before the first or a missing day', () => {
    expect(securityRangeProblem('2026-11-22', '2026-11-22')).toBeNull();
    expect(securityRangeProblem('2026-11-22', '2026-11-21')).toBe('audit.security.error.order');
    expect(securityRangeProblem('', '2026-11-21')).toBe('audit.security.error.datesRequired');
  });
});

describe('Security audit log', () => {
  it('starts on the last seven branch days, from the first midnight to the end of today', async () => {
    const api = makeApi();
    renderScreen(api);
    expect(await screen.findByText('Branch changed to Riverside')).toBeTruthy();
    expect(lastQuery(api)).toEqual({
      from: '2026-11-15T18:30:00.000Z',
      to: '2026-11-22T18:29:59.999Z',
      employeeCode: undefined,
      activity: undefined,
      page: 1,
      pageSize: 50,
    });
  });

  it('says it is read only, for administrators too', async () => {
    renderScreen(makeApi());
    expect(await screen.findByRole('heading', { name: 'Security audit log' })).toBeTruthy();
    expect(screen.getByText('Read only')).toBeTruthy();
    expect(
      screen.getByText('No one can change or delete an entry, administrators included.'),
    ).toBeTruthy();
  });

  it('names an unknown code only for a failed sign-in', async () => {
    renderScreen(
      makeApi([
        event({ id: 'f', employeeCode: null, employeeName: null, activity: 'failed-login' }),
        event({
          id: 'a',
          employeeCode: null,
          employeeName: null,
          activity: 'access-change',
          detail: 'Rights of role Clerk changed',
        }),
      ]),
    );
    expect(await screen.findByText('Unknown employee code')).toBeTruthy();
    expect(screen.getAllByText('Unknown employee code')).toHaveLength(1);
    expect(screen.getByText('Rights of role Clerk changed')).toBeTruthy();
  });

  it('filters by employee code and activity together when applied', async () => {
    const api = makeApi();
    renderScreen(api);
    await screen.findByText('Branch changed to Riverside');
    fireEvent.change(screen.getByLabelText('Employee code', { selector: 'input' }), {
      target: { value: ' E1001 ' },
    });
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Activity' }));
    fireEvent.click(await screen.findByTitle('Password change'));
    expect(vi.mocked(api.listEvents).mock.calls).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => {
      expect(lastQuery(api)).toEqual(
        expect.objectContaining({ employeeCode: 'E1001', activity: 'password-change', page: 1 }),
      );
    });
  });

  it('applies the filters on Enter in the employee code', async () => {
    const api = makeApi();
    renderScreen(api);
    await screen.findByText('Branch changed to Riverside');
    const input = screen.getByLabelText('Employee code', { selector: 'input' });
    fireEvent.change(input, { target: { value: 'E2' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => {
      expect(lastQuery(api).employeeCode).toBe('E2');
    });
  });

  it('does not apply on Enter in the activity or date pickers, which only pick', async () => {
    const api = makeApi();
    renderScreen(api);
    await screen.findByText('Branch changed to Riverside');
    // A pending change, so applying on these keys would send a request.
    fireEvent.change(screen.getByLabelText('Employee code', { selector: 'input' }), {
      target: { value: 'E9' },
    });
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Activity' }), { key: 'Enter' });
    fireEvent.keyDown(screen.getByLabelText('First day', { exact: false, selector: 'input' }), {
      key: 'Enter',
    });
    fireEvent.keyDown(screen.getByLabelText('Last day', { exact: false, selector: 'input' }), {
      key: 'Enter',
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(vi.mocked(api.listEvents).mock.calls).toHaveLength(1);
  });

  it('names the event on each Details button, and an unknown activity plainly', async () => {
    renderScreen(
      makeApi([
        event({ id: 'a', activity: 'login' }),
        event({ id: 'b', activity: 'something-new' as SecurityEvent['activity'] }),
      ]),
    );
    expect(await screen.findByRole('button', { name: /^Details: Sign-in, .*2026/ })).toBeTruthy();
    expect(screen.getByText('Other activity')).toBeTruthy();
    expect(screen.queryByText('something-new')).toBeNull();
  });

  it('refuses a last day before the first day, on the last-day field', async () => {
    const api = makeApi();
    renderScreen(api);
    await screen.findByText('Branch changed to Riverside');
    pickDate('First day', '2026-11-20');
    pickDate('Last day', '2026-11-19');
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(await screen.findByText('The last day must not be before the first day.')).toBeTruthy();
    expect(vi.mocked(api.listEvents).mock.calls).toHaveLength(1);
  });

  it('pages forward, and goes back to page one when the page size changes', async () => {
    const api = makeApi([event()], 120);
    renderScreen(api);
    expect(await screen.findByText('1–50 of 120 events')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => {
      expect(lastQuery(api).page).toBe(2);
    });
    fireEvent.change(screen.getByRole('combobox', { name: 'Page size' }), {
      target: { value: '100' },
    });
    await waitFor(() => {
      expect(lastQuery(api)).toEqual(expect.objectContaining({ page: 1, pageSize: 100 }));
    });
  });

  it('drops a late answer to an earlier request', async () => {
    let answerFirst: (value: Awaited<ReturnType<SecurityLogApi['listEvents']>>) => void = () =>
      undefined;
    const listEvents = vi
      .fn<SecurityLogApi['listEvents']>()
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answerFirst = resolve;
          }),
      )
      .mockResolvedValue({
        ok: true,
        data: { rows: [event({ id: 'new', detail: 'Newer answer' })], total: 1 },
      });
    renderScreen({ listEvents });
    fireEvent.change(screen.getByLabelText('Employee code', { selector: 'input' }), {
      target: { value: 'E9' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(await screen.findByText('Newer answer')).toBeTruthy();
    await act(async () => {
      answerFirst({ ok: true, data: { rows: [event({ detail: 'Older answer' })], total: 1 } });
      await Promise.resolve();
    });
    expect(screen.queryByText('Older answer')).toBeNull();
  });

  it('shows the before and after values, and the client, in the detail panel', async () => {
    renderScreen(
      makeApi([
        event({
          changes: [
            { label: 'Branch', before: 'Harbourtown', after: 'Riverside' },
            { label: 'View roles', before: null, after: 'Yes' },
          ],
        }),
      ]),
    );
    fireEvent.click(await screen.findByRole('button', { name: /^Details: / }));
    const panel = screen.getByRole('dialog');
    const changes = within(panel).getByRole('table', { name: 'Before and after' });
    const branch = within(changes).getByRole('rowheader', { name: 'Branch' }).closest('tr');
    expect(within(branch as HTMLElement).getByText('Harbourtown')).toBeTruthy();
    expect(within(branch as HTMLElement).getByText('Riverside')).toBeTruthy();
    const roles = within(changes).getByRole('rowheader', { name: 'View roles' }).closest('tr');
    expect(within(roles as HTMLElement).getByText('—')).toBeTruthy();
    expect(within(panel).getByText('10.0.0.4')).toBeTruthy();
    expect(within(panel).getByText('Firefox')).toBeTruthy();
    expect(within(panel).queryByRole('button', { name: /Save|Delete|Edit/ })).toBeNull();
    expect(within(panel).queryByRole('textbox')).toBeNull();
  });

  it('says when an event records no changed values', async () => {
    renderScreen(makeApi([event({ activity: 'login', changes: [] })]));
    fireEvent.click(await screen.findByRole('button', { name: /^Details: / }));
    expect(
      within(screen.getByRole('dialog')).getByText('This event records no changed values.'),
    ).toBeTruthy();
  });

  it('shows the empty state and a retryable error', async () => {
    const first = renderScreen(makeApi([]));
    expect(await screen.findByText('No events match these filters.')).toBeTruthy();
    first.unmount();

    const listEvents = vi
      .fn<SecurityLogApi['listEvents']>()
      .mockResolvedValueOnce({ ok: false, failure: { code: 'WRITE-001', message: 'range' } })
      .mockResolvedValueOnce({ ok: true, data: { rows: [event()], total: 1 } });
    renderScreen({ listEvents });
    expect(
      await screen.findByText('The audit log could not be loaded. Code WRITE-001'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Branch changed to Riverside')).toBeTruthy();
  });

  it('without the view right asks for nothing', async () => {
    const api = makeApi();
    renderScreen(api, []);
    expect(
      await screen.findByText('You do not have access to the security audit log.'),
    ).toBeTruthy();
    expect(api.listEvents).not.toHaveBeenCalled();
  });
});
