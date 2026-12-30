import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, describe, it } from 'node:test';
import { checkPacks, loadDeclarations } from './check-packs.mjs';

const repositoryPacks = join(dirname(fileURLToPath(import.meta.url)), '../../packs/industry');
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
const countedBand = {
  lotSizeFrom: 1,
  lotSizeTo: null,
  sampleSize: 8,
  classes: { minor: { accept: 1, reject: 2 } },
};
const samplingTables = {
  tables: [{ code: 'table_a', labelKey: 'pack.sample.table_a', bands: [countedBand] }],
};
/** The sample standard, judged by the table `table_a`. */
const tableStandards = {
  standards: [
    {
      ...standards.standards[0],
      scoringMethodKey: 'acceptance_count',
      sampling: {
        method: 'acceptance_table',
        basis: 'units',
        selection: 'systematic',
        tableCode: 'table_a',
        flaggedUnitsJoin: false,
        onUnitFail: { action: 'none' },
      },
    },
  ],
};
const tableCatalogue = { ...qualityCatalogue, 'pack.sample.table_a': 'Table A' };
const itemAttribute = {
  code: 'attr_a',
  messageKey: 'pack.sample.attr_a',
  appliesTo: ['item'],
  valueType: 'text',
};
const itemAttributes = { attributes: [itemAttribute] };
const itemClasses = {
  classes: [{ code: 'class_a', messageKey: 'pack.sample.class_a', requiredAttributes: ['attr_a'] }],
};
const stockAttribute = { ...itemAttribute, appliesTo: ['lot'], sources: ['supplier'] };
const stopReason = { code: 'reason_a', messageKey: 'pack.sample.reason_a' };
const stopReasonWords = { [stopReason.messageKey]: 'Reason A' };
const catalogue = { 'pack.sample.on_hold': 'On hold' };
/** The packs of this repository that say when a place counts as nearly full. */
const nearlyFullPacks = [
  { issue: '#1772', pack: 'apparel' },
  { issue: '#1773', pack: 'paints' },
];
/** The packs of this repository that list hold reasons, each with the key of one reason. */
const holdReasonPacks = [
  { issue: '#1761', pack: 'apparel', key: 'pack.apparel.holdReason.damage_suspected' },
  { issue: '#1762', pack: 'paints', key: 'pack.paints.holdReason.leaking' },
];
/** The packs of this repository that score suppliers. */
const scorecardPacks = [
  { issue: '#1800', pack: 'apparel' },
  { issue: '#1801', pack: 'paints' },
];

let declarations;
let repoRoot;
let packFolder;

before(async () => {
  declarations = await loadDeclarations();
});

function writeJson(relativePath, content, folder = packFolder) {
  const path = join(folder, relativePath);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
}

/** A valid pack, with the parts a test wants to break replaced. */
function writePack({
  pack = manifest,
  topics = { 'inventory/stock-states.json': stockStates },
  i18n = catalogue,
} = {}) {
  writeJson('pack.json', pack);
  writeJson('i18n/en.json', i18n);
  Object.entries(topics).forEach(([path, content]) => writeJson(path, content));
}

