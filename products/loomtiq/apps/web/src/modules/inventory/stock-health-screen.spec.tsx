import { useState } from 'react';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  IdleDaysRefusedError,
  MemoryInventoryMeasuresApi,
  StockHealthActions,
  stockHealthSample,
  StockHealthScreen,
  useStockHealth,
  type InventoryMeasuresApi,
  type StockHealthSample,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const apiWith = (health: Partial<StockHealthSample> = {}) =>
  new MemoryInventoryMeasuresApi(undefined, undefined, { ...stockHealthSample, ...health });

interface PageProps {
  api: InventoryMeasuresApi;
  canSeeCounts?: boolean;
  /** The days the page opens with, as an address can name them. */
  firstDays?: number;
}

function Page({ api, canSeeCounts = true, firstDays }: PageProps) {
  const [chosenDays, setChosenDays] = useState(firstDays);
  const health = useStockHealth({
    stockApi: api,
    countApi: canSeeCounts ? api : undefined,
    chosenDays,
    onDaysChange: setChosenDays,
  });
  return (
    <main>
      <StockHealthActions health={health} branchName="Unit P03" businessDate="2026-12-24" />
      <StockHealthScreen health={health} />
    </main>
  );
}

function renderPage(props: PageProps) {
  return render(
    <UiKitProvider>
      <Page {...props} />
    </UiKitProvider>,
  );
}

const card = (title: string) => screen.findByRole('region', { name: title });

async function chooseDays(option: string) {
  await userEvent.click(screen.getByRole('combobox', { name: 'Days without a movement' }));
  // The chosen days carry the same title above the list, so the last one is the option.
  const listed = (await screen.findAllByTitle(option)).at(-1);
  if (!listed) {
    throw new Error(`No option reads ${option}.`);
  }
  await userEvent.click(listed);
}

/** The lines of the file that Export saves, without the lines on what it covers. */
async function exportedLines(): Promise<string[]> {
  const saved = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:stock-health');
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  await userEvent.click(screen.getByRole('button', { name: 'Export' }));
  const file = saved.mock.lastCall?.[0];
  if (!(file instanceof Blob)) {
    throw new Error('Export saved no file.');
  }
  return (await file.text()).split('\r\n').slice(3, -1);
}

