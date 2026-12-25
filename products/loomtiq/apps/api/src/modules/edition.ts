import { existsSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import { EnvironmentSettingsError } from '../env';
import { checkPackFile, topicFileProblems, topicFilesOf } from './edition-topics';

/** The two kinds of pack folder under `packs`. */
export type PackKind = 'industry' | 'country';

/**
 * Walks up from this file to the first folder holding `packs/<kind>/<id>`.
 * The source (`src/modules`) and the bundle (`dist`) sit at different depths,
 * so a fixed number of `..` finds the pack in only one of them.
 */
function findPackRoot(kind: PackKind, id: string): string {
  const packPath = join('packs', kind, id);
  let dir = __dirname;
  for (;;) {
    const candidate = join(dir, packPath);
    if (existsSync(candidate)) {
      return candidate;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error(`No ${packPath} folder above ${__dirname}.`);
    }
    dir = parent;
  }
}

/** A pack by its folder's name and place. */
interface PackFolder {
  readonly id: string;
  readonly root: string;
}

/** What a deployment runs (ADR-0035): one industry's template and any number of countries' templates. */
export interface Edition {
  readonly industry: PackFolder;
  readonly countries: readonly PackFolder[];
}

/** The edition when the host gives none (ADR-0035 D6). Tests may pass their own. */
export const DEFAULT_EDITION: Edition = {
  industry: { id: 'apparel', root: findPackRoot('industry', 'apparel') },
  countries: [],
};

/** The folder that holds `<kind>/<id>` for every pack. */
export const PACKS_ROOT = join(DEFAULT_EDITION.industry.root, '..', '..');

type EditionSource = 'set' | 'default';

export interface ResolvedEdition {
  /** Null when there are problems: the host must not start. */
  readonly edition: Edition | null;
  /** Whether the setting named the templates or was left out. */
  readonly source: EditionSource;
  /** Every fault of the setting and the packs it names, by template and folder or file. */
  readonly problems: readonly string[];
}

export interface StartingEdition {
  readonly edition: Edition;
  /** Shows a forgotten setting in the first lines of the log (ADR-0035 D6). */
  readonly logLine: string;
}

interface Template extends PackFolder {
  readonly kind: PackKind;
}

/** An id of the setting with the templates it could mean: exactly one when the id is right. */
interface NamedId {
  readonly id: string;
  readonly matches: readonly Template[];
}

const PACK_KINDS: readonly PackKind[] = ['industry', 'country'];

/** What `pack.json` holds (ADR-0024). `tools/packs/check-packs.mjs` checks the same. */
const packManifestSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(PACK_KINDS),
  version: z.string().regex(/^\d+\.\d+\.\d+$/, 'Version is semver, for example "0.1.0".'),
  description: z.string().min(1),
});

/** The entries of the setting, or the default industry when it is left out or blank. */
function readSetting(setting: string | undefined): { source: EditionSource; entries: string[] } {
  if (setting === undefined || setting.trim() === '') {
    return { source: 'default', entries: [DEFAULT_EDITION.industry.id] };
  }
  return { source: 'set', entries: setting.split(',').map((entry) => entry.trim()) };
}

function templatesNamed(id: string, packsRoot: string): Template[] {
  return PACK_KINDS.map((kind) => ({ id, kind, root: join(packsRoot, kind, id) })).filter(
    ({ root }) => statSync(root, { throwIfNoEntry: false })?.isDirectory() === true,
  );
}

function emptyEntryProblems(entries: readonly string[]): string[] {
  const positions = entries.flatMap((entry, index) => (entry === '' ? [index + 1] : []));
  return positions.length === 0 ? [] : [`these entries are empty: ${positions.join(', ')}`];
}

function nameProblems({ id, matches }: NamedId, names: readonly string[]): string[] {
  const roots = matches.map(({ root }) => root).join(' and ');
  if (matches.length === 0) {
    return [`template "${id}" has no folder under packs/industry or packs/country`];
  }
  if (matches.length > 1) {
    return [`template "${id}" is both an industry and a country: ${roots}`];
  }
  const isRepeated = names.indexOf(id) !== names.lastIndexOf(id);
  return isRepeated ? [`template "${id}" (${roots}) is named more than once`] : [];
}

