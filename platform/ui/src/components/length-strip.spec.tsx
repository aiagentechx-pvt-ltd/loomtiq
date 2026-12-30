import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { LengthStrip, type LengthStripMark } from './length-strip';

afterEach(cleanup);

const mark = (place: string, label = 'Mark'): LengthStripMark => ({ place, label, tone: 'amber' });

const drawn = (marks: readonly LengthStripMark[], length = '80') =>
  render(
    <UiKitProvider colorScheme="light">
      <LengthStrip label="Marks, 0 to 80 m" length={{ value: length, unit: 'MTR' }} marks={marks} />
    </UiKitProvider>,
  );

const items = () =>
  within(screen.getByRole('list', { name: 'Marks, 0 to 80 m' })).queryAllByRole('listitem');

function refusal(draw: () => void, words: RegExp) {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  expect(draw).toThrow(words);
  consoleError.mockRestore();
}

describe('LengthStrip', () => {
  it('#2069 TC1 puts marks at the start, the middle and the end', () => {
    drawn([mark('0'), mark('40.000000'), mark('80')]);
    const [start, middle, end] = items();
    expect(start).toHaveStyle({ left: '0%', transform: 'translateX(-0%)' });
    expect(middle).toHaveStyle({ left: '50%', transform: 'translateX(-50%)' });
    expect(end).toHaveStyle({ left: '100%', transform: 'translateX(-100%)' });
  });

  it('#2069 TC2 stacks marks that would hide each other, and only those', () => {
    drawn([mark('20', 'One'), mark('20', 'Two'), mark('22', 'Three'), mark('60', 'Four')]);
    const tops = items().map((item) => item.style.top);
    expect(new Set(tops.slice(0, 3)).size).toBe(3);
    expect(tops[3]).toBe(tops[0]);
  });

  it('#2069 TC3 TC7 reads each place and word, from the start of the length to its end', () => {
    drawn([{ ...mark('60.5', '4 points'), description: 'Hole' }, mark('12', '2 points')]);
    expect(items().map((item) => item.textContent)).toEqual([
      'At 12 m: 2 points',
      'At 60.5 m: 4 points Hole',
    ]);
  });

  it('#2069 TC3 is an empty list without marks', () => {
    drawn([]);
    expect(items()).toEqual([]);
  });

  it.each(['80.01', '-1'])('#2069 TC4 refuses a mark at %s and names the place', (place) => {
    refusal(() => drawn([mark(place)]), new RegExp(`at ${place} is outside the length 80`));
  });

  it.each(['0', '-3'])('#2069 TC5 refuses a length of %s', (length) => {
    refusal(() => drawn([], length), new RegExp(`length is ${length}`));
  });

  it('#2069 TC6 takes the colours of a mark from the tokens of its tone', () => {
    drawn([mark('8'), { ...mark('70'), tone: 'neutral' }]);
    const [toned, neutral] = items();
    expect(toned?.getAttribute('style')).toContain('var(--lq-tone-amber-soft)');
    expect(neutral?.getAttribute('style')).toContain('var(--lq-muted)');
  });
});
