import { fourPointMethod, fourPointParamsSchema } from '@loomtiq/fabric-inspection';
import { createScoringRegistry, type ScoringRegistry } from '@loomtiq/quality';
import { z } from 'zod';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_APPAREL_PACK_ROOT, loadQualityPack } from './pack-source';

function registryWithFourPoint(): ScoringRegistry {
  const registry = createScoringRegistry();
  registry.register(fourPointMethod);
  return registry;
}

describe('#963 apparel quality pack', () => {
  const packRoots: string[] = [];

  afterAll(() => {
    packRoots.forEach((packRoot) => rmSync(packRoot, { recursive: true, force: true }));
  });

  /** A copy of the apparel pack whose standards file has `was` replaced by `now`. */
  function apparelPackWithStandardsEdited(was: string, now: string): string {
    const packRoot = mkdtempSync(join(tmpdir(), 'quality-pack-'));
    packRoots.push(packRoot);
    cpSync(DEFAULT_APPAREL_PACK_ROOT, packRoot, { recursive: true });
    const filePath = join(packRoot, 'quality', 'standards.json');
    const text = readFileSync(filePath, 'utf8');
    if (!text.includes(was)) {
      throw new Error(`The standards file has no ${was} to replace.`);
    }
    writeFileSync(filePath, text.replace(was, now));
    return packRoot;
  }

  it('#963 TC1 the default standard has parameters that parse and its words are English text', () => {
    const pack = loadQualityPack(registryWithFourPoint());

    const defaults = pack?.standards.filter((entry) => entry.standard.isDefault);
    expect(defaults).toHaveLength(1);
    expect(defaults?.[0]?.standard).toMatchObject({
      code: 'four_point_woven',
      label: '4-point, woven fabric',
      scoringMethodKey: 'four_point',
    });
    expect(fourPointParamsSchema.safeParse(defaults?.[0]?.parameters).success).toBe(true);
    expect(pack?.defectCatalogue.defects.map((defect) => defect.label)).toContain('Slub');
    expect(pack?.defectCatalogue.zones.map((zone) => zone.label)).toContain('Left edge');
  });

  it('#963 TC1 a standard carries the version of the pack it came from', () => {
    const { version } = z
      .object({ version: z.string() })
      .parse(JSON.parse(readFileSync(join(DEFAULT_APPAREL_PACK_ROOT, 'pack.json'), 'utf8')));

    const pack = loadQualityPack(registryWithFourPoint());

    expect(pack?.standards.map((entry) => entry.standard.packVersion)).toEqual([version]);
  });

  it('#963 TC1 a parameter that is a JSON number stops the load, naming the file and the field', () => {
    const packRoot = apparelPackWithStandardsEdited(
      '"lotAverageLimit": "16"',
      '"lotAverageLimit": 16',
    );

    expect(() => loadQualityPack(registryWithFourPoint(), packRoot)).toThrow(
      /standards\.json.*standards\.0\.parameters\.lotAverageLimit/,
    );
  });

  it('#963 TC1 a standard whose method is not registered stops the load, naming the file', () => {
    expect(() => loadQualityPack(createScoringRegistry())).toThrow(
      /standards\.json.*standards\.0\.scoringMethodKey/,
    );
  });

  it('#963 TC1 a standard word with no English text stops the load, naming the key', () => {
    const packRoot = apparelPackWithStandardsEdited(
      '"labelKey": "pack.apparel.standard.four_point_woven"',
      '"labelKey": "pack.apparel.standard.none"',
    );

    expect(() => loadQualityPack(registryWithFourPoint(), packRoot)).toThrow(
      /pack\.apparel\.standard\.none/,
    );
  });
});
