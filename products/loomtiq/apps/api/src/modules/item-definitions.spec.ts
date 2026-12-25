import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { itemDefinitionsSchema } from '@loomtiq/contracts';
import { apparelEditionAt } from './edited-pack-support';
import { topicFileProblems, topicFilesOf } from './edition-topics';
import { DEFAULT_EDITION } from './edition';
import { loadItemDefinitions } from './item-definitions';
import { readEnglishMessages } from './pack-source';
import { buildModulePorts } from './ports';

const attributes = [
  {
    code: 'attr_decimal',
    messageKey: 'pack.sample.attribute.attr_decimal',
    appliesTo: ['item'],
    valueType: 'decimal',
    unitCode: 'CMT',
  },
  {
    code: 'attr_choice',
    messageKey: 'pack.sample.attribute.attr_choice',
    appliesTo: ['item', 'variant'],
    valueType: 'enumerated',
    allowedValues: [{ value: 'one', messageKey: 'pack.sample.attribute.attr_choice.one' }],
  },
];
const classes = [
  {
    code: 'class_a',
    messageKey: 'pack.sample.class.class_a',
    requiredAttributes: ['attr_decimal'],
  },
];
const words = {
  'pack.sample.attribute.attr_decimal': 'Decimal attribute',
  'pack.sample.attribute.attr_choice': 'Choice attribute',
  'pack.sample.attribute.attr_choice.one': 'Choice one',
  'pack.sample.class.class_a': 'Class A',
};

describe('item definitions of the pack', () => {
  let packRoot: string;

  beforeEach(() => {
    packRoot = mkdtempSync(join(tmpdir(), 'item-definitions-'));
    cpSync(DEFAULT_EDITION.industry.root, packRoot, { recursive: true });
  });

  afterEach(() => {
    rmSync(packRoot, { recursive: true, force: true });
  });

  function writeJson(folder: string, fileName: string, content: object) {
    mkdirSync(join(packRoot, folder), { recursive: true });
    writeFileSync(join(packRoot, folder, fileName), JSON.stringify(content));
  }

  /** The apparel pack with the sample definitions and their words. */
  function writeDefinitions(sampleWords: Partial<typeof words> = words) {
    writeJson('master-data', 'attribute-definitions.json', { attributes });
    writeJson('master-data', 'item-classes.json', { classes });
    writeJson('i18n', 'en.json', { ...readEnglishMessages(packRoot), ...sampleWords });
  }

  /** What the API does with the pack when it starts. */
  const start = () =>
    buildModulePorts({
      db: {} as never,
      resolver: { resolve: () => Promise.reject(new Error('not used')) },
      edition: apparelEditionAt(packRoot),
    });

  it('#1457 TC1 gives the topics and a view with English labels', () => {
    writeDefinitions();

    const { topics, view } = loadItemDefinitions(packRoot);

    expect(topics).toEqual({ attributes, classes });
    expect(view).toEqual({
      classes: [{ code: 'class_a', label: 'Class A', required: ['attr_decimal'] }],
      attributes: [
        {
          code: 'attr_decimal',
          label: 'Decimal attribute',
          appliesTo: ['item'],
          valueType: 'decimal',
          unit: 'CMT',
          allowedValues: [],
        },
        {
          code: 'attr_choice',
          label: 'Choice attribute',
          appliesTo: ['item', 'variant'],
          valueType: 'enumerated',
          unit: null,
          allowedValues: [{ value: 'one', label: 'Choice one' }],
        },
      ],
    });
    expect(itemDefinitionsSchema.parse(view)).toEqual(view);
    expect(topicFilesOf(packRoot).flatMap(topicFileProblems)).toEqual([]);
  });

  it('#1457 TC2 gives empty lists for a pack without the files', () => {
    expect(loadItemDefinitions(packRoot)).toEqual({
      topics: { attributes: [], classes: [] },
      view: { attributes: [], classes: [] },
    });
  });

  it('#1457 TC3 stops the start when a class requires an undefined attribute', () => {
    writeJson('master-data', 'item-classes.json', { classes });

    expect(start).toThrow(
      `Pack file ${join(packRoot, 'master-data', 'item-classes.json')} is invalid: classes.0.requiredAttributes.0: Class "class_a" requires "attr_decimal", which is not defined.`,
    );
  });

  it.each(Object.keys(words))('#1457 TC4 stops the start when the word %s is missing', (key) => {
    const others = Object.entries(words).filter(([messageKey]) => messageKey !== key);
    writeDefinitions(Object.fromEntries(others));

    expect(start).toThrow(`key ${key}.`);
  });

  it('#1457 TC5 starts with the apparel pack as before', () => {
    expect(start().itemDefinitions.view).toEqual({ attributes: [], classes: [] });
  });
});
