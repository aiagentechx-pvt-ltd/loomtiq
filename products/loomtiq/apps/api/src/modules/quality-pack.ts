import { join } from 'node:path';
import type { InspectionSetup, InspectionStandard, SamplingTable } from '@loomtiq/contracts';
import {
  checkQualityPack,
  qualityPackTopics,
  tableClassCodes,
  UnknownScoringMethodError,
  UnlistedClassError,
  withTableRow,
  type AttributeLink,
  type DefectsPack,
  type SamplingTablesPack,
  type ScoringParameters,
  type ScoringRegistry,
  type ScorecardPack,
  type StandardsPack,
  type SupplierScorecard,
} from '@loomtiq/quality';
import { z } from 'zod';
import { attributeLinkProblems } from './attribute-links';
import { DEFAULT_EDITION } from './edition';
import {
  describeProblems,
  englishText,
  loadTrackingDefinitions,
  readEnglishMessages,
  readPackTopic,
} from './pack-source';

const QUALITY_FOLDER = 'quality';
const STANDARDS_FILE = 'standards.json';
const DEFECTS_FILE = 'defects.json';
const SAMPLING_TABLES_FILE = 'sampling-tables.json';
const SCORECARD_FILE = 'scorecard.json';

type PackStandard = StandardsPack['standards'][number];
type PackTable = SamplingTablesPack['tables'][number];
type PackBand = PackTable['bands'][number];

interface QualityPackStandard {
  readonly standard: InspectionStandard;
  readonly parameters: ScoringParameters;
  readonly attributeLinks: readonly AttributeLink[];
}

export interface ResolvedQualityPack {
  readonly standards: readonly QualityPackStandard[];
  readonly defectCatalogue: Pick<
    InspectionSetup,
    'severityClasses' | 'zones' | 'defects' | 'unitRemovalReasons'
  >;
  /** Undefined when the pack does not score suppliers. */
  readonly scorecard: SupplierScorecard | undefined;
}

const packVersionSchema = z.object({ version: z.string().min(1) });

/** The files of the pack's quality folder, each sound by itself. */
interface QualityFiles {
  readonly standards: StandardsPack;
  readonly defects: DefectsPack;
  readonly samplingTables: SamplingTablesPack;
  readonly scorecard: ScorecardPack | undefined;
}

function readQualityFiles(packRoot: string): QualityFiles | undefined {
  const readTopic = <Topic>(fileName: string, schema: z.ZodType<Topic>) =>
    readPackTopic(packRoot, { folder: QUALITY_FOLDER, fileName }, schema);
  const standards = readTopic(STANDARDS_FILE, qualityPackTopics.standards);
  const defects = readTopic(DEFECTS_FILE, qualityPackTopics.defects);
  if (!standards || !defects) {
    return undefined;
  }
  const samplingTables = readTopic(SAMPLING_TABLES_FILE, qualityPackTopics['sampling-tables']);
  const scorecard = readTopic(SCORECARD_FILE, qualityPackTopics.scorecard);
  return { standards, defects, samplingTables: samplingTables ?? { tables: [] }, scorecard };
}

function refuseFilesThatDisagree(
  packRoot: string,
  { standards, defects, samplingTables }: QualityFiles,
): void {
  const problems = checkQualityPack(standards, defects, samplingTables);
  if (problems.length > 0) {
    const listed = problems
      .map(({ file, path, message }) => `${QUALITY_FOLDER}/${file}: ${path}: ${message}`)
      .join('; ');
    throw new Error(`The quality files of pack ${packRoot} do not agree: ${listed}`);
  }
}

function readPackVersion(packRoot: string): string {
  const pack = readPackTopic(packRoot, { folder: '', fileName: 'pack.json' }, packVersionSchema);
  if (!pack) {
    throw new Error(`Pack ${packRoot} has no pack.json, so its standards have no version.`);
  }
  return pack.version;
}

/** The table a standard's plan names; the check of the files has found it to exist. */
function tableOf(
  { sampling }: PackStandard,
  { tables }: SamplingTablesPack,
): PackTable | undefined {
  return tables.find((table) => table.code === sampling?.tableCode);
}

function resolveBand({ classes, ...sizes }: PackBand): SamplingTable['bands'][number] {
  const numbers = Object.entries(classes);
  return {
    ...sizes,
    accept: Object.fromEntries(numbers.map(([classCode, { accept }]) => [classCode, accept])),
    reject: Object.fromEntries(numbers.map(([classCode, { reject }]) => [classCode, reject])),
  };
}

interface PackProblem {
  readonly path: readonly PropertyKey[];
  readonly message: string;
}

function underParameters(issues: readonly PackProblem[]): PackProblem[] {
  return issues.map(({ path, message }) => ({ path: ['parameters', ...path], message }));
}

/**
 * What is wrong with one standard's parameters, as the schema of its registered method sees them.
 * A standard with a table may leave numbers to it, so its parameters are checked with a row in
 * place. Every row counts the same classes, so the first one will do.
 */
