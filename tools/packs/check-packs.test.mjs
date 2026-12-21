import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { checkPacks, loadTopicsByModule } from './check-packs.mjs';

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
const catalogue = { 'pack.sample.on_hold': 'On hold' };

let topicsByModule;
let repoRoot;
let packFolder;

before(async () => {
  topicsByModule = await loadTopicsByModule();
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
  return checkPacks({ packsRoot: join(repoRoot, 'packs'), topicsByModule, repoRoot });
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
});
