import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { StockStateLabel } from '@loomtiq/contracts';
import {
  allocationPolicyPackSchema,
  attributeDefinitionsPackSchema,
  checkTrackingPack,
  handlingUnitTypesPackSchema,
  placeZonesPackSchema,
  stockCountPackSchema,
  stockStatesPackSchema,
  type AllocationPolicyPack,
  type AttributeDefinition,
  type PlaceZonesPack,
  type StockCountPack,
  type StockStateRule,
  type TrackingDefinitions,
} from '@loomtiq/inventory';
import {
  labelReprintReasonsPackSchema,
  labelTemplatesPackSchema,
  type LabelTemplateEntry,
  type ReprintReasonEntry,
} from '@loomtiq/labelling';
import { unitInfo } from '@loomtiq/quantity';
import {
  packageIssueReasonsPackSchema,
  packageWeightPackSchema,
  type PackageType,
  type PackageWeightRules,
  type WordedReason,
} from '@loomtiq/purchasing';
import type { z } from 'zod';
import { DEFAULT_EDITION } from './edition';

export interface ResolvedStockStates {
  readonly labels: readonly StockStateLabel[];
  readonly rules: readonly StockStateRule[];
}

export type EnglishMessages = Readonly<Record<string, string>>;

export function readEnglishMessages(packRoot: string): EnglishMessages {
  return JSON.parse(readFileSync(join(packRoot, 'i18n', 'en.json'), 'utf8')) as EnglishMessages;
}

export function englishText(
  messages: EnglishMessages,
  messageKey: string,
  subject: string,
): string {
  const text = messages[messageKey];
  if (text === undefined) {
    throw new Error(`Missing English text for ${subject} key ${messageKey}.`);
  }
  return text;
}

/**
 * Reads the pack's stock states and resolves message keys to English text once.
 * Inventory never opens pack files; the host does (Q10).
 */
export function loadStockStates(
  packRoot: string = DEFAULT_EDITION.industry.root,
): ResolvedStockStates {
  const raw = JSON.parse(
    readFileSync(join(packRoot, 'inventory', 'stock-states.json'), 'utf8'),
  ) as unknown;
  const pack = stockStatesPackSchema.parse(raw);
  const messages = readEnglishMessages(packRoot);
  return {
    labels: pack.labels.map((label) => ({
      key: label.key,
      label: englishText(messages, label.messageKey, 'stock-state'),
      tone: label.tone,
      order: label.order,
    })),
    rules: pack.rules,
  };
}

const ATTRIBUTE_DEFINITIONS_FILE = 'attribute-definitions.json';
const HANDLING_UNIT_TYPES_FILE = 'handling-unit-types.json';
const ALLOCATION_POLICY_FILE = 'allocation-policy.json';
const STOCK_COUNT_FILE = 'stock-count.json';
const PLACE_ZONES_FILE = 'place-zones.json';
const PACKAGE_WEIGHT_FILE = 'package-weight.json';
const PACKAGE_ISSUE_REASONS_FILE = 'package-issue-reasons.json';

const LABEL_TEMPLATES_FILE = 'label-templates.json';
const REPRINT_REASONS_FILE = 'label-reprint-reasons.json';

function labellingFile(fileName: string) {
  return { folder: 'labelling', fileName };
}

export function describeProblems(
  problems: readonly { path: readonly PropertyKey[]; message: string }[],
) {
  return problems.map((problem) => `${problem.path.join('.')}: ${problem.message}`).join('; ');
}

function inventoryFile(fileName: string) {
  return { folder: 'inventory', fileName };
}

