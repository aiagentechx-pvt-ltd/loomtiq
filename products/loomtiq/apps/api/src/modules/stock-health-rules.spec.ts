import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apparelEditionAt } from './edited-pack-support';
import { DEFAULT_EDITION } from './edition';
import { readEnglishMessages } from './pack-source';
import { buildModulePorts } from './ports';
import { loadStockHealthRules } from './stock-health-rules';

const noOneResolves = { resolve: () => Promise.reject(new Error('not used')) };

describe('the age bands and idle days of the edition', () => {
  let packRoot = '';

  beforeEach(() => {
    packRoot = mkdtempSync(join(tmpdir(), 'stock-health-pack-'));
    cpSync(DEFAULT_EDITION.industry.root, packRoot, { recursive: true });
  });

  afterEach(() => {
    rmSync(packRoot, { recursive: true, force: true });
  });

  it('#1789 TC1 serves the bands of the edition', () => {
    const { inventory } = buildModulePorts({ db: {} as never, resolver: noOneResolves });

    const rules = inventory.stockHealth?.();

    expect(rules?.ageBands).toHaveLength(6);
    expect(rules?.ageBands[0]).toEqual({ label: '0–30 days', firstDay: 0, lastDay: 30 });
    expect(rules?.ageBands.at(-1)).toEqual({
      label: 'Over 360 days',
      firstDay: 361,
      lastDay: null,
    });
    expect(rules?.oldAfterDays).toBe(180);
    expect(rules?.idleDayChoices[0]).toBe(90);
  });

  it('#1789 TC2 starts without the topic', () => {
    rmSync(join(packRoot, 'inventory', 'stock-health.json'));

    const { inventory } = buildModulePorts({
      db: {} as never,
      resolver: noOneResolves,
      edition: apparelEditionAt(packRoot),
    });

    expect(inventory.stockHealth).toBeUndefined();
  });

  it('#1789 TC2 does not start when a band has no words, and names the key', () => {
    const { 'pack.apparel.stockAge.band_1': _removed, ...others } = readEnglishMessages(packRoot);
    writeFileSync(join(packRoot, 'i18n', 'en.json'), JSON.stringify(others));

    expect(() => loadStockHealthRules(packRoot)).toThrow('pack.apparel.stockAge.band_1');
  });
});
