import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { apparelEditionAt, editedApparelPack } from './edited-pack-support';
import { DEFAULT_EDITION } from './edition';
import { loadStockStates } from './pack-source';
import { buildModulePorts } from './ports';

const host = {
  db: {} as never,
  resolver: { resolve: () => Promise.reject(new Error('not used')) },
};
const sourceRoot = join(__dirname, '..');

describe('the edition the host runs', () => {
  it('#1441 TC1 is apparel, with its own pack, when the host gives none', () => {
    const { inventory } = buildModulePorts(host);

    expect(DEFAULT_EDITION.industry.id).toBe('apparel');
    expect(DEFAULT_EDITION.industry.root).toMatch(/packs[\\/]industry[\\/]apparel$/);
    expect(inventory.stockStates()).toEqual(loadStockStates(DEFAULT_EDITION.industry.root));
  });

  it('#1441 TC2 has no allocation policy when the pack folder it names has none', () => {
    const packRoot = editedApparelPack([]);
    try {
      rmSync(join(packRoot, 'inventory', 'allocation-policy.json'));

      const { inventory } = buildModulePorts({ ...host, edition: apparelEditionAt(packRoot) });

      expect(inventory.allocationPolicy).toBeUndefined();
    } finally {
      rmSync(packRoot, { recursive: true, force: true });
    }
  });

  it('#1441 TC4 is named the same everywhere: no host file keeps the old input or loader names', () => {
    const files = readdirSync(sourceRoot, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts') && basename(file) !== basename(__filename))
      .filter((file) =>
        /apparelPackRoot|loadApparel/.test(readFileSync(join(sourceRoot, file), 'utf8')),
      );

    expect(files).toEqual([]);
  });
});
