import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WorklistRow } from '@loomtiq/contracts';
import { InspectorWorklist, MemoryInspectionApi, MemoryQualityReadApi } from '@loomtiq/quality/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

const fullPage = 100;

afterEach(cleanup);

async function startedRows(): Promise<WorklistRow[]> {
  const page = await new MemoryQualityReadApi().worklist({ pageSize: fullPage });
  const [first, second, third] = page.rows.filter((row) => row.state === 'in_progress');
  if (!first || !second || !third) {
    throw new Error('The sample has fewer than three in progress requests.');
  }
  return [
    { ...first, number: 'IR-A', inspectionStandard: { code: 'standard_a', label: 'Standard A' } },
    { ...second, number: 'IR-B', inspectionStandard: { code: 'standard_b', label: 'Standard B' } },
    { ...third, number: 'IR-C' },
  ];
}

function renderWorklist(rows: readonly WorklistRow[], withInspection: boolean) {
  return render(
    <UiKitProvider timeZone="UTC">
      <InspectorWorklist
        api={new MemoryQualityReadApi(rows)}
        onOpenRequest={vi.fn()}
        {...(withInspection
          ? {
              canInspect: true,
              inspectionApi: new MemoryInspectionApi(),
              onOpenInspection: vi.fn(),
            }
          : {})}
      />
    </UiKitProvider>,
  );
}

function hasCard(number: string): boolean {
  return screen.queryByRole('button', { name: number }) !== null;
}

describe('the worklist chips by standard', () => {
  it('#1001 TC4 offers one chip per standard and All, and a chip narrows every column', async () => {
    renderWorklist(await startedRows(), true);

    const chips = await screen.findByRole('tablist', { name: 'Test type' });
    expect(chips.textContent).toBe('AllStandard AStandard B');
    await waitFor(() => {
      expect(hasCard('IR-C')).toBe(true);
    });

    fireEvent.click(within(chips).getByRole('tab', { name: 'Standard B' }));
    await waitFor(() => {
      expect(hasCard('IR-C')).toBe(false);
    });
    expect(hasCard('IR-B')).toBe(true);
    expect(hasCard('IR-A')).toBe(false);

    fireEvent.click(within(chips).getByRole('tab', { name: 'All' }));
    await waitFor(() => {
      expect(hasCard('IR-A')).toBe(true);
    });
  });

  it('#1017 TC1 shows one All chip: the kinds are a select, not a second row of chips', async () => {
    renderWorklist(await startedRows(), true);
    await screen.findByRole('tablist', { name: 'Test type' });

    expect(screen.getAllByRole('tab', { name: 'All' })).toHaveLength(1);
    expect(screen.getByRole('combobox', { name: 'Inspection kind' })).toBeInTheDocument();
  });

  it('#1001 TC5 leads the first line with the standard label, and with the kind before a start', async () => {
    renderWorklist(await startedRows(), true);

    await waitFor(() => {
      expect(hasCard('IR-A')).toBe(true);
    });
    const firstLineOf = (number: string) =>
      screen.getByRole('button', { name: number }).closest('article')?.textContent ?? '';
    expect(firstLineOf('IR-A')).toContain('Standard A · LOT-');
    expect(firstLineOf('IR-C')).not.toContain('Standard');
    expect(firstLineOf('IR-C')).toMatch(/(Incoming|Retest|Ad hoc) · LOT-/);
  });

  it('#1001 TC6 shows no standard chips when the host gives no inspection read', async () => {
    renderWorklist(await startedRows(), false);

    await waitFor(() => {
      expect(hasCard('IR-A')).toBe(true);
    });
    expect(screen.queryByRole('tablist', { name: 'Test type' })).toBeNull();
  });
});
