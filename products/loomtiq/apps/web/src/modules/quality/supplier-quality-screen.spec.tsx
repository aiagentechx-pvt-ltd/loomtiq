import { useState } from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MemorySupplierQualityApi,
  qualityTrendSample,
  SupplierQualityActions,
  supplierQualitySample,
  SupplierQualityScreen,
  useSupplierQuality,
  type SupplierQualityApi,
} from '@loomtiq/quality/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const LAUREL_ID = '0199b2a0-7c31-7abc-8def-060000000003';

function Page({ api, firstSupplierId }: { api: SupplierQualityApi; firstSupplierId?: string }) {
  const [months, setMonths] = useState(3);
  const [supplierId, setSupplierId] = useState(firstSupplierId);
  const report = useSupplierQuality({
    api,
    months,
    supplierId,
    onMonthsChange: setMonths,
    onSupplierChange: setSupplierId,
  });
  return (
    <main>
      <SupplierQualityActions report={report} branchName="Unit P03" businessDate="2026-12-24" />
      <SupplierQualityScreen report={report} />
    </main>
  );
}

function renderPage(api: SupplierQualityApi, firstSupplierId?: string) {
  return render(
    <UiKitProvider>
      <Page api={api} firstSupplierId={firstSupplierId} />
    </UiKitProvider>,
  );
}

const card = (title: string) => screen.findByRole('region', { name: title });

const laurelTrend = {
  ...qualityTrendSample,
  weeks: qualityTrendSample.weeks.map((week) => ({ ...week, average: '17.800000' })),
  defects: {
    total: 8,
    largest: [{ code: 'defect_z', label: 'Defect Z', defects: 8 }],
    other: 0,
  },
};

async function exportedLines(): Promise<string[]> {
  const saved = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:supplier-quality');
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  await userEvent.click(screen.getByRole('button', { name: 'Export' }));
  const file = saved.mock.lastCall?.[0];
  if (!(file instanceof Blob)) {
    throw new Error('Export saved no file.');
  }
  return (await file.text()).split('\r\n');
}