describe('Stock health screen', () => {
  it('#1786 TC1 the tiles have the figures of the branch', async () => {
    renderPage({ api: apiWith() });

    expect(await screen.findByText('4,660')).toBeInTheDocument();
    expect(screen.getByText('421,800 m · 96 articles')).toBeInTheDocument();
    expect(screen.getByText('Older than 180 days')).toBeInTheDocument();
    expect(screen.getByText('10.0%')).toBeInTheDocument();
    expect(screen.getByText('No movement 90 days')).toBeInTheDocument();
    expect(screen.getByText('packages, of 14 items')).toBeInTheDocument();
    expect(screen.getByText('98.1%')).toBeInTheDocument();
    expect(screen.getByText('0.4 pts')).toBeInTheDocument();
    expect(screen.getByText('88.6%')).toBeInTheDocument();
    expect(screen.getByText('Fullest: Inspection zone')).toBeInTheDocument();
    expect(screen.getByText('2.5%')).toBeInTheDocument();
  });

  it('#1786 TC1 the cards have the ages, the space, the idle stock and the accuracy', async () => {
    renderPage({ api: apiWith() });

    const ages = await card('Stock by age');
    expect(await within(ages).findByText('0–30 days')).toBeInTheDocument();
    expect(within(ages).getByText('41.0%')).toBeInTheDocument();
    const zones = await card('Space used by zone');
    expect(within(zones).getByText('105.0%')).toBeInTheDocument();
    const idle = await card('Slow-moving and dead stock');
    expect(
      within(idle).getByRole('row', {
        name: 'FAB-TWL-02 Twill · Navy · L-2190 18 1,602.5 m 142 d ago',
      }),
    ).toBeInTheDocument();
    const accuracy = await card('Count accuracy by month');
    expect(
      within(accuracy).getByText(/Aug 2026 97.0% · Sep 2026 no posted count/),
    ).toBeInTheDocument();
  });

  it('#1786 TC2 offers the days of the pack, and the idle stock follows', async () => {
    renderPage({ api: apiWith() });
    const idle = await card('Slow-moving and dead stock');
    await within(idle).findByRole('table');

    await chooseDays('180 days or longer');

    expect(await screen.findByText('No movement 180 days')).toBeInTheDocument();
    expect(within(idle).getByText(/Satin Ivory/)).toBeInTheDocument();
    expect(within(idle).queryByText(/Twill/)).toBeNull();
  });

  it('#1786 TC2 a late answer does not replace the one of the days chosen after it', async () => {
    const { idleStock } = stockHealthSample;
    const api = apiWith();
    renderPage({ api });
    const idle = await card('Slow-moving and dead stock');
    await within(idle).findByRole('table');
    let answerLate: (late: typeof idleStock) => void = () => undefined;
    vi.spyOn(api, 'idleStock').mockReturnValueOnce(
      new Promise((resolve) => {
        answerLate = resolve;
      }),
    );

    await chooseDays('180 days or longer');
    await chooseDays('90 days or longer');
    expect(await screen.findByText('No movement 90 days')).toBeInTheDocument();
    await act(async () => {
      answerLate({ ...idleStock, days: 180 });
    });

    expect(screen.getByText('No movement 90 days')).toBeInTheDocument();
  });

  it('#1786 TC2 days that the pack does not offer give its first choice', async () => {
    const api = apiWith();
    vi.spyOn(api, 'idleStock').mockRejectedValueOnce(new IdleDaysRefusedError(7));
    renderPage({ api, firstDays: 7 });

    expect(await screen.findByText('No movement 90 days')).toBeInTheDocument();
    expect(screen.getByTitle('90 days or longer')).toBeInTheDocument();
  });

  it('#1786 TC2 trying again after a read that failed keeps the days chosen', async () => {
    const api = apiWith();
    vi.spyOn(api, 'idleStock').mockRejectedValueOnce(new Error('offline'));
    renderPage({ api, firstDays: 180 });
    const idle = await card('Slow-moving and dead stock');

    await userEvent.click(await within(idle).findByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('No movement 180 days')).toBeInTheDocument();
  });

  it('#1786 TC3 says when a zone has no capacity, and not 0 percent', async () => {
    renderPage({ api: apiWith() });

    const zones = await card('Space used by zone');
    const floor = (await within(zones).findByText('Floor')).closest('li');
    expect(floor).toHaveTextContent('No capacity set');
    expect(floor).not.toHaveTextContent('%');
    expect(
      within(zones).getByText('12 storage places have no capacity and are not counted.'),
    ).toBeInTheDocument();
  });

  it.each([
    { name: 'Store', reason: 'The figures cover the whole branch' },
    { name: 'Monthly email', reason: 'Waits for reports by email' },
    { name: 'Last customer order', reason: 'Stock does not name an order yet' },
    { name: 'Suggested action', reason: 'No rule suggests an action yet' },
  ])('#1786 TC4 says what $name waits for', async ({ name, reason }) => {
    renderPage({ api: apiWith() });

    const button = await screen.findByRole('button', { name });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(reason);
  });

  it('#1786 TC5 exports what is shown', async () => {
    renderPage({ api: apiWith() });
    await screen.findByText('4,660');

    const lines = await exportedLines();

    expect(lines).toEqual(
      expect.arrayContaining([
        'Section,Measure,Value,Unit',
        'Key measures,Packages in stock,4660,packages',
        'Key measures,Quantity in stock,421800.000,m',
        'Key measures,Older than 180 days,10.0,%',
        'Key measures,No movement 90 days,612,packages',
        'Key measures,"Record accuracy (counts), Dec 2026",98.1,%',
        'Key measures,Change from the counted month before,0.4,points',
        'Key measures,Older than 180 days,466,packages',
        'Key measures,Fullest: Inspection zone,,',
        'Space used by zone,12 storage places have no capacity and are not counted.,,',
        'Key measures,Space used,88.6,%',
        'Key measures,Stock on hold,2.5,%',
        'Stock by age,0–30 days,41.0,%',
        'Space used by zone,Inspection zone,105.0,%',
        'Space used by zone,Floor,No capacity set,',
        'Slow-moving and dead stock,FAB-SAT-01 Satin Ivory · L-1988,31,packages',
        'Count accuracy by month,Sep 2026,,%',
      ]),
    );
  });

  it('#1786 TC5 a part that did not load is read again on its own, and the file says so', async () => {
    const api = apiWith();
    vi.spyOn(api, 'zoneFill').mockRejectedValueOnce(new Error('offline'));
    const ages = vi.spyOn(api, 'stockAge');
    renderPage({ api });
    const zones = await card('Space used by zone');
    const retry = await within(zones).findByRole('button', { name: 'Try again' });

    expect(await exportedLines()).toContain('Space used by zone,Did not load,,');
    await userEvent.click(retry);

    expect(await within(zones).findByText('87.0%')).toBeInTheDocument();
    expect(ages).toHaveBeenCalledTimes(1);
  });

  it('#1786 TC5 the file names each tile whose figure is missing, with the reason of the page', async () => {
    const api = apiWith({ zoneFill: { zones: [] } });
    vi.spyOn(api, 'stockMeasures').mockRejectedValueOnce(new Error('offline'));
    renderPage({ api });
    await screen.findByText('4,660');

    expect(await exportedLines()).toEqual(
      expect.arrayContaining([
        'Key measures,Stock on hold,Did not load,',
        'Key measures,Space used,No capacity set,',
      ]),
    );
  });

  it('#1786 TC5 a fall in the accuracy has a minus sign in the file', async () => {
    const { months } = stockHealthSample.countAccuracy;
    const fallen = months.map((month, index) =>
      index === months.length - 1
        ? { ...month, accuracy: { countedLines: 1000, matchedLines: 971 } }
        : month,
    );
    renderPage({ api: apiWith({ countAccuracy: { months: fallen } }) });
    await screen.findByText('4,660');

    expect(await exportedLines()).toContain(
      'Key measures,Change from the counted month before,-0.6,points',
    );
  });

  it('#1786 TC5 there is no export while a part still loads', () => {
    renderPage({ api: apiWith() });

    expect(screen.getByRole('button', { name: 'Export' })).toBeDisabled();
  });

  it('#1786 TC1 leaves the accuracy out for a person who may not see stock counts', async () => {
    const api = apiWith();
    const accuracy = vi.spyOn(api, 'countAccuracy');
    renderPage({ api, canSeeCounts: false });
    await screen.findByText('4,660');

    expect(screen.queryByText('Record accuracy (counts)')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Count accuracy by month' })).toBeNull();
    expect(accuracy).not.toHaveBeenCalled();
    expect((await exportedLines()).join()).not.toContain('accuracy');
  });

  it('#1786 TC2 says so when the pack sets no bands and no days', async () => {
    const { stockAge, idleStock } = stockHealthSample;
    renderPage({
      api: apiWith({
        stockAge: { ...stockAge, bands: null, oldAfterDays: null },
        idleStock: { ...idleStock, days: null, dayChoices: [] },
      }),
    });

    expect(await screen.findByText('No age bands are set for this edition.')).toBeInTheDocument();
    expect(await screen.findAllByText('No days are set for this edition')).toHaveLength(2);
    expect(screen.queryByRole('combobox')).toBeNull();
    const idle = await card('Slow-moving and dead stock');
    expect(within(idle).getByText(/this edition sets no days/)).toBeInTheDocument();
    expect(within(idle).queryByRole('table')).toBeNull();
    expect((await exportedLines()).join()).not.toContain('Satin Ivory');
  });

  it('#1786 TC2 a pack without days lists no idle stock, also when an address names days', async () => {
    const { idleStock } = stockHealthSample;
    renderPage({
      api: apiWith({ idleStock: { ...idleStock, days: null, dayChoices: [] } }),
      firstDays: 90,
    });

    const idle = await card('Slow-moving and dead stock');
    expect(await within(idle).findByText(/this edition sets no days/)).toBeInTheDocument();
    expect(await screen.findByText('No days are set for this edition')).toBeInTheDocument();
    expect(await exportedLines()).toContain(
      'Key measures,No movement,No days are set for this edition,',
    );
  });

  it('#1786 TC1 a branch without stock has no shares, not 0 percent', async () => {
    const { stockAge } = stockHealthSample;
    const bands = stockAge.bands?.map((band) => ({ ...band, packages: 0 })) ?? null;
    renderPage({ api: apiWith({ stockAge: { ...stockAge, packages: 0, quantities: [], bands } }) });

    const ages = await card('Stock by age');
    expect(await within(ages).findByText('No stock in this branch.')).toBeInTheDocument();
    expect(ages).not.toHaveTextContent('%');
  });

  it('#1786 has no accessibility violations', async () => {
    const { container } = renderPage({ api: apiWith() });
    await screen.findByText('4,660');

    const { violations } = await axe.run(container, { resultTypes: ['violations'] });

    expect(violations.map(({ id }) => id)).toEqual([]);
  });
});
