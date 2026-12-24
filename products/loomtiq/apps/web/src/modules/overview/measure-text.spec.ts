import { changeBetween, tenthsOfHours, tenthsOfPercent, tenthsText } from './measure-text';

describe('measure text', () => {
  it.each([
    { minutes: 1890, text: '31.5' },
    { minutes: 45, text: '0.8' },
    { minutes: 0, text: '0.0' },
  ])('#1281 TC1 shows $minutes minutes as $text hours', ({ minutes, text }) => {
    expect(tenthsText(tenthsOfHours(minutes) ?? Number.NaN)).toBe(text);
  });

  it.each([
    { part: 39, whole: 50, text: '78.0' },
    { part: 1, whole: 3, text: '33.3' },
    { part: 0, whole: 4, text: '0.0' },
    { part: 4, whole: 4, text: '100.0' },
  ])('#1281 TC1 shows $part of $whole as $text percent', ({ part, whole, text }) => {
    expect(tenthsText(tenthsOfPercent(part, whole) ?? Number.NaN)).toBe(text);
  });

  it('#1281 TC3 has no figure without a median or without a whole', () => {
    expect(tenthsOfHours(null)).toBeNull();
    expect(tenthsOfPercent(0, 0)).toBeNull();
  });

  it.each([
    { current: 315, previous: 273, change: { direction: 'up', tenths: 42 } },
    { current: 273, previous: 315, change: { direction: 'down', tenths: 42 } },
    { current: 273, previous: 273, change: { direction: 'same', tenths: 0 } },
  ])('#1281 TC1 goes $change.direction from $previous to $current', (example) => {
    expect(changeBetween(example.current, example.previous)).toEqual(example.change);
  });

  it.each([
    { current: null, previous: 273 },
    { current: 315, previous: null },
  ])('#1281 TC3 has no change from $previous to $current', ({ current, previous }) => {
    expect(changeBetween(current, previous)).toBeNull();
  });
});
