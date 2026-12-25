import { join } from 'node:path';
import type { ItemDefinitions } from '@loomtiq/contracts';
import {
  checkMasterDataPack,
  masterDataPackTopics,
  type ItemDefinitionTopics,
} from '@loomtiq/master-data';
import { DEFAULT_EDITION } from './edition';
import {
  describeProblems,
  englishText,
  readEnglishMessages,
  readPackTopic,
  type EnglishMessages,
} from './pack-source';

const PACK_FOLDER = 'master-data';
const ATTRIBUTE_DEFINITIONS_FILE = 'attribute-definitions.json';
const ITEM_CLASSES_FILE = 'item-classes.json';

export interface LoadedItemDefinitions {
  /** What a save is checked against. */
  readonly topics: ItemDefinitionTopics;
  /** The same definitions with their English words, for the screens. */
  readonly view: ItemDefinitions;
}

/**
 * Reads the pack's item attributes and item classes, checks them together and resolves their words.
 * Master data never opens pack files; the host does, once at start. A pack without the files has none.
 */
export function loadItemDefinitions(
  packRoot: string = DEFAULT_EDITION.industry.root,
): LoadedItemDefinitions {
  const attributes =
    readPackTopic(
      packRoot,
      { folder: PACK_FOLDER, fileName: ATTRIBUTE_DEFINITIONS_FILE },
      masterDataPackTopics['attribute-definitions'],
    )?.attributes ?? [];
  const classes =
    readPackTopic(
      packRoot,
      { folder: PACK_FOLDER, fileName: ITEM_CLASSES_FILE },
      masterDataPackTopics['item-classes'],
    )?.classes ?? [];
  const topics = { attributes, classes };
  const problems = checkMasterDataPack(topics);
  if (problems.length > 0) {
    throw new Error(
      `Pack file ${join(packRoot, PACK_FOLDER, ITEM_CLASSES_FILE)} is invalid: ${describeProblems(problems)}`,
    );
  }
  return { topics, view: itemDefinitionsView(topics, readEnglishMessages(packRoot)) };
}

function itemDefinitionsView(
  { attributes, classes }: ItemDefinitionTopics,
  messages: EnglishMessages,
): ItemDefinitions {
  return {
    classes: classes.map(({ code, messageKey, requiredAttributes }) => ({
      code,
      label: englishText(messages, messageKey, 'item class'),
      required: requiredAttributes,
    })),
    attributes: attributes.map((definition) => ({
      code: definition.code,
      label: englishText(messages, definition.messageKey, 'item attribute'),
      appliesTo: definition.appliesTo,
      valueType: definition.valueType,
      unit: definition.unitCode ?? null,
      allowedValues: (definition.allowedValues ?? []).map(({ value, messageKey }) => ({
        value,
        label: englishText(messages, messageKey, 'item attribute value'),
      })),
    })),
  };
}
