import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PACKS_ROOT, resolveEdition, startingEdition, type PackKind } from './edition';

describe('the edition setting', () => {
  let packsRoot: string;

  beforeEach(() => {
    packsRoot = mkdtempSync(join(tmpdir(), 'edition-packs-'));
    writePack('industry', 'industry_a');
    writePack('industry', 'industry_b');
    writePack('country', 'country_a');
    writePack('country', 'country_b');
  });

  afterEach(() => {
    rmSync(packsRoot, { recursive: true, force: true });
  });

  const folderOf = (kind: PackKind, id: string) => join(packsRoot, kind, id);

  /** A pack folder whose `pack.json` agrees with it, unless `manifest` says otherwise. */
  function writePack(kind: PackKind, id: string, manifest: { id?: string; kind?: string } = {}) {
    mkdirSync(folderOf(kind, id), { recursive: true });
    writeFileSync(join(folderOf(kind, id), 'pack.json'), JSON.stringify({ id, kind, ...manifest }));
  }

  const problemsOf = (setting: string) => resolveEdition(setting, packsRoot).problems;

  it.each([undefined, '', '  '])('#1442 TC1 is apparel alone when the setting is %j', (setting) => {
    expect(resolveEdition(setting, PACKS_ROOT)).toMatchObject({
      edition: {
        industry: { id: 'apparel', root: join(PACKS_ROOT, 'industry', 'apparel') },
        countries: [],
      },
      source: 'default',
      problems: [],
    });
  });

  it('#1442 TC2 finds each template in the folder of its kind', () => {
    expect(resolveEdition('industry_a,country_a', packsRoot)).toMatchObject({
      edition: {
        industry: { id: 'industry_a', root: folderOf('industry', 'industry_a') },
        countries: [{ id: 'country_a', root: folderOf('country', 'country_a') }],
      },
      source: 'set',
      problems: [],
    });
  });

  it('#1442 TC3 refuses a template with no pack folder', () => {
    expect(problemsOf('industry_a,nowhere')).toEqual([
      'template "nowhere" has no folder under packs/industry or packs/country',
    ]);
  });

  it('#1442 TC3 refuses an entry that leads to a file instead of a pack folder', () => {
    expect(problemsOf('industry_a/pack.json')).toEqual([
      'template "industry_a/pack.json" has no folder under packs/industry or packs/country',
    ]);
  });

  it.each([
    { field: 'id', manifest: { id: 'renamed' }, written: 'renamed', expected: 'industry_a' },
    { field: 'kind', manifest: { kind: 'country' }, written: 'country', expected: 'industry' },
  ])(
    '#1442 TC3 refuses a pack whose $field differs from its folder',
    ({ field, manifest, written, expected }) => {
      writePack('industry', 'industry_a', manifest);
      const path = join(folderOf('industry', 'industry_a'), 'pack.json');
      expect(problemsOf('industry_a')).toEqual([
        `template "industry_a": ${path} has the ${field} "${written}", and its folder says "${expected}"`,
      ]);
    },
  );

  it('#1442 TC3 refuses a pack without a pack.json, or whose pack.json says no id and kind', () => {
    const path = join(folderOf('country', 'country_a'), 'pack.json');
    writeFileSync(path, '{}');
    expect(problemsOf('industry_a,country_a')).toEqual([
      `template "country_a": ${path} has no id and kind`,
    ]);
    rmSync(path);
    expect(problemsOf('industry_a,country_a')).toEqual([
      expect.stringContaining(`${path} cannot be read`),
    ]);
  });

  it('#1442 TC3 refuses two industries, the same country twice, and names each', () => {
    const [repeated, industries, ...others] = problemsOf(
      'industry_a,industry_b,country_a,country_a',
    );
    expect(repeated).toBe(
      `template "country_a" (${folderOf('country', 'country_a')}) is named more than once`,
    );
    expect(industries).toContain(folderOf('industry', 'industry_a'));
    expect(industries).toContain(folderOf('industry', 'industry_b'));
    expect(others).toEqual([]);
  });

  it('#1442 TC4 lists the three faults of a setting on three lines', () => {
    writePack('industry', 'industry_a', { id: 'renamed' });
    const start = () => startingEdition('industry_a,nowhere,country_a,country_a', packsRoot);
    expect(start).toThrow(
      /^Invalid environment settings:\n- EDITION: .*"nowhere".*\n- EDITION: .*"country_a".*\n- EDITION: .*"industry_a".*$/,
    );
  });

  it('#1442 TC5 refuses countries without an industry, and does not fall back to the default', () => {
    const { edition, source, problems } = resolveEdition('country_a', packsRoot);
    expect(edition).toBeNull();
    expect(source).toBe('set');
    expect(problems).toEqual([expect.stringContaining('no industry template, only countries')]);
  });

  it('#1442 TC6 refuses an id that is both an industry and a country, naming both folders', () => {
    writePack('country', 'industry_a');
    expect(problemsOf('industry_a')).toEqual([
      `template "industry_a" is both an industry and a country: ${folderOf('industry', 'industry_a')} and ${folderOf('country', 'industry_a')}`,
    ]);
  });

  it('#1442 TC7 gives a log line that names the templates and says they were set', () => {
    expect(startingEdition('industry_a,country_a,country_b', packsRoot).logLine).toBe(
      'edition: industry industry_a, countries country_a, country_b (set by EDITION)',
    );
  });

  it('#1442 TC7 gives a log line that says the edition was defaulted', () => {
    expect(startingEdition(undefined, PACKS_ROOT).logLine).toBe(
      'edition: industry apparel, countries none (defaulted, because EDITION is not set)',
    );
  });

  it('#1442 TC9 ignores spaces around the ids', () => {
    expect(resolveEdition(' industry_a , country_a ', packsRoot).problems).toEqual([]);
  });

  it.each([
    [',', '1, 2'],
    ['industry_a,', '2'],
    ['industry_a,,country_a,', '2, 4'],
  ])('#1442 TC9 names every empty entry of "%s" in one problem', (setting, positions) => {
    const { edition, problems } = resolveEdition(setting, packsRoot);
    expect(edition).toBeNull();
    expect(problems).toEqual([`these entries are empty: ${positions}`]);
  });
});
