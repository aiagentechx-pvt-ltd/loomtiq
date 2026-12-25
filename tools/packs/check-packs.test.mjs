import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { checkPacks, loadPackRules } from './check-packs.mjs';

const manifest = { id: 'sample', kind: 'industry', version: '1.0.0', description: 'A sample.' };
const label = { key: 'on_hold', messageKey: 'pack.sample.on_hold', tone: 'amber', order: 1 };
const rule = { stateKey: 'on_hold', statuses: ['quality_hold'] };
const stockStates = { labels: [label], rules: [rule] };
const defects = {
  severityClasses: [{ code: 'minor', labelKey: 'pack.sample.minor' }],
  zones: [],
  defects: [{ code: 'stain', labelKey: 'pack.sample.stain', severityClasses: ['minor'] }],
};
const standards = {
  standards: [
    {
      code: 'standard_a',
      version: 1,
      labelKey: 'pack.sample.standard_a',
      unitLabelKey: 'pack.sample.unit_a',
      isDefault: true,
      minimumUnits: 1,
      characteristics: [
        { code: 'length', labelKey: 'pack.sample.length', unit: 'mtr', required: true },
      ],
      measures: [],
      scoringMethodKey: 'method_a',
      parameters: {},
    },
  ],
};
const qualityKeys = ['minor', 'stain', 'standard_a', 'unit_a', 'length'];
const qualityCatalogue = Object.fromEntries(qualityKeys.map((key) => [`pack.sample.${key}`, key]));
const qualityTopics = { 'quality/defects.json': defects, 'quality/standards.json': standards };
const itemAttribute = { code: 'attr_a', messageKey: 'pack.sample.attr_a', appliesTo: ['item'], valueType: 'text' };
const itemAttributes = { attributes: [itemAttribute] };
const itemClasses = {
  classes: [{ code: 'class_a', messageKey: 'pack.sample.class_a', requiredAttributes: ['attr_a'] }],
};
const stockAttribute = { ...itemAttribute, appliesTo: ['lot'], sources: ['supplier'] };
const catalogue = { 'pack.sample.on_hold': 'On hold' };

let packRules;
let repoRoot;
let packFolder;

before(async () => {
  packRules = await loadPackRules();
});

function writeJson(relativePath, content) {
  const path = join(packFolder, relativePath);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
}

/** A valid pack, with the parts a test wants to break replaced. */
function writePack({ pack = manifest, topics = { 'inventory/stock-states.json': stockStates }, i18n = catalogue } = {}) {
  writeJson('pack.json', pack);
  writeJson('i18n/en.json', i18n);
  Object.entries(topics).forEach(([path, content]) => writeJson(path, content));
}

function problems() {
  return checkPacks({ packsRoot: join(repoRoot, 'packs'), ...packRules, repoRoot });
}

function assertProblem(expectedParts) {
  const found = problems();
  assert.ok(
    found.some((problem) => expectedParts.every((part) => problem.includes(part))),
    `no problem names ${expectedParts.join(' and ')}; got:\n${found.join('\n')}`,
  );
}