function problems() {
  return checkPacks({ packsRoot: join(repoRoot, 'packs'), ...declarations, repoRoot });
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

  /** A copy of one industry pack of this repository, for a test to change one of its files. */
  function copyRepositoryPack(name) {
    rmSync(join(repoRoot, 'packs'), { recursive: true, force: true });
    packFolder = join(repoRoot, 'packs', 'industry', name);
    cpSync(join(repositoryPacks, name), packFolder, { recursive: true });
  }

  function readCopiedJson(relativePath) {
    return JSON.parse(readFileSync(join(packFolder, relativePath), 'utf8'));
  }

  it('INV-T08 TC3 accepts a valid pack', () => {
    freshPack();
    assert.deepEqual(problems(), []);
  });

  it('INV-T08 TC3 names a rule whose state has no label', () => {
    freshPack({
      topics: {
        'inventory/stock-states.json': {
          ...stockStates,
          rules: [{ stateKey: 'lost', statuses: ['damaged'] }, rule],
        },
      },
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
      topics: {
        'inventory/stock-states.json': { ...stockStates, labels: [{ ...label, tone: 'plaid' }] },
      },
    });
    assertProblem(['inventory/stock-states.json', 'labels.0.tone']);
  });

  it('INV-T08 TC3 names a topic no module declares', () => {
    freshPack({
      topics: { 'inventory/colours.json': {}, 'inventory/stock-states.json': stockStates },
    });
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

  it('INV-T08 TC3 #1747 TC2 #1748 TC2 names a message key missing from the catalogue', () => {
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

  it('#2046 TC1 names a standard whose sampling table the pack does not have', () => {
    freshPack({
      topics: { ...qualityTopics, 'quality/standards.json': tableStandards },
      i18n: qualityCatalogue,
    });
    assertProblem(['quality/standards.json', 'standards.0.sampling.tableCode', '"table_a"']);
  });

  it('#2046 TC2 names a sampling table that counts a severity class the pack does not have', () => {
    const classes = { ...countedBand.classes, major: { accept: 0, reject: 1 } };
    const tables = [{ ...samplingTables.tables[0], bands: [{ ...countedBand, classes }] }];
    freshPack({
      topics: { ...qualityTopics, 'quality/sampling-tables.json': { tables } },
      i18n: tableCatalogue,
    });
    assertProblem(['quality/sampling-tables.json', '"major"']);
  });

  it('#2046 TC3 accepts a standard that is judged by a table of its pack', () => {
    freshPack({
      topics: {
        ...qualityTopics,
        'quality/standards.json': tableStandards,
        'quality/sampling-tables.json': samplingTables,
      },
      i18n: tableCatalogue,
    });
    assert.deepEqual(problems(), []);
  });

  it('#2046 TC5 accepts a sampling table that no standard uses', () => {
    freshPack({
      topics: { ...qualityTopics, 'quality/sampling-tables.json': samplingTables },
      i18n: tableCatalogue,
    });
    assert.deepEqual(problems(), []);
  });

  it('INV-T08 TC3 names a pack.json without a version', () => {
    const withoutVersion = { ...manifest };
    delete withoutVersion.version;
    freshPack({ pack: withoutVersion });
    assertProblem(['pack.json', 'version']);
  });

  /** Adds a second pack beside the sample; the sample stays the pack `writeJson` writes to. */
  function addPack({ kind, id, ...parts }) {
    const samplePack = packFolder;
    packFolder = join(repoRoot, 'packs', kind, id);
    writePack({ pack: { ...manifest, id, kind }, topics: {}, i18n: {}, ...parts });
    packFolder = samplePack;
  }

  it('#1447 TC1 names a key of a pack file without the pack prefix, with the file', () => {
    const otherLabel = { ...label, messageKey: 'other.key' };
    freshPack({
      topics: { 'inventory/stock-states.json': { ...stockStates, labels: [otherLabel] } },
      i18n: {},
    });
    assert.deepEqual(problems(), [
      'packs/industry/sample/inventory/stock-states.json: "other.key" does not start with "pack.sample."',
    ]);
  });

  it('#1447 TC1 takes the prefix from the id of the manifest', () => {
    freshPack({ pack: { ...manifest, id: 'renamed' } });
    assertProblem(['inventory/stock-states.json', '"pack.sample.on_hold"', '"pack.renamed."']);
  });

  it('#1447 TC2 names a translation in the English file of an industry pack', () => {
    freshPack({ i18n: { ...catalogue, 'shell.skip': 'Skip' } });
    assertProblem(['i18n/en.json', '"shell.skip"', 'may not translate']);
  });

  it('#1447 TC2 accepts a translation in the English file of a country pack', () => {
    freshPack();
    addPack({ kind: 'country', id: 'land', i18n: { 'shell.skip': 'Skip' } });
    assert.deepEqual(problems(), []);
  });

  it('#1447 TC3 accepts a translation of a key of the product or of another pack', () => {
    freshPack();
    addPack({ kind: 'country', id: 'land' });
    const words = { 'shell.skip': 'Zum Inhalt', 'pack.sample.on_hold': 'Gesperrt' };
    writeJson('i18n/de.json', words, join(repoRoot, 'packs', 'country', 'land'));
    assert.deepEqual(problems(), []);
  });

  it('#1447 TC3 names a translation of a key nobody defines', () => {
    freshPack();
    writeJson('i18n/de.json', { 'pack.lost.word': 'Wort' });
    assertProblem(['i18n/de.json', '"pack.lost.word"', 'translates a key nobody defines']);
  });

  it('#1447 TC4 #1447 TC5 names an own key no pack file uses, in any language', () => {
    freshPack();
    writeJson('i18n/de.json', { 'pack.sample.spare': 'Ersatz' });
    assertProblem(['i18n/de.json', '"pack.sample.spare"', 'not used']);
  });

  it('#1447 TC5 accepts the own words of a pack in another language', () => {
    freshPack();
    writeJson('i18n/de.json', { 'pack.sample.on_hold': 'Gesperrt' });
    assert.deepEqual(problems(), []);
  });

  it('#1447 TC5 names an English file that is not JSON once, and no missing words', () => {
    freshPack({ i18n: 'not json' });
    const found = problems();
    assert.equal(found.length, 1);
    assert.match(found[0], /i18n\/en\.json: not valid JSON/);
  });

  it('#1447 TC6 names a manifest whose id differs from its folder', () => {
    freshPack({ pack: { ...manifest, id: 'renamed' } });
    assertProblem(['pack.json', '"renamed"', '"sample"']);
  });

  it('#1447 TC6 names a manifest whose kind differs from its parent folder', () => {
    freshPack({ pack: { ...manifest, kind: 'country' } });
    assertProblem(['pack.json', '"country"', '"industry"']);
  });

  /** A pack that holds the topic `inventory/stock-states.json`. */
  const statesPack = (kind, id) => ({
    kind,
    id,
    topics: {
      'inventory/stock-states.json': {
        ...stockStates,
        labels: [{ ...label, messageKey: `pack.${id}.on_hold` }],
      },
    },
    i18n: { [`pack.${id}.on_hold`]: 'On hold' },
  });

  it('#1448 TC1 names a topic that an industry pack and a country pack both hold', () => {
    freshPack();
    addPack(statesPack('country', 'land'));
    assert.deepEqual(problems(), [
      'packs/industry/sample/inventory/stock-states.json and packs/country/land/inventory/stock-states.json: an industry pack and a country pack may not hold the same topic',
    ]);
  });

  it('#1448 TC2 accepts a topic that two industry packs hold', () => {
    freshPack();
    addPack(statesPack('industry', 'other'));
    assert.deepEqual(problems(), []);
  });

  it('#1448 TC3 accepts a topic that two country packs hold', () => {
    freshPack({ topics: {}, i18n: {} });
    addPack(statesPack('country', 'land'));
    addPack(statesPack('country', 'coast'));
    assert.deepEqual(problems(), []);
  });

  it('#1448 TC4 names a key that an industry pack defines and a country pack words again', () => {
    freshPack();
    addPack({ kind: 'country', id: 'land', i18n: { 'pack.sample.on_hold': 'Held' } });
    assert.deepEqual(problems(), [
      'packs/industry/sample/i18n/en.json and packs/country/land/i18n/en.json: "pack.sample.on_hold" has words in both an industry pack and a country pack',
    ]);
  });

  it('#1448 TC4 names a key that an industry pack and a country pack both translate', () => {
    freshPack();
    addPack({ kind: 'country', id: 'land' });
    const words = { 'shell.skip': 'Zum Inhalt' };
    writeJson('i18n/de.json', words);
    writeJson('i18n/de.json', words, join(repoRoot, 'packs', 'country', 'land'));
    assert.deepEqual(problems(), [
      'packs/industry/sample/i18n/de.json and packs/country/land/i18n/de.json: "shell.skip" has words in both an industry pack and a country pack',
    ]);
  });

  it('#1448 TC5 accepts a key that two packs of one kind both translate', () => {
    freshPack();
    const words = { 'shell.skip': 'Skip' };
    addPack({ kind: 'country', id: 'land', i18n: words });
    addPack({ kind: 'country', id: 'coast', i18n: words });
    assert.deepEqual(problems(), []);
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
      'inventory/attribute-definitions.json': {
        attributes: [{ ...stockAttribute, code: 'attr_b' }],
      },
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

  it('#1610 TC1 names a topic file without the .json ending, which the API would not read', () => {
    freshPack({ topics: { 'inventory/stock-states': stockStates }, i18n: {} });
    assert.deepEqual(problems(), [
      'packs/industry/sample/inventory/stock-states: the name of a pack file ends in ".json"',
    ]);
  });

  it('#1610 TC2 names a language file without the .json ending', () => {
    freshPack();
    writeJson('i18n/de', { 'pack.sample.on_hold': 'Gesperrt' });
    assert.deepEqual(problems(), [
      'packs/industry/sample/i18n/de: the name of a pack file ends in ".json"',
    ]);
  });

  it('#1995 TC1 accepts the stop reasons of a pack', () => {
    freshPack({
      topics: { 'gate/stop-reasons.json': { reasons: [stopReason] } },
      i18n: stopReasonWords,
    });
    assert.deepEqual(problems(), []);
  });

  it('#1995 TC2 names a stop reason listed twice', () => {
    freshPack({
      topics: { 'gate/stop-reasons.json': { reasons: [stopReason, stopReason] } },
      i18n: stopReasonWords,
    });
    assertProblem(['gate/stop-reasons.json', 'reasons.1', '"reason_a"']);
  });

  it('#1995 TC3 names a gate file that is no topic of gate', () => {
    freshPack({ topics: { 'gate/unknown-topic.json': {} }, i18n: {} });
    assertProblem(['gate/unknown-topic.json', 'module "gate" has no topic "unknown-topic"']);
  });

  it('#1995 TC4 names a stop reason that has no words', () => {
    freshPack({ topics: { 'gate/stop-reasons.json': { reasons: [stopReason] } }, i18n: {} });
    assertProblem(['i18n/en.json', '"pack.sample.reason_a"', 'missing']);
  });

  holdReasonPacks.forEach(({ issue, pack, key }) => {
    it(`${issue} TC1 the ${pack} pack passes the check with its hold reasons`, () => {
      copyRepositoryPack(pack);
      const messageKeys = readCopiedJson('inventory/hold-reasons.json').reasons.map(
        ({ messageKey }) => messageKey,
      );
      assert.ok(messageKeys.includes(key));
      assert.deepEqual(problems(), []);
    });

    it(`${issue} TC2 names a hold reason of the ${pack} pack that has no words`, () => {
      copyRepositoryPack(pack);
      const words = readCopiedJson('i18n/en.json');
      // JSON leaves out a key whose value is undefined.
      writeJson('i18n/en.json', { ...words, [key]: undefined });
      assertProblem(['i18n/en.json', `"${key}"`]);
    });
  });

  scorecardPacks.forEach(({ issue, pack }) => {
    const bestGradeKey = `pack.${pack}.supplierGrade.a`;

    it(`${issue} TC1 the ${pack} pack passes the check with its supplier scorecard`, () => {
      copyRepositoryPack(pack);
      const { bands } = readCopiedJson('quality/scorecard.json');
      assert.equal(bands[0].labelKey, bestGradeKey);
      assert.deepEqual(problems(), []);
    });

    it(`${issue} TC2 names a grade of the ${pack} pack that has no words`, () => {
      copyRepositoryPack(pack);
      const words = readCopiedJson('i18n/en.json');
      // JSON leaves out a key whose value is undefined.
      writeJson('i18n/en.json', { ...words, [bestGradeKey]: undefined });
      assertProblem(['i18n/en.json', `"${bestGradeKey}"`]);
    });
  });

  function stopReasonsOf(pack) {
    copyRepositoryPack(pack);
    return readCopiedJson('gate/stop-reasons.json').reasons;
  }

  [
    { testCase: 'TC1', pack: 'apparel' },
    { testCase: 'TC2', pack: 'paints' },
  ].forEach(({ testCase, pack }) => {
    it(`#1997 ${testCase} TC3 the ${pack} pack passes the check, with words for every stop reason`, () => {
      const messageKeys = stopReasonsOf(pack).map(({ messageKey }) => messageKey);
      const words = readCopiedJson('i18n/en.json');
      assert.deepEqual(
        messageKeys.filter((key) => !words[key]),
        [],
      );
      assert.deepEqual(problems(), []);
    });
  });

  it('#1997 TC4 only the reason "other" needs a note', () => {
    const withNote = stopReasonsOf('apparel').filter(({ noteRequired }) => noteRequired);
    assert.deepEqual(
      withNote.map(({ code }) => code),
      ['other'],
    );
  });

  it('#1997 TC5 both packs list the same stop reasons in the same order', () => {
    const codesOf = (pack) => stopReasonsOf(pack).map(({ code }) => code);
    assert.deepEqual(codesOf('paints'), codesOf('apparel'));
  });

  nearlyFullPacks.forEach(({ issue, pack }) => {
    it(`${issue} TC1 the ${pack} pack passes the check with its share for nearly full places`, () => {
      copyRepositoryPack(pack);
      assert.equal(readCopiedJson('inventory/place-zones.json').nearlyFullPercent, 85);
      assert.deepEqual(problems(), []);
    });

    [0, 101].forEach((nearlyFullPercent) => {
      it(`${issue} TC2 refuses ${nearlyFullPercent} percent in the ${pack} pack`, () => {
        copyRepositoryPack(pack);
        const placeZones = readCopiedJson('inventory/place-zones.json');
        writeJson('inventory/place-zones.json', { ...placeZones, nearlyFullPercent });
        assertProblem(['inventory/place-zones.json', 'nearlyFullPercent']);
      });
    });
  });

  it('#1610 TC3 #1447 TC7 #1448 TC6 #1454 TC6 #1747 TC1 #1748 TC1 #1995 TC5 #2046 TC4 accepts every pack of the repository', () => {
    const repository = join(dirname(fileURLToPath(import.meta.url)), '../..');
    const found = checkPacks({
      packsRoot: join(repository, 'packs'),
      ...declarations,
      repoRoot: repository,
    });
    assert.deepEqual(found, []);
  });
});
