import { act, cleanup, render, screen } from '@testing-library/react';
import { useLoaded } from '@loomtiq/ui/form';
import type { ExportedPart } from './executive-export';
import { TellPageProvider, useExportedPart, useFiguresOnPage } from './exported-figures';

interface CardProps {
  part: ExportedPart;
  load: () => Promise<string>;
}

function Card({ part, load }: CardProps) {
  useExportedPart(part, useLoaded(load), (value) => [{ measure: part, value, unit: 'h' }]);
  return null;
}

function Page({ cards }: { cards: readonly CardProps[] }) {
  const { figures, tellPage, awaitNewPeriod, isComplete } = useFiguresOnPage();
  return (
    <TellPageProvider tellPage={tellPage}>
      {cards.map((card) => (
        <Card key={card.part} {...card} />
      ))}
      <button onClick={awaitNewPeriod}>Another period</button>
      <output>{isComplete ? JSON.stringify(figures) : 'waiting'}</output>
    </TellPageProvider>
  );
}

const shownText = () => screen.getByRole('status').textContent;
const readyWith = (measure: string, value: string) => ({
  kind: 'ready',
  rows: [{ measure, value, unit: 'h' }],
});

describe('exported figures', () => {
  afterEach(cleanup);

  it('#1285 TC1 waits until the last card has loaded', async () => {
    let answerSlow: (value: string) => void = () => undefined;
    const slowAnswer = new Promise<string>((resolve) => {
      answerSlow = resolve;
    });
    const loadSlow = () => slowAnswer;
    const loadFast = () => Promise.resolve('1');
    const cards = [
      { part: 'dockToStock', load: loadFast },
      { part: 'stockOnHold', load: loadSlow },
    ] as const;
    render(<Page cards={cards} />);
    await act(() => Promise.resolve());
    expect(shownText()).toBe('waiting');

    await act(async () => {
      answerSlow('2');
      await slowAnswer;
    });

    expect(JSON.parse(shownText())).toEqual({
      dockToStock: readyWith('dockToStock', '1'),
      stockOnHold: readyWith('stockOnHold', '2'),
    });
  });

  it('#1285 TC3 is complete when a card failed', async () => {
    const loadFailing = () => Promise.reject(new Error('Not reachable.'));
    render(<Page cards={[{ part: 'dockToStock', load: loadFailing }]} />);
    await act(() => Promise.resolve());

    expect(JSON.parse(shownText())).toEqual({ dockToStock: { kind: 'failed' } });
  });

  it('#1285 TC4 forgets a card that left the page', async () => {
    const load = () => Promise.resolve('1');
    const kept = { part: 'dockToStock', load } as const;
    const { rerender } = render(<Page cards={[kept, { part: 'stockOnHold', load }]} />);
    await act(() => Promise.resolve());

    rerender(<Page cards={[kept]} />);

    expect(JSON.parse(shownText())).toEqual({ dockToStock: readyWith('dockToStock', '1') });
  });

  it('#1285 TC1 waits again as soon as another period is chosen', async () => {
    render(<Page cards={[{ part: 'dockToStock', load: () => Promise.resolve('1') }]} />);
    await act(() => Promise.resolve());

    screen.getByRole('button').click();
    await act(() => Promise.resolve());

    expect(shownText()).toBe('waiting');
  });

  it('#1285 TC1 does not wait for a card that the period does not change', async () => {
    const loadOnce = () => Promise.resolve('1');
    render(<Page cards={[{ part: 'stockOnHold', load: loadOnce }]} />);
    await act(() => Promise.resolve());

    screen.getByRole('button').click();
    await act(() => Promise.resolve());

    expect(JSON.parse(shownText())).toEqual({ stockOnHold: readyWith('stockOnHold', '1') });
  });
});
