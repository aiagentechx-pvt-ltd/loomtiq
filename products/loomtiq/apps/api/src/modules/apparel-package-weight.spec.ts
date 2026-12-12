import { packageWeightPackSchema } from '@loomtiq/purchasing';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_APPAREL_PACK_ROOT } from './pack-source';

function readPackFile(path: string): unknown {
  return JSON.parse(readFileSync(join(DEFAULT_APPAREL_PACK_ROOT, path), 'utf8'));
}

const weightPack = packageWeightPackSchema.parse(readPackFile('purchasing/package-weight.json'));
const englishMessages = readPackFile('i18n/en.json') as Record<string, string>;

describe('apparel pack package weight', () => {
  it('RCV-T02 TC1 allows two percent over and under the declared gross weight, with five reasons', () => {
    expect(weightPack.grossWeightTolerance).toEqual({ overPercent: '2', underPercent: '2' });
    expect(weightPack.reasons.map((reason) => reason.code)).toEqual([
      'moisture',
      'packing_material_differs',
      'length_differs',
      'declared_in_error',
      'damaged_package',
    ]);
  });

  it('RCV-T02 TC2 gives every weight reason an English text', () => {
    for (const reason of weightPack.reasons) {
      expect(englishMessages[reason.messageKey]).toEqual(expect.any(String));
    }
    expect(englishMessages['pack.apparel.weightReason.moisture']).toBe('Moisture in the material');
  });
});
