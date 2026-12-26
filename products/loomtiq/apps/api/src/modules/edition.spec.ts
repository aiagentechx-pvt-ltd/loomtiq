import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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
  function writePack(
    kind: PackKind,
    id: string,
    manifest: { id?: string; kind?: string; version?: string } = {},
  ) {
    mkdirSync(folderOf(kind, id), { recursive: true });
    const complete = { id, kind, version: '1.0.0', description: 'A sample.', ...manifest };
    writeFileSync(join(folderOf(kind, id), 'pack.json'), JSON.stringify(complete));
  }

  /** Writes one topic file of a pack and gives its path. */
  function writeTopic(kind: PackKind, id: string, file: { topic: string; text: string }): string {
    const path = join(folderOf(kind, id), file.topic);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, file.text);
    return path;
  }

  const stockCount = { topic: 'inventory/stock-count.json', text: '{ "maxLines": 100 }' };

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

  it('#1443 TC7 refuses a pack without a pack.json, or with one that is not complete', () => {
    writePack('industry', 'industry_a', { version: '1' });
    const versionPath = join(folderOf('industry', 'industry_a'), 'pack.json');
    const missingPath = join(folderOf('country', 'country_a'), 'pack.json');
    rmSync(missingPath);
    expect(problemsOf('industry_a,country_a')).toEqual([
      expect.stringContaining(`template "industry_a": ${versionPath}: version: `),
      expect.stringContaining(`template "country_a": ${missingPath} cannot be read`),
    ]);
  });

  it('#1443 TC7 names every field that a pack.json leaves out', () => {
    const path = join(folderOf('industry', 'industry_a'), 'pack.json');
    writeFileSync(path, '{}');
    expect(problemsOf('industry_a')).toEqual(
      ['id', 'kind', 'version', 'description'].map((field) =>
        expect.stringContaining(`${path}: ${field}: `),
      ),
    );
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

  it('#1443 TC1 refuses a topic file that is not JSON and one that fails its schema, with the key', () => {
    const notJson = writeTopic('industry', 'industry_a', {
      topic: 'inventory/place-zones.json',
      text: 'not json',
    });
    const tooMany = writeTopic('industry', 'industry_a', {
      ...stockCount,
      text: '{ "maxLines": 0 }',
    });
    expect(problemsOf('industry_a')).toEqual([
      expect.stringContaining(`template "industry_a": ${notJson} cannot be read`),
      expect.stringContaining(`template "industry_a": ${tooMany}: maxLines: `),
    ]);
  });

  it('#1443 TC2 refuses a topic no module declares and a folder no module has', () => {
    const colours = writeTopic('industry', 'industry_a', {
      topic: 'inventory/colours.json',
      text: '{}',
    });
    const looms = writeTopic('industry', 'industry_a', { topic: 'weaving/looms.json', text: '{}' });
    expect(problemsOf('industry_a')).toEqual([
      `template "industry_a": ${colours}: module "inventory" has no topic "colours"`,
      `template "industry_a": ${looms}: no module "weaving" reads packs`,
    ]);
  });

  const stopReason = { code: 'reason_a', messageKey: 'pack.sample.reason_a' };

  it('#1996 TC1 accepts the stop reasons of a pack', () => {
    writeTopic('industry', 'industry_a', {
      topic: 'gate/stop-reasons.json',
      text: JSON.stringify({ reasons: [stopReason] }),
    });
    expect(problemsOf('industry_a')).toEqual([]);
  });

  it('#1996 TC2 refuses a stop reason listed twice, naming the file', () => {
    const path = writeTopic('industry', 'industry_a', {
      topic: 'gate/stop-reasons.json',
      text: JSON.stringify({ reasons: [stopReason, stopReason] }),
    });
    expect(problemsOf('industry_a')).toEqual([
      `template "industry_a": ${path}: reasons.1: Reason "reason_a" is listed more than once.`,
    ]);
  });

  it('#1996 TC3 refuses a gate file that is no topic of gate', () => {
    const path = writeTopic('industry', 'industry_a', {
      topic: 'gate/unknown-topic.json',
      text: '{}',
    });
    expect(problemsOf('industry_a')).toEqual([
      `template "industry_a": ${path}: module "gate" has no topic "unknown-topic"`,
    ]);
  });

  it('#1443 TC2 refuses a topic file without the .json ending, which no loader would read', () => {
    const path = writeTopic('industry', 'industry_a', {
      ...stockCount,
      topic: 'inventory/stock-count',
    });
    expect(problemsOf('industry_a')).toEqual([
      `template "industry_a": ${path}: a topic file is named "<topic>.json"`,
    ]);
  });

  it('#1443 TC3 refuses a topic given by an industry and a country, naming both files', () => {
    const industryPath = writeTopic('industry', 'industry_a', stockCount);
    const countryPath = writeTopic('country', 'country_a', stockCount);
    expect(problemsOf('industry_a,country_a')).toEqual([
      `an industry and a country both give the topic ${stockCount.topic}: ${industryPath} and ${countryPath}`,
    ]);
  });

  it('#1443 TC4 accepts a topic given by two countries', () => {
    writeTopic('country', 'country_a', stockCount);
    writeTopic('country', 'country_b', stockCount);
    expect(problemsOf('industry_a,country_a,country_b')).toEqual([]);
  });

  it('#1443 TC5 shows the faults of the setting and of the packs in one start error', () => {
    writeTopic('industry', 'industry_a', { ...stockCount, text: 'not json' });
    expect(() => startingEdition('industry_a,nowhere', packsRoot)).toThrow(
      /^Invalid environment settings:\n- EDITION: .*"nowhere".*\n- EDITION: .*stock-count\.json cannot be read.*$/,
    );
  });

  it.each(['apparel', 'paints'])('#1443 TC6 #1996 TC4 accepts the %s pack', (pack) => {
    expect(resolveEdition(pack, PACKS_ROOT).problems).toEqual([]);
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
