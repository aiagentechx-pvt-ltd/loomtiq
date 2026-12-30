import { qualityPackTopics, scorecardPackSchema } from '../domain';

const parts = [
  { figure: 'first_pass', weight: '50' },
  { figure: 'accepted_lots', weight: '20.5' },
  { figure: 'headline', weight: '29.5', best: '0', worst: '20' },
];
const bands = [
  { from: '85', labelKey: 'pack.sample.grade.a' },
  { from: '0', labelKey: 'pack.sample.grade.b' },
];
const scorecard = { parts, bands, trendMargin: '3' };

function problemsWith(change: object): string[] {
  const parsed = scorecardPackSchema.safeParse({ ...scorecard, ...change });
  return (parsed.error?.issues ?? []).map(({ path, message }) => `${path.join('.')}: ${message}`);
}

describe('#1799 the scorecard of a pack', () => {
  it('#1799 is a topic of quality and accepts weights that add up to 100', () => {
    expect(qualityPackTopics.scorecard).toBe(scorecardPackSchema);
    expect(problemsWith({})).toEqual([]);
  });

  it('#1799 TC1 refuses weights that do not add up, naming the sum', () => {
    expect(problemsWith({ parts: parts.slice(0, 2) })).toEqual([
      'parts: The weights add up to 70.5, not 100.',
    ]);
  });

  it('#1799 refuses a figure that is weighed twice', () => {
    const half = { figure: 'first_pass', weight: '50' };
    expect(problemsWith({ parts: [half, half] })).toEqual([
      'parts.1.figure: Figure "first_pass" is listed more than once.',
    ]);
  });

  it('#1799 refuses a headline whose best and worst figures are the same', () => {
    const headline = { figure: 'headline', weight: '100', best: '20', worst: '20.0' };
    expect(problemsWith({ parts: [headline] })).toEqual([
      'parts.0.worst: The best and the worst figure must differ.',
    ]);
  });

  it('#1799 refuses bands that are not listed best first, or that do not reach down to 0', () => {
    const [best, lowest] = bands;
    expect(problemsWith({ bands: [best, best, lowest] })).toEqual([
      'bands.1.from: List the best band first: 85 is not below 85.',
    ]);
    expect(problemsWith({ bands: [best] })).toEqual([
      'bands.0.from: The lowest band starts at 0, not at 85.',
    ]);
  });

  it('#1799 refuses a JSON number, and a margin that makes every score a change', () => {
    expect(problemsWith({ trendMargin: 3 })).toEqual([
      expect.stringMatching(/^trendMargin: Write a decimal/),
    ]);
    expect(problemsWith({ trendMargin: '0' })).toEqual(['trendMargin: Write a figure above zero.']);
  });
});