/** A file the pack does not have is not an error: that pack has nothing to say on the topic. */
export function readPackTopic<Topic>(
  packRoot: string,
  topicFile: { readonly folder: string; readonly fileName: string },
  schema: z.ZodType<Topic>,
): Topic | undefined {
  const filePath = join(packRoot, topicFile.folder, topicFile.fileName);
  if (!existsSync(filePath)) {
    return undefined;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (error) {
    throw new Error(`Pack file ${filePath} is not valid JSON.`, { cause: error });
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Pack file ${filePath} is invalid: ${describeProblems(parsed.error.issues)}`);
  }
  return parsed.data;
}

/**
 * Reads the pack's attribute definitions and handling-unit types, and checks them together.
 * Inventory never opens pack files; the host does, once at start. Words are not resolved here.
 */
export function loadTrackingDefinitions(
  packRoot: string = DEFAULT_EDITION.industry.root,
): TrackingDefinitions {
  const attributes =
    readPackTopic(
      packRoot,
      inventoryFile(ATTRIBUTE_DEFINITIONS_FILE),
      attributeDefinitionsPackSchema,
    )?.attributes ?? [];
  const handlingUnitTypes =
    readPackTopic(packRoot, inventoryFile(HANDLING_UNIT_TYPES_FILE), handlingUnitTypesPackSchema)
      ?.types ?? [];
  const problems = checkTrackingPack(attributes, handlingUnitTypes);
  if (problems.length > 0) {
    throw new Error(
      `Tracking files ${ATTRIBUTE_DEFINITIONS_FILE} and ${HANDLING_UNIT_TYPES_FILE} in ${packRoot} do not agree: ${describeProblems(problems)}`,
    );
  }
  return { attributes, handlingUnitTypes };
}

/**
 * Reads the pack's allocation policies. A pack without the file has no policy: allocation then
 * refuses, and never assumes an order.
 */
export function loadAllocationPolicy(
  packRoot: string = DEFAULT_EDITION.industry.root,
): AllocationPolicyPack | undefined {
  return readPackTopic(packRoot, inventoryFile(ALLOCATION_POLICY_FILE), allocationPolicyPackSchema);
}

/**
 * Reads the pack's stock count line limit. A pack without the file has no rules: the code ceiling
 * then applies at open.
 */
export function loadStockCountRules(
  packRoot: string = DEFAULT_EDITION.industry.root,
): StockCountPack | undefined {
  return readPackTopic(packRoot, inventoryFile(STOCK_COUNT_FILE), stockCountPackSchema);
}

/**
 * Reads the pack's place zones. A pack without the file has none: no zone is then known, so no
 * rule can name one and put-away and transfer check nothing.
 */
export function loadPlaceZones(
  packRoot: string = DEFAULT_EDITION.industry.root,
): PlaceZonesPack | undefined {
  return readPackTopic(packRoot, inventoryFile(PLACE_ZONES_FILE), placeZonesPackSchema);
}

/** The English words of each reason by its code; a reason with no words stops the start. */
export function wordsByCode(
  reasons: readonly { readonly code: string; readonly messageKey: string }[],
  packRoot: string,
  subject: string,
): ReadonlyMap<string, string> {
  if (reasons.length === 0) {
    return new Map();
  }
  return new Map(wordedReasons(packRoot, reasons, subject).map(({ code, label }) => [code, label]));
}

export function wordedReasons(
  packRoot: string,
  reasons: readonly { readonly code: string; readonly messageKey: string }[],
  subject: string,
): WordedReason[] {
  const messages = readEnglishMessages(packRoot);
  return reasons.map((reason) => ({
    code: reason.code,
    label: englishText(messages, reason.messageKey, subject),
  }));
}

/**
 * Reads the pack's package weight tolerance and reasons, with the reason words in English. A pack
 * without the file has no rules: weighings are then recorded as not checked.
 */
export function loadPackageWeightRules(
  packRoot: string = DEFAULT_EDITION.industry.root,
): PackageWeightRules | undefined {
  const pack = readPackTopic(
    packRoot,
    { folder: 'purchasing', fileName: PACKAGE_WEIGHT_FILE },
    packageWeightPackSchema,
  );
  if (!pack) {
    return undefined;
  }
  return {
    grossWeightTolerance: pack.grossWeightTolerance,
    reasons: wordedReasons(packRoot, pack.reasons, 'package weight reason'),
  };
}

/**
 * Reads the pack's reasons to flag a package while receiving, in English. A pack without the file
 * has none: a package then cannot be flagged.
 */
export function loadPackageIssueReasons(
  packRoot: string = DEFAULT_EDITION.industry.root,
): readonly WordedReason[] | undefined {
  const pack = readPackTopic(
    packRoot,
    { folder: 'purchasing', fileName: PACKAGE_ISSUE_REASONS_FILE },
    packageIssueReasonsPackSchema,
  );
  return pack && wordedReasons(packRoot, pack.reasons, 'package issue reason');
}

/**
 * Reads the pack's label layouts. A pack without the file has none: a print then refuses with
 * `label_template_missing`, and never guesses a layout.
 */
export function loadLabelTemplates(
  packRoot: string = DEFAULT_EDITION.industry.root,
): readonly LabelTemplateEntry[] {
  return (
    readPackTopic(packRoot, labellingFile(LABEL_TEMPLATES_FILE), labelTemplatesPackSchema)
      ?.templates ?? []
  );
}

/** Reads the pack's reasons for a reprint. A pack without the file has none: every reprint is refused. */
export function loadReprintReasons(
  packRoot: string = DEFAULT_EDITION.industry.root,
): readonly ReprintReasonEntry[] {
  return (
    readPackTopic(packRoot, labellingFile(REPRINT_REASONS_FILE), labelReprintReasonsPackSchema)
      ?.reasons ?? []
  );
}

/**
 * The English words of each reprint reason by code, from the pack's `i18n/en.json`. Read once at
 * start; a reason with no words is a pack error, so it throws here and not at the first reprint.
 */
export function loadReprintReasonLabels(
  packRoot: string = DEFAULT_EDITION.industry.root,
): ReadonlyMap<string, string> {
  return wordsByCode(loadReprintReasons(packRoot), packRoot, 'reprint reason');
}

function packageAttributeOf(
  definition: AttributeDefinition,
  requiredCodes: readonly string[],
  messages: EnglishMessages,
): PackageType['attributes'][number] {
  const { unitCode } = definition;
  const hasUnit = definition.valueType === 'decimal' && unitCode !== undefined;
  return {
    code: definition.code,
    label: englishText(messages, definition.messageKey, 'attribute'),
    valueType: definition.valueType,
    unit: hasUnit ? unitCode : null,
    unitDecimals: hasUnit ? unitInfo(unitCode).decimals : null,
    required: requiredCodes.includes(definition.code),
    allowedValues:
      definition.allowedValues?.map((allowed) => ({
        value: allowed.value,
        label: englishText(messages, allowed.messageKey, 'attribute value'),
      })) ?? null,
  };
}

/**
 * Turns the pack's handling-unit types into purchasing's package types, with English words.
 * A package carries the attributes that apply to handling units and that a supplier may state.
 * When a type sets `attributes`, only the intersection with that set is offered.
 */
export function loadPackageTypes(
  definitions: TrackingDefinitions,
  packRoot: string = DEFAULT_EDITION.industry.root,
): readonly PackageType[] {
  const messages = readEnglishMessages(packRoot);
  const supplierAttributes = definitions.attributes.filter(
    (definition) =>
      definition.appliesTo.includes('handling_unit') && definition.sources.includes('supplier'),
  );
  return definitions.handlingUnitTypes.map((type) => {
    const offeredAttributes =
      type.attributes === undefined
        ? supplierAttributes
        : supplierAttributes.filter((definition) => type.attributes?.includes(definition.code));
    return {
      typeKey: type.key,
      label: englishText(messages, type.messageKey, 'handling-unit type'),
      attributes: offeredAttributes.map((definition) =>
        packageAttributeOf(definition, type.requiredAttributes, messages),
      ),
      mayContain: [...type.mayContain],
    };
  });
}
