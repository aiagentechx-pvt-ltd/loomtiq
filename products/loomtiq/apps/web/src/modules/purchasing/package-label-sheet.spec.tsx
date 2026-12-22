import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PackageLabels } from '@loomtiq/contracts';
import {
  PackageLabelSheet,
  type PackageLabelSheetProps,
  samplePackageLabels,
  type PackageLabelsApi,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
});

const receiptId = '0199b2a0-7c31-7abc-8def-010000000001';

function apiOf(result: PackageLabels | null | 'fail'): PackageLabelsApi {
  return {
    packageLabels: () =>
      result === 'fail'
        ? Promise.reject(new Error('labels failed'))
        : Promise.resolve(result === null ? null : structuredClone(result)),
  };
}

function renderSheet(
  api: PackageLabelsApi,
  options: {
    colorScheme?: UiKitProviderProps['colorScheme'];
    printAction?: PackageLabelSheetProps['printAction'];
  } = {},
) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={options.colorScheme ?? 'light'}>
      <PackageLabelSheet
        api={api}
        expectedReceiptId={receiptId}
        printAction={options.printAction}
      />
    </UiKitProvider>,
  );
}

async function waitReady() {
  // Wait for a label block: the heading appears while loading, then remounts when ready.
  expect(
    await screen.findByRole('article', { name: 'PKG-0001' }, { timeout: 15_000 }),
  ).toBeInTheDocument();
}

describe('package label sheet', () => {
  it('#73 TC1 shows three labels with code, of-total, lot, item, quantity and barcodes', async () => {
    const labels = samplePackageLabels('ER-0001');
    renderSheet(apiOf(labels));
    await waitReady();

    for (const label of labels.labels) {
      const block = screen.getByRole('article', { name: label.packageCode });
      expect(within(block).getByText(label.packageCode)).toBeInTheDocument();
      expect(within(block).getByText(`${label.number} of ${label.total}`)).toBeInTheDocument();
      expect(within(block).getByText(`${label.item.code} ${label.item.name}`)).toBeInTheDocument();
      expect(within(block).getByText(`${String(100 * label.number)} PCS`)).toBeInTheDocument();
      // Code 128 and QR share the same accessible name; both must be present.
      expect(within(block).getAllByRole('img', { name: label.packageCode })).toHaveLength(2);
    }
    expect(screen.getByText('LOT-1')).toBeInTheDocument();
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(1);
  });

  it('#73 TC2 Print calls window.print', async () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    renderSheet(apiOf(samplePackageLabels()));
    await waitReady();

    await userEvent.click(screen.getByRole('button', { name: 'Print labels' }));
    expect(print).toHaveBeenCalledTimes(1);
    print.mockRestore();
  });

  it('#922 TC1 shows only the browser print when the host gives no print action', async () => {
    renderSheet(apiOf(samplePackageLabels()));
    await waitReady();

    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Print labels' })).toBeInTheDocument();
  });

  it('#922 TC2 gives the print action the package ids and unit_face, and keeps the browser print', async () => {
    const labels = samplePackageLabels();
    const printAction = vi.fn(() => <button type="button">Print on Zebra</button>);
    renderSheet(apiOf(labels), { printAction });
    await waitReady();

    expect(screen.getByRole('button', { name: 'Print on Zebra' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Print labels' })).toBeInTheDocument();
    expect(printAction).toHaveBeenCalledWith({
      packageIds: labels.labels.map((label) => label.id),
      kind: 'unit_face',
    });
  });

  it('#73 TC4 shows Retry on a failed read and an empty message when there are no labels', async () => {
    renderSheet(apiOf('fail'));
    expect(await screen.findByText('Package labels could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    cleanup();

    renderSheet(
      apiOf({
        ...samplePackageLabels(),
        labels: [],
      }),
    );
    expect(await screen.findByText('No package labels for this receipt.')).toBeInTheDocument();
  });

  it.each(['light', 'dark'] as const)('#73 TC5 has no axe violations in %s', async (scheme) => {
    const { container } = renderSheet(apiOf(samplePackageLabels()), { colorScheme: scheme });
    await waitReady();
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
