import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { countryPack, standardLists, type PackPlace } from '../packs';

describe('standard lists', () => {
  const gtm = standardLists.find((list) => list.code === 'GTM');

  it('GTM holds the ten warehouse types', () => {
    expect(gtm?.requiresGroup).toBe(true);
    expect(gtm?.values.map((value) => `${value.code}:${value.groupCode}`)).toEqual([
      'MG:M',
      'SG:S',
      'EG:C',
      'IG:I',
      'HG:H',
      'PG:B',
      'GG:G',
      'RG:L',
      'WG:W',
      'VG:V',
    ]);
  });

  it('gives every GTM value its own group letter and code', () => {
    const letters = gtm?.values.map((value) => value.groupCode) ?? [];
    expect(new Set(letters).size).toBe(letters.length);
    expect(letters.every((letter) => /^[A-Z]$/.test(letter ?? ''))).toBe(true);
    const codes = gtm?.values.map((value) => value.code.toLowerCase()) ?? [];
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('keeps tax data and fixed choices out of the generic lists', () => {
    expect(standardLists.map((list) => list.code)).toEqual(['GTM', 'PDN']);
  });
});

describe('country pack', () => {
  const pack = countryPack('in');

  it('finds a pack by country code, in any case, and nothing for an unknown country', () => {
    expect(pack?.countryCode).toBe('IN');
    expect(countryPack('ZZ')).toBeNull();
  });

  it('has contiguous levels from the country down', () => {
    const depths = pack?.levels.map((level) => level.depth) ?? [];
    expect(depths).toEqual(depths.map((_, index) => index));
    expect(new Set(pack?.levels.map((level) => level.key)).size).toBe(depths.length);
  });

  it('reaches the deepest level through state, district, taluk, pincode', () => {
    expect(pack?.levels.map((level) => level.key)).toEqual([
      'country',
      'state',
      'district',
      'taluk',
      'pincode',
    ]);
    expect(pack?.levels.map((level) => level.placeType)).toEqual([null, 'S', 'D', 'T', 'Z']);
    function depthOf(places: readonly PackPlace[]): number {
      return Math.max(...places.map((item) => 1 + depthOf(item.children ?? [])), 0);
    }
    expect(1 + depthOf(pack?.places ?? [])).toBe(pack?.levels.length);
  });

  it('has no repeated code under one parent', () => {
    function check(places: readonly PackPlace[]): void {
      const codes = places.map((item) => item.code.toLowerCase());
      expect(new Set(codes).size).toBe(codes.length);
      places.forEach((item) => check(item.children ?? []));
    }
    check(pack?.places ?? []);
  });
});

describe('rule 8: nothing about a country in module code', () => {
  const root = join(__dirname, '..');
  const files = ['application', 'api', 'domain', 'infra']
    .flatMap((folder) =>
      readdirSync(join(root, folder), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.endsWith('.ts'))
        .map((entry) => join(entry.parentPath, entry.name)),
    )
    .filter((file) => !file.includes('migrations'));

  it('names no country or level outside the country pack', () => {
    expect(files.length).toBeGreaterThan(5);
    for (const file of files) {
      const source = readFileSync(file, 'utf8');
      expect(source, file).not.toMatch(/\b(india|indian|taluk|taluka|mandal|pincode)\b/i);
    }
  });
});

describe('migration 0002', () => {
  const sql = readFileSync(
    join(__dirname, '..', 'infra', 'migrations', '0002_reference_masters.sql'),
    'utf8',
  );

  it('Rule 1: every new table has forced row-level security and a tenant policy', () => {
    const tables = [...sql.matchAll(/CREATE TABLE "reference"\."(\w+)"/g)].map((match) => match[1]);
    expect(tables.sort()).toEqual([
      'global_list',
      'global_value',
      'place',
      'place_level',
      'unit_conversion',
      'unit_of_measure',
    ]);
    for (const table of tables) {
      expect(sql).toContain(`alter table "reference"."${table}" enable row level security;`);
      expect(sql).toContain(`alter table "reference"."${table}" force row level security;`);
      expect(sql).toContain(`create policy "tenant_isolation" on "reference"."${table}"`);
    }
  });
});
