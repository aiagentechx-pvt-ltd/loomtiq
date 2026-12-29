import { fourPointMethod } from '@loomtiq/fabric-inspection';
import { createScoringRegistry } from '@loomtiq/quality';
import { rmSync } from 'node:fs';
import { editedApparelPack, widthLinkedTo, type PackEdit } from './edited-pack-support';
import { loadQualityPack } from './quality-pack';

const WIDTH_DEFINITION =
  '"messageKey": "pack.apparel.attribute.actual_width", "appliesTo": ["handling_unit"], "valueType": "decimal", "unitCode": "CMT", "sources": ';
const WIDTH_FROM_SUPPLIER_ONLY: PackEdit = {
  file: 'inventory/attribute-definitions.json',
  was: `${WIDTH_DEFINITION}["supplier", "measured"]`,
  now: `${WIDTH_DEFINITION}["supplier"]`,
};

describe('attribute links of the quality pack', () => {
  const packRoots: string[] = [];

  afterAll(() => {
    packRoots.forEach((packRoot) => rmSync(packRoot, { recursive: true, force: true }));
  });

  function loadEdited(edits: readonly PackEdit[]) {
    const packRoot = editedApparelPack(edits);
    packRoots.push(packRoot);
    const scoringMethods = createScoringRegistry();
    scoringMethods.register(fourPointMethod);
    return loadQualityPack(scoringMethods, packRoot);
  }

  it.each([
    {
      testCase: 'TC1',
      link: 'an attribute the pack does not define',
      edits: [widthLinkedTo('attr_a')],
      problem: 'attribute "attr_a", which the pack does not define.',
    },
    {
      testCase: 'TC2',
      link: 'an attribute that takes no measured value',
      edits: [widthLinkedTo('actual_width'), WIDTH_FROM_SUPPLIER_ONLY],
      problem: 'attribute "actual_width", which does not allow the source "measured".',
    },
    {
      testCase: 'TC3',
      link: 'an attribute that is not a decimal',
      edits: [widthLinkedTo('shade_band')],
      problem: 'attribute "shade_band", which is not a decimal but of type text.',
    },
    {
      testCase: 'TC4',
      link: 'an attribute whose unit does not convert',
      edits: [widthLinkedTo('weight_per_cone')],
      problem: 'attribute "weight_per_cone", whose unit KGM does not convert from INH.',
    },
  ])('#1422 $testCase stops the start for a link to $link', ({ edits, problem }) => {
    expect(() => loadEdited(edits)).toThrow(
      `standards.json is invalid: standards.0.characteristics.1.attributeCode: Standard "four_point_woven" links characteristic "cuttable_width" to ${problem}`,
    );
  });

  it('#1422 gives a sound link beside the standard, and keeps it out of the characteristic', () => {
    const [entry] = loadEdited([widthLinkedTo('actual_width')])?.standards ?? [];

    expect(entry?.attributeLinks).toEqual([
      { characteristicCode: 'cuttable_width', attributeCode: 'actual_width' },
    ]);
    expect(entry?.standard.characteristics[1]).toEqual({
      code: 'cuttable_width',
      label: expect.any(String),
      unit: 'INH',
      required: true,
    });
  });
});