describe('pack check', () => {
  before(() => {
    repoRoot = mkdtempSync(join(tmpdir(), 'loomtiq-packs-'));
  });

  after(() => {
    rmSync(repoRoot, { recursive: true, force: true });
  });

  function freshPack(options) {
    rmSync(join(repoRoot, 'packs'), { recursive: true, force: true });
    packFolder = join(repoRoot, 'packs', 'industry', 'sample');
    writePack(options);
  }

  it('INV-T08 TC3 accepts a valid pack', () => {
    freshPack();
    assert.deepEqual(problems(), []);
  });

  it('INV-T08 TC3 names a rule whose state has no label', () => {
    freshPack({
      topics: { 'inventory/stock-states.json': { ...stockStates, rules: [{ stateKey: 'lost', statuses: ['damaged'] }, rule] } },
    });
    assertProblem(['inventory/stock-states.json', 'rules.0.stateKey', '"lost"']);
  });

  it('INV-T08 TC3 names a label key listed twice', () => {
    freshPack({
      topics: { 'inventory/stock-states.json': { ...stockStates, labels: [label, label] } },
    });
    assertProblem(['inventory/stock-states.json', 'labels.1.key', '"on_hold"']);
  });

  it('INV-T08 TC3 names an unknown tone', () => {
    freshPack({
      topics: { 'inventory/stock-states.json': { ...stockStates, labels: [{ ...label, tone: 'plaid' }] } },
    });
    assertProblem(['inventory/stock-states.json', 'labels.0.tone']);
  });

  it('INV-T08 TC3 names a topic no module declares', () => {
    freshPack({ topics: { 'inventory/colours.json': {}, 'inventory/stock-states.json': stockStates } });
    assertProblem(['inventory/colours.json', '"colours"']);
  });

  it('INV-T08 TC3 names a module that does not exist', () => {
    freshPack({ topics: { 'weaving/looms.json': {}, 'inventory/stock-states.json': stockStates } });
    assertProblem(['weaving/looms.json', '"weaving"']);
  });

  it('INV-T08 TC3 names a file that is not JSON', () => {
    freshPack({ topics: { 'inventory/stock-states.json': 'not json' } });
    assertProblem(['inventory/stock-states.json', 'not valid JSON']);
  });

  it('INV-T08 TC3 names a message key missing from the catalogue', () => {
    freshPack({ i18n: {} });
    assertProblem(['i18n/en.json', '"pack.sample.on_hold"', 'missing']);
  });

  it('INV-T08 TC3 names a catalogue key no pack file uses', () => {
    freshPack({ i18n: { ...catalogue, 'pack.sample.spare': 'Spare' } });
    assertProblem(['i18n/en.json', '"pack.sample.spare"', 'not used']);
  });

  it('FPI-07 TC1 accepts a valid quality folder', () => {
    freshPack({ topics: qualityTopics, i18n: qualityCatalogue });
    assert.deepEqual(problems(), []);
  });

  it('FPI-07 TC2 names an unknown topic file in the quality folder', () => {
    freshPack({ topics: { ...qualityTopics, 'quality/colours.json': {} }, i18n: qualityCatalogue });
    assertProblem(['quality/colours.json', '"colours"']);
  });

  it('FPI-07 TC3 names a catalogue key no quality file uses', () => {
    freshPack({
      topics: qualityTopics,
      i18n: { ...qualityCatalogue, 'pack.sample.spare': 'Spare' },
    });
    assertProblem(['i18n/en.json', '"pack.sample.spare"', 'not used']);
  });

  it('INV-T08 TC3 names a pack.json without a version', () => {
    const withoutVersion = { ...manifest };
    delete withoutVersion.version;
    freshPack({ pack: withoutVersion });
    assertProblem(['pack.json', 'version']);
  });

  function freshMasterDataPack(topics) {
    const usedKeys = JSON.stringify(topics).match(/pack\.sample\.\w+/g) ?? [];
    freshPack({ topics, i18n: Object.fromEntries(usedKeys.map((key) => [key, key])) });
  }

  it('#1454 TC1 accepts a class that requires an attribute the pack defines', () => {
    freshMasterDataPack({
      'master-data/attribute-definitions.json': itemAttributes,
      'master-data/item-classes.json': itemClasses,
    });
    assert.deepEqual(problems(), []);
  });

  it('#1454 TC2 names a class that requires an attribute the pack does not define', () => {
    freshMasterDataPack({
      'master-data/attribute-definitions.json': {
        attributes: [{ ...itemAttribute, code: 'attr_b' }],
      },
      'master-data/item-classes.json': itemClasses,
    });
    assertProblem(['master-data/item-classes.json', '"class_a"', '"attr_a"']);
  });

  it('#1454 TC3 names both files when item and stock attributes share a code', () => {
    freshMasterDataPack({
      'inventory/attribute-definitions.json': { attributes: [stockAttribute] },
      'master-data/attribute-definitions.json': itemAttributes,
    });
    assertProblem([
      'master-data/attribute-definitions.json',
      'inventory/attribute-definitions.json',
      '"attr_a"',
    ]);
  });

  it('#1454 TC4 accepts item and stock attributes with different codes', () => {
    freshMasterDataPack({
      'inventory/attribute-definitions.json': { attributes: [{ ...stockAttribute, code: 'attr_b' }] },
      'master-data/attribute-definitions.json': itemAttributes,
    });
    assert.deepEqual(problems(), []);
  });

  it('#1454 TC5 names every required attribute when the pack defines none', () => {
    freshMasterDataPack({
      'master-data/item-classes.json': {
        classes: [{ ...itemClasses.classes[0], requiredAttributes: ['attr_a', 'attr_b'] }],
      },
    });
    assertProblem(['master-data/item-classes.json', '"attr_a"']);
    assertProblem(['master-data/item-classes.json', '"attr_b"']);
  });

  it('#1454 TC5 does not report the classes when the attribute file is not valid', () => {
    freshMasterDataPack({
      'master-data/attribute-definitions.json': { attributes: [{ ...itemAttribute, code: 'Bad' }] },
      'master-data/item-classes.json': itemClasses,
    });
    assert.ok(problems().every((problem) => !problem.includes('item-classes.json')));
    assertProblem(['master-data/attribute-definitions.json', 'attributes.0.code']);
  });

  it('#1454 TC6 accepts every pack in the repository', () => {
    const realRepoRoot = join(import.meta.dirname, '../..');
    assert.deepEqual(
      checkPacks({ packsRoot: join(realRepoRoot, 'packs'), ...packRules, repoRoot: realRepoRoot }),
      [],
    );
  });
});
