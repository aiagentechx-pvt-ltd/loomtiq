import { stockHealthPackSchema } from '../domain';

const young = { messageKey: 'pack.sample.age.young', firstDay: 0, lastDay: 30 };
const middle = { messageKey: 'pack.sample.age.middle', firstDay: 31, lastDay: 180 };
const old = { messageKey: 'pack.sample.age.old', firstDay: 181 };
const pack = { ageBands: [young, middle, old], oldAfterDays: 180, idleDayChoices: [90, 30] };

function issuesOf(changes: Record<string, unknown>) {
  const checked = stockHealthPackSchema.safeParse({ ...pack, ...changes });
  return checked.error?.issues.map(({ path, message }) => ({ path: path.join('.'), message }));
}

describe('the pack topic stock-health', () => {
  it('#1784 TC1 accepts bands without a gap', () => {
    expect(stockHealthPackSchema.parse(pack)).toEqual(pack);
  });

  it('#1784 TC1 accepts one open band, and a pack that calls no stock old', () => {
    const onlyBand = { messageKey: young.messageKey, firstDay: 0 };
    const oneBand = { ageBands: [onlyBand], idleDayChoices: [90] };
    expect(stockHealthPackSchema.parse(oneBand)).toEqual(oneBand);
  });

  it.each([
    {
      fault: 'a gap',
      ageBands: [young, { ...middle, firstDay: 32 }, old],
      path: 'ageBands.1',
      words: ['pack.sample.age.middle', 'day 32', 'day 31'],
    },
    {
      fault: 'an overlap',
      ageBands: [young, { ...middle, firstDay: 30 }, old],
      path: 'ageBands.1',
      words: ['pack.sample.age.middle', 'day 30', 'day 31'],
    },
    {
      fault: 'a first band that does not start on day 0',
      ageBands: [{ ...young, firstDay: 1 }, middle, old],
      path: 'ageBands.0',
      words: ['pack.sample.age.young', 'day 1', 'day 0'],
    },
    {
      fault: 'a band that ends before it starts',
      ageBands: [young, { ...middle, lastDay: 30 }, { ...old, firstDay: 31 }],
      path: 'ageBands.1',
      words: ['pack.sample.age.middle', 'day 30', 'day 31'],
    },
    {
      fault: 'a band after an open one',
      ageBands: [young, { ...old, firstDay: 31 }, old],
      path: 'ageBands.2',
      words: ['pack.sample.age.old', 'open band'],
    },
    {
      fault: 'a last band that is not open',
      ageBands: [young, middle],
      path: 'ageBands.1.lastDay',
      words: ['pack.sample.age.middle', 'no last day'],
    },
  ])('#1784 TC2 refuses age bands with $fault', ({ ageBands, path, words }) => {
    const [issue] = issuesOf({ ageBands }) ?? [];

    expect(issue?.path).toBe(path);
    words.forEach((word) => expect(issue?.message).toContain(word));
  });

  it('#1784 TC2 refuses an age for old stock on which no band ends', () => {
    expect(issuesOf({ oldAfterDays: 90 })).toEqual([
      {
        path: 'oldAfterDays',
        message: 'Stock counts as old after day 90, and no age band ends on that day.',
      },
    ]);
  });

  it('#1784 TC2 refuses a misspelt field, which would read as no old stock', () => {
    expect(issuesOf({ oldAfterDay: 180 })).toEqual([
      { path: '', message: expect.stringContaining('"oldAfterDay"') },
    ]);
  });

  it.each([
    { idleDayChoices: [90, 0], path: 'idleDayChoices.1', message: /^0 idle days/ },
    { idleDayChoices: [1.5], path: 'idleDayChoices.0', message: /^1.5 idle days/ },
    { idleDayChoices: [90, 30, 90], path: 'idleDayChoices.2', message: /^90 .*more than once/ },
    { idleDayChoices: [], path: 'idleDayChoices', message: /at least one/ },
  ])('#1784 TC3 refuses wrong days: $idleDayChoices', ({ idleDayChoices, path, message }) => {
    expect(issuesOf({ idleDayChoices })).toEqual([
      { path, message: expect.stringMatching(message) },
    ]);
  });
});
