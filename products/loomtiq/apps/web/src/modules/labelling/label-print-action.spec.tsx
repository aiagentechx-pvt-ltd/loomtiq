import type { ReactNode } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { makeApi, SUBJECT_ID } from './labelling-fixtures';
import { packageLabelPrintAction, stockLabelPrintAction } from './label-print-action';

afterEach(cleanup);

function menuOf(...actions: [menu: 'print' | 'reprint', action: 'save'][]): MenuResponse {
  return {
    user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 'tenant-1' },
    activeBranchId: null,
    assignment: { level: 'corporate' },
    branches: [],
    menus: actions.map(([menu, action]) => ({ module: 'labelling', menu, actions: [action] })),
    accessExpiresAt: null,
  };
}

const reasons = [{ code: 'label_lost', label: 'Label lost' }];

function printingOf(api = makeApi()) {
  return { api, readReasons: vi.fn().mockResolvedValue(reasons) };
}

function show(node: ReactNode) {
  render(<UiKitProvider timeZone="UTC">{node}</UiKitProvider>);
}

async function confirmPrint(api: ReturnType<typeof makeApi>) {
  const dialog = await screen.findByRole('dialog');
  const confirm = await within(dialog).findByRole('button', { name: 'Print' });
  await waitFor(() => {
    expect((confirm as HTMLButtonElement).disabled).toBe(false);
  });
  fireEvent.click(confirm);
  await waitFor(() => {
    expect(api.print).toHaveBeenCalledTimes(1);
  });
}

describe('#924 print slots', () => {
  it('#924 TC4 the package slot prints the packages as declared_package subjects', async () => {
    const printing = printingOf();
    const action = packageLabelPrintAction(menuOf(['print', 'save']), printing);
    show(action?.({ packageIds: [SUBJECT_ID], kind: 'unit_face' }));
    fireEvent.click(screen.getByRole('button', { name: 'Print on Zebra: Unit label' }));
    await confirmPrint(printing.api);
    expect(printing.api.print).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'unit_face',
        subjects: [{ kind: 'declared_package', id: SUBJECT_ID }],
      }),
    );
  });

  it('#924 TC5 the stock slot prints a unit label for a handling unit and a bin label for a place', async () => {
    const printing = printingOf();
    const action = stockLabelPrintAction(menuOf(['print', 'save']), printing);
    show(
      <>
        {action?.({ subjectIds: [SUBJECT_ID], kind: 'unit_face' })}
        {action?.({ subjectIds: [SUBJECT_ID], kind: 'bin' })}
      </>,
    );
    expect(screen.getByRole('button', { name: 'Print on Zebra: Unit label' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Print on Zebra: Bin label' }));
    await confirmPrint(printing.api);
    expect(printing.api.print).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'bin', subjects: [{ kind: 'place', id: SUBJECT_ID }] }),
    );
  });

  it('#924 TC5 the stock slot prints a unit label for a handling_unit subject', async () => {
    const printing = printingOf();
    const action = stockLabelPrintAction(menuOf(['print', 'save']), printing);
    show(action?.({ subjectIds: [SUBJECT_ID], kind: 'unit_face' }));
    fireEvent.click(screen.getByRole('button', { name: 'Print on Zebra: Unit label' }));
    await confirmPrint(printing.api);
    expect(printing.api.print).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'unit_face',
        subjects: [{ kind: 'handling_unit', id: SUBJECT_ID }],
      }),
    );
  });

  it('#924 TC2 gives no slot action to a person with neither print key', () => {
    expect(packageLabelPrintAction(menuOf(), printingOf())).toBeUndefined();
    expect(stockLabelPrintAction(null, printingOf())).toBeUndefined();
  });

  it('#924 TC6 Reprint on Zebra reads the reasons, asks for one and posts a reprint', async () => {
    const printing = printingOf();
    const action = stockLabelPrintAction(menuOf(['reprint', 'save']), printing);
    show(action?.({ subjectIds: [SUBJECT_ID], kind: 'bin' }));
    expect(screen.queryByText('Print on Zebra')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reprint on Zebra: Bin label' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.mouseDown(
      await within(dialog).findByRole('combobox', { name: /Reason for the reprint/ }),
    );
    fireEvent.click(await screen.findByTitle('Label lost'));
    const reprint = within(dialog).getByRole('button', { name: /Reprint$/ });
    await waitFor(() => {
      expect((reprint as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(reprint);
    await waitFor(() => {
      expect(printing.api.reprint).toHaveBeenCalledWith(
        expect.objectContaining({ reasonCode: 'label_lost', kind: 'bin' }),
      );
    });
  });

  it('#924 TC6 says so when the reasons cannot be read, and opens no dialog', async () => {
    const printing = { api: makeApi(), readReasons: vi.fn().mockRejectedValue(new Error('down')) };
    const action = stockLabelPrintAction(menuOf(['reprint', 'save']), printing);
    show(action?.({ subjectIds: [SUBJECT_ID], kind: 'bin' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reprint on Zebra: Bin label' }));
    expect(
      await screen.findByText(/The reasons for a reprint could not be loaded/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
