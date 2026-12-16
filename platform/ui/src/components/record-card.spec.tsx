import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Button, StatusChip } from './controls';
import { RecordCard } from './record-card';
import { UiKitProvider } from '../provider/ui-provider';

afterEach(cleanup);

const wrap = (node: React.ReactNode) =>
  render(<UiKitProvider colorScheme="light">{node}</UiKitProvider>);

describe('RecordCard', () => {
  it('#551 TC2 reads title, state and facts in order and allows one primary action', () => {
    wrap(
      <RecordCard
        title="INS-4-0977"
        status={<StatusChip tone="error">{'Overdue 6 h'}</StatusChip>}
        facts={[
          { key: 'kind', label: 'Kind', value: '4-point · Lot L-2291' },
          { key: 'where', label: 'Where', value: 'Meridian Fabrics · zone INS-Z1' },
        ]}
        actions={<Button primary>{'Start'}</Button>}
      />,
    );

    const card = screen.getByRole('article');
    const heading = within(card).getByRole('heading', { name: 'INS-4-0977' });
    const status = within(card).getByText('Overdue 6 h');
    const terms = within(card).getAllByRole('term');
    const action = within(card).getByRole('button', { name: 'Start' });

    function precedes(earlier: Node, later: Node): boolean {
      return (earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    }

    expect(precedes(heading, status)).toBe(true);
    const firstTerm = terms[0];
    const lastTerm = terms.at(-1);
    expect(firstTerm).toBeTruthy();
    expect(lastTerm).toBeTruthy();
    if (firstTerm && lastTerm) {
      expect(precedes(status, firstTerm)).toBe(true);
      expect(precedes(lastTerm, action)).toBe(true);
    }
    expect(
      within(card)
        .getAllByRole('term')
        .map((term) => term.textContent),
    ).toEqual(['Kind', 'Where']);
    expect(
      within(card)
        .getAllByRole('definition')
        .map((row) => row.textContent),
    ).toEqual(['4-point · Lot L-2291', 'Meridian Fabrics · zone INS-Z1']);
  });

  it('links only the title when href is given', () => {
    wrap(<RecordCard title="Sync runs" href="/runs" actions={<Button>{'Open'}</Button>} />);
    expect(screen.getByRole('link', { name: 'Sync runs' }).getAttribute('href')).toBe('/runs');
    expect(screen.getByRole('button', { name: 'Open' })).toBeTruthy();
  });

  it('refuses more than one primary action', () => {
    expect(() =>
      wrap(
        <RecordCard
          title="Lot L-2292"
          actions={
            <>
              <Button primary>{'Decide'}</Button>
              <Button primary>{'Start'}</Button>
            </>
          }
        />,
      ),
    ).toThrow('RecordCard allows at most one primary action');
  });
});
