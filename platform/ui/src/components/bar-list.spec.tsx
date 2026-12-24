import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { BarList } from './bar-list';

afterEach(cleanup);

const wrap = (node: React.ReactNode) =>
  render(<UiKitProvider colorScheme="light">{node}</UiKitProvider>);

describe('BarList', () => {
  it('#544 TC1 reads label, value and share as text and hides the bar from screen readers', () => {
    wrap(
      <BarList
        rows={[
          { label: 'In inspection', value: '1,494', percent: '31.5' },
          { label: 'Awaiting putaway', value: '412', percent: '9', tone: 'neutral' },
        ]}
      />,
    );

    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('In inspection');
    expect(rows[0]).toHaveTextContent('1,494');
    expect(rows[0]).toHaveTextContent('31.5%');
    expect(rows[1]).toHaveTextContent('Awaiting putaway4129%');

    const track = rows[0]?.querySelector('.lq-bar-track');
    expect(track).toHaveAttribute('aria-hidden', 'true');
    expect(track?.querySelector('i')).toHaveStyle({ width: '31.5%' });
    expect(within(rows[1] as HTMLElement).getByText('9%')).toBeInTheDocument();
    expect(rows[1]?.querySelector('.lq-bar-track > i')).toHaveAttribute('data-tone', 'neutral');
  });

  it('#544 TC1 refuses a share outside 0 to 100 and names the row and the value', () => {
    expect(() =>
      wrap(<BarList rows={[{ label: 'Too wide', value: '9', percent: '140' }]} />),
    ).toThrow(/Too wide.*140/);
  });

  it('#1367 TC2 writes no share when the shares are hidden, and still draws the bar', () => {
    wrap(
      <BarList
        shares="hidden"
        rows={[{ label: 'In inspection', value: '1,494', percent: '31' }]}
      />,
    );
    const row = screen.getByRole('listitem');
    expect(row).toHaveTextContent(/^In inspection1,494$/);
    expect(row.querySelector('.lq-bar-track > i')).toHaveStyle({ width: '31%' });
  });

  it('#1367 TC2 refuses a length outside 0 to 100 when the shares are hidden', () => {
    expect(() =>
      wrap(<BarList shares="hidden" rows={[{ label: 'Too wide', value: '9', percent: '140' }]} />),
    ).toThrow(/Too wide.*140/);
  });
});