function parameterProblems(
  scoringMethods: ScoringRegistry,
  { scoringMethodKey, parameters }: PackStandard,
  table: PackTable | undefined,
): PackProblem[] {
  try {
    const { parametersSchema } = scoringMethods.get(scoringMethodKey);
    const [band] = table?.bands ?? [];
    const complete = band ? withTableRow(parameters, resolveBand(band)) : parameters;
    return underParameters(parametersSchema.safeParse(complete).error?.issues ?? []);
  } catch (error) {
    if (error instanceof UnknownScoringMethodError) {
      return [{ path: ['scoringMethodKey'], message: error.message }];
    }
    if (error instanceof UnlistedClassError) {
      return [{ path: ['parameters', 'classes'], message: error.message }];
    }
    // `withTableRow` parses the parameters itself, and throws when they do not fit a table.
    if (error instanceof z.ZodError) {
      return underParameters(error.issues);
    }
    throw error;
  }
}

type Words = (messageKey: string) => string;

function resolveTable(table: PackTable, words: Words): SamplingTable {
  return {
    code: table.code,
    label: words(table.labelKey),
    classCodes: tableClassCodes(table),
    bands: table.bands.map(resolveBand),
  };
}

function resolveStandard(
  entry: PackStandard,
  table: PackTable | undefined,
  { packVersion, words }: { readonly packVersion: string; readonly words: Words },
): QualityPackStandard {
  const { parameters, labelKey, unitLabelKey, characteristics, measures, sampling, ...kept } =
    entry;
  return {
    parameters,
    attributeLinks: characteristics.flatMap(({ code, attributeCode }) =>
      attributeCode === undefined ? [] : [{ characteristicCode: code, attributeCode }],
    ),
    standard: {
      ...kept,
      packVersion,
      label: words(labelKey),
      unitLabel: words(unitLabelKey),
      sampling: sampling ?? null,
      samplingTable: table ? resolveTable(table, words) : null,
      characteristics: characteristics.map(({ code, labelKey: key, unit, required }) => ({
        code,
        label: words(key),
        unit,
        required,
      })),
      measures: measures.map(({ labelKey: key, ...rest }) => ({ ...rest, label: words(key) })),
    },
  };
}

function resolveDefectCatalogue(
  pack: DefectsPack,
  words: Words,
): ResolvedQualityPack['defectCatalogue'] {
  return {
    severityClasses: pack.severityClasses.map((severityClass) => ({
      code: severityClass.code,
      label: words(severityClass.labelKey),
      hint: severityClass.hintKey === undefined ? null : words(severityClass.hintKey),
    })),
    zones: pack.zones.map((zone) => ({ code: zone.code, label: words(zone.labelKey) })),
    defects: pack.defects.map((defect) => ({
      code: defect.code,
      label: words(defect.labelKey),
      severityClasses: defect.severityClasses,
    })),
    unitRemovalReasons: pack.unitRemovalReasons.map(({ code, labelKey }) => ({
      code,
      label: words(labelKey),
    })),
  };
}

function resolveScorecard({ bands, ...kept }: ScorecardPack, words: Words): SupplierScorecard {
  return { ...kept, bands: bands.map(({ from, labelKey }) => ({ from, label: words(labelKey) })) };
}

/**
 * Reads the pack's inspection standards, sampling tables, defect catalogue and supplier scorecard, and resolves their
 * words to English. It checks the files with each other, each standard's parameters with the schema
 * of the method it names, and its attribute links with the pack's attribute definitions. Quality
 * never opens pack files; the host does. A pack without standards or defects has nothing to inspect
 * with; one without sampling tables or a scorecard has none.
 */
export function loadQualityPack(
  scoringMethods: ScoringRegistry,
  packRoot: string = DEFAULT_EDITION.industry.root,
): ResolvedQualityPack | undefined {
  const files = readQualityFiles(packRoot);
  if (!files) {
    return undefined;
  }
  refuseFilesThatDisagree(packRoot, files);
  const packVersion = readPackVersion(packRoot);
  const { attributes } = loadTrackingDefinitions(packRoot);
  const messages = readEnglishMessages(packRoot);
  const words: Words = (messageKey) => englishText(messages, messageKey, 'quality');
  const standards = files.standards.standards.map((entry, index) => {
    const table = tableOf(entry, files.samplingTables);
    const problems = [
      ...parameterProblems(scoringMethods, entry, table).map(({ path, message }) => ({
        path: ['standards', index, ...path],
        message,
      })),
      ...attributeLinkProblems(entry, index, attributes),
    ];
    if (problems.length > 0) {
      const filePath = join(packRoot, QUALITY_FOLDER, STANDARDS_FILE);
      throw new Error(`Pack file ${filePath} is invalid: ${describeProblems(problems)}`);
    }
    return resolveStandard(entry, table, { packVersion, words });
  });
  return {
    standards,
    defectCatalogue: resolveDefectCatalogue(files.defects, words),
    scorecard: files.scorecard && resolveScorecard(files.scorecard, words),
  };
}