describe('Supplier quality screen', () => {
  it('#1803 TC1 ranks the suppliers, with score and trend where there is one', async () => {
    renderPage(new MemorySupplierQualityApi());

    const table = await screen.findByRole('table', { name: 'Suppliers by quality score' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(
      rows.map((row) =>
        within(row)
          .getAllByRole('cell')
          .map((cell) => cell.textContent),
      ),
    ).toEqual([
      ['Meridian', '38', '97.4%', '8.1', '0', 'A · 92', '▲ Improving'],
      ['Sunrise', '26', '92.3%', '11.9', '1', 'B · 81', 'Steady'],
      ['Laurel', '31', '80.6%', '17.8', '4', '—', '—'],
    ]);
  });

  it('#1803 TC1 the tiles compare all lots with the months before', async () => {
    renderPage(new MemorySupplierQualityApi());

    expect(await screen.findByText('88 in the months before')).toBeInTheDocument();
    expect(screen.getByText('90.5%')).toBeInTheDocument();
    expect(screen.getByText('86 of 95 decided lots')).toBeInTheDocument();
    expect(screen.getByText('1.9 pts')).toBeInTheDocument();
    expect(screen.getByText('of 95 scored lots')).toBeInTheDocument();
    expect(screen.getByText('5.3% of the lots')).toBeInTheDocument();
  });

  it('#1803 TC2 filters by supplier', async () => {
    const api = new MemorySupplierQualityApi(
      undefined,
      undefined,
      new Map([[LAUREL_ID, laurelTrend]]),
    );
    renderPage(api);
    const defects = await card('Top defects');
    expect(await within(defects).findByText('Defect A')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Laurel' }));

    expect(await within(defects).findByText('Defect Z')).toBeInTheDocument();
    expect(within(defects).queryByText('Defect A')).toBeNull();
    expect(screen.getByText('25 of 31 decided lots')).toBeInTheDocument();
    expect(screen.getByText('2.0 pts')).toBeInTheDocument();
    const weeks = await card('Average defects per unit, by week');
    expect(within(weeks).getAllByRole('cell', { name: '17.8' })).toHaveLength(12);

    await userEvent.click(screen.getByRole('button', { name: 'Laurel' }));

    expect(await within(defects).findByText('Defect A')).toBeInTheDocument();
    expect(screen.getByText('86 of 95 decided lots')).toBeInTheDocument();
  });

  it('#1803 TC2 a supplier without lots in the months has no figures, not zeros', async () => {
    renderPage(new MemorySupplierQualityApi(), '0199b2a0-7c31-7abc-8def-060000000009');

    expect(await screen.findAllByText('No lots in these months')).toHaveLength(4);
    expect(screen.getByText('A supplier without lots here')).toBeInTheDocument();
  });

  it('#1803 TC2 the months that are chosen are asked for', async () => {
    const api = new MemorySupplierQualityApi();
    const supplierQuality = vi.spyOn(api, 'supplierQuality');
    const qualityTrend = vi.spyOn(api, 'qualityTrend');
    renderPage(api);
    await screen.findByText('88 in the months before');

    await userEvent.click(screen.getByRole('combobox', { name: 'Period' }));
    await userEvent.click(await screen.findByTitle('Last 12 months'));

    expect(supplierQuality).toHaveBeenLastCalledWith({ months: 12 });
    expect(qualityTrend).toHaveBeenLastCalledWith({ months: 12, supplierId: undefined });
  });

  it('#1803 TC3 says what waits', async () => {
    renderPage(new MemorySupplierQualityApi());

    expect(await screen.findByText('Concessions given')).toBeInTheDocument();
    expect(screen.getByText('Waits for concessions')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Customer' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Customer' })).toHaveAccessibleDescription(
      'Lots do not name a customer yet',
    );
    expect(screen.getByRole('button', { name: 'Share with supplier' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Share with supplier' })).toHaveAccessibleDescription(
      'Waits for the supplier portal',
    );
  });

  it('#1803 TC4 keeps the other cards when the weekly figures fail, and reads them again', async () => {
    const api = new MemorySupplierQualityApi();
    vi.spyOn(api, 'qualityTrend').mockRejectedValueOnce(new Error('No answer.'));
    renderPage(api);

    expect(await screen.findByText('The defects could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Meridian' })).toBeInTheDocument();
    expect(await exportedLines()).toContain('Did not load');

    const defects = await card('Top defects');
    await userEvent.click(within(defects).getByRole('button'));

    expect(await within(defects).findByText('Defect A')).toBeInTheDocument();
  });

  it('#1803 TC4 keeps the other cards when the suppliers fail, and a tile reads them again', async () => {
    const api = new MemorySupplierQualityApi();
    vi.spyOn(api, 'supplierQuality').mockRejectedValueOnce(new Error('No answer.'));
    renderPage(api);

    expect(await screen.findByText('Defect A')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Lots inspected/ }));

    expect(await screen.findByText('88 in the months before')).toBeInTheDocument();
  });

  it('#1803 TC4 the file says "Did not load", not "without lots", when the suppliers fail', async () => {
    const api = new MemorySupplierQualityApi();
    vi.spyOn(api, 'supplierQuality').mockRejectedValue(new Error('No answer.'));
    renderPage(api, LAUREL_ID);
    await screen.findByText('Defect A');

    expect(screen.queryByText('A supplier without lots here')).toBeNull();
    const lines = await exportedLines();
    expect(lines).toContain('Supplier,The chosen supplier');
    expect(lines).toContain('Did not load');
  });

  it('#1803 TC5 Export waits until every figure is there', async () => {
    const api = new MemorySupplierQualityApi();
    vi.spyOn(api, 'qualityTrend').mockReturnValue(new Promise(() => undefined));
    renderPage(api);

    await screen.findByText('88 in the months before');
    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
  });

  it('#1803 TC5 exports what is shown', async () => {
    renderPage(new MemorySupplierQualityApi());
    await screen.findByText('Defect A');

    const lines = await exportedLines();

    expect(lines).toEqual(
      expect.arrayContaining([
        'Period,Last 3 months',
        'Supplier,All suppliers',
        'Lots inspected,95,lots,,88 in the months before',
        'First-pass yield,90.5,%,1.9,86 of 95 decided lots',
        'Average defects per unit,12.6,,-0.9,of 95 scored lots',
        'Concessions given,,,,Waits for concessions',
        'Meridian,38,97.4,8.1,0,A · 92,Improving',
        'Laurel,31,80.6,17.8,4,,',
        '2026-11-16,,20',
        '2026-12-21,12.6,20',
        'Defect A,62,31.0',
        'Other,26,13.0',
      ]),
    );
  });

  it('#1803 TC5 the file of one supplier says so and has its figures', async () => {
    renderPage(new MemorySupplierQualityApi(), LAUREL_ID);
    await screen.findByText('Defect A');

    const lines = await exportedLines();

    expect(lines).toContain('Supplier,Laurel');
    expect(lines).toContain('Lots rejected,4,lots,,12.9% of the lots');
  });

  it('#1803 TC6 says from when it has figures', async () => {
    const lateStart = 'The figures start in Dec 2026. Lots inspected before then are not counted.';
    renderPage(
      new MemorySupplierQualityApi({ ...supplierQualitySample, figuresStartOn: '2026-12-01' }),
    );

    expect(await screen.findByText(lateStart)).toBeInTheDocument();
    await screen.findByText('Defect A');
    expect(await exportedLines()).toContain(lateStart);
  });

  it('#1803 TC6 says nothing when every month chosen has figures', async () => {
    renderPage(new MemorySupplierQualityApi());

    await screen.findByText('88 in the months before');
    expect(screen.queryByText(/The figures start in/)).toBeNull();
  });

  it('#1803 TC6 months before the first figure are not compared', async () => {
    renderPage(
      new MemorySupplierQualityApi({ ...supplierQualitySample, figuresStartOn: '2026-10-01' }),
    );

    expect(await screen.findByText('No figures for all of the months before')).toBeInTheDocument();
    expect(screen.queryByText('1.9 pts')).toBeNull();
    expect(screen.queryByText(/The figures start in/)).toBeNull();
  });

  it('#1803 a branch without lots says so in each card', async () => {
    const noLots = {
      lots: { inspected: 0, rejected: 0 },
      firstPass: { passed: 0, decided: 0 },
      headline: { average: null, scoredLots: 0 },
    };
    renderPage(
      new MemorySupplierQualityApi(
        {
          ...supplierQualitySample,
          figuresStartOn: null,
          headlineMeasure: null,
          total: { current: noLots, previous: noLots },
          suppliers: [],
        },
        {
          headlineMeasure: null,
          weeks: qualityTrendSample.weeks.map((week) => ({ ...week, average: null })),
          limit: null,
          defects: { total: 0, largest: [], other: 0 },
        },
      ),
    );

    expect(await screen.findByText('No lot has a result in these months.')).toBeInTheDocument();
    expect(screen.getByText('No lot was scored in the last weeks.')).toBeInTheDocument();
    expect(screen.getByText('No defect was recorded in these months.')).toBeInTheDocument();
    expect(screen.getByText('No measure is set for this edition')).toBeInTheDocument();
    expect(await exportedLines()).toEqual(
      expect.arrayContaining([
        'No lot has a result in these months.',
        'No lot was scored in the last weeks.',
        'No defect was recorded in these months.',
      ]),
    );
  });

  it('#1803 has no accessibility fault', async () => {
    const { container } = renderPage(new MemorySupplierQualityApi(), LAUREL_ID);
    await screen.findByText('Defect A');

    const { violations } = await axe.run(container, { resultTypes: ['violations'] });
    expect(violations.map(({ id }) => id)).toEqual([]);
  });
});