/** What is wrong with `pack.json`, alone and against the folder it sits in. */
function manifestProblems({ id, kind, root }: Template): string[] {
  const path = join(root, 'pack.json');
  const { content: manifest, problems } = checkPackFile(path, packManifestSchema);
  if (!manifest) {
    return problems.map((problem) => `template "${id}": ${problem}`);
  }
  const expected = { id, kind };
  return (['id', 'kind'] as const)
    .filter((field) => manifest[field] !== expected[field])
    .map(
      (field) =>
        `template "${id}": ${path} has the ${field} "${manifest[field]}", and its folder says "${expected[field]}"`,
    );
}

function topicProblems({ id, root }: Template): string[] {
  return topicFilesOf(root)
    .flatMap(topicFileProblems)
    .map((problem) => `template "${id}": ${problem}`);
}

/** The topics that an industry and a country both give. Two countries may give the same one (ADR-0035 D3). */
function clashProblems(templates: readonly Template[]): string[] {
  const industries = templates.filter(({ kind }) => kind === 'industry');
  const countries = templates.filter(({ kind }) => kind === 'country');
  const countryFiles = countries.flatMap(({ root }) => topicFilesOf(root));
  return industries
    .flatMap(({ root }) => topicFilesOf(root))
    .flatMap((industryFile) =>
      countryFiles
        .filter(({ topic }) => topic === industryFile.topic)
        .map(
          ({ topic, path }) =>
            `an industry and a country both give the topic ${topic}: ${industryFile.path} and ${path}`,
        ),
    );
}

function industryProblems(namedIds: readonly NamedId[], templates: readonly Template[]): string[] {
  const industries = templates.filter(({ kind }) => kind === 'industry');
  const shown = (listed: readonly Template[]) =>
    listed.map(({ id, root }) => `"${id}" (${root})`).join(' and ');
  if (industries.length > 1) {
    return [`names more than one industry template: ${shown(industries)}`];
  }
  // An id that led to no one folder may be the missing industry, so its own problem is enough.
  const isEveryIdFound = templates.length === namedIds.length;
  if (industries.length === 0 && templates.length > 0 && isEveryIdFound) {
    return [`names no industry template, only countries: ${shown(templates)}`];
  }
  return [];
}

/**
 * The edition a deployment runs, from its one setting: a comma-separated list of template ids, one
 * industry and any number of countries, such as `industry_a,country_a`. The folder that holds an id
 * says its kind. With no setting the edition is the default industry alone (ADR-0035 D1 and D6).
 */
export function resolveEdition(setting: string | undefined, packsRoot: string): ResolvedEdition {
  const { source, entries } = readSetting(setting);
  const names = entries.filter((entry) => entry !== '');
  const namedIds = [...new Set(names)].map((id) => ({
    id,
    matches: templatesNamed(id, packsRoot),
  }));
  const templates = namedIds.flatMap(({ matches }) => (matches.length === 1 ? matches : []));
  const problems = [
    ...emptyEntryProblems(entries),
    ...namedIds.flatMap((namedId) => nameProblems(namedId, names)),
    ...industryProblems(namedIds, templates),
    ...templates.flatMap(manifestProblems),
    ...templates.flatMap(topicProblems),
    ...clashProblems(templates),
  ];
  const industry = templates.find(({ kind }) => kind === 'industry');
  if (!industry || problems.length > 0) {
    return { edition: null, source, problems };
  }
  const countries = templates.filter(({ kind }) => kind === 'country');
  return { edition: { industry, countries }, source, problems };
}

function editionLine({ industry, countries }: Edition, source: EditionSource): string {
  const countryIds = countries.map(({ id }) => id).join(', ') || 'none';
  const origin = source === 'set' ? 'set by EDITION' : 'defaulted, because EDITION is not set';
  return `edition: industry ${industry.id}, countries ${countryIds} (${origin})`;
}

/** The edition to start with and the line to log about it. Throws one error that lists every problem. */
export function startingEdition(setting: string | undefined, packsRoot: string): StartingEdition {
  const { edition, source, problems } = resolveEdition(setting, packsRoot);
  if (!edition) {
    throw new EnvironmentSettingsError(
      problems.map((problem) => `- EDITION: ${problem}`).join('\n'),
    );
  }
  return { edition, logLine: editionLine(edition, source) };
}
