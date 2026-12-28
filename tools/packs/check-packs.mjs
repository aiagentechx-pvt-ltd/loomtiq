/**
 * Fails if a pack is not valid (ADR-0024): `pack.json`, every `<module>/<topic>.json` against the
 * schema its core module exports, and the words of its `i18n/<language>.json` files (ADR-0035 D3).
 * It also fails if an industry pack and a country pack hold the same topic, or words for the same key
 * in one language: any two of them can be loaded together. Within one pack, an item class may require
 * only attributes the pack defines, and two modules may not define the same attribute code (ADR-0036).
 * A pack's quality files must agree on sampling tables and severity classes (ADR-0026).
 *
 * Usage: node tools/packs/check-packs.mjs
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { z } from 'zod';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

const packManifestSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(['industry', 'country']),
  version: z.string().regex(/^\d+\.\d+\.\d+$/, 'Version is semver, for example "0.1.0".'),
  description: z.string().min(1),
});

const catalogueSchema = z.record(z.string(), z.string());

const LANGUAGE_FOLDER = 'i18n';
const SOURCE_LANGUAGE = 'en';

/** Each core module's topic list, read from its public entry, by the module's folder name. */
const moduleEntries = {
  gate: { entry: 'core/gate/index.ts', topicsExport: 'gatePackTopics' },
  inventory: { entry: 'core/inventory/index.ts', topicsExport: 'inventoryPackTopics' },
  purchasing: { entry: 'core/purchasing/index.ts', topicsExport: 'purchasingPackTopics' },
  production: { entry: 'core/production/index.ts', topicsExport: 'productionPackTopics' },
  quality: { entry: 'core/quality/index.ts', topicsExport: 'qualityPackTopics' },
  labelling: { entry: 'core/labelling/index.ts', topicsExport: 'labellingPackTopics' },
  'master-data': { entry: 'core/master-data/index.ts', topicsExport: 'masterDataPackTopics' },
};

/** Master data's own check of its item classes against its attributes. */
const itemClassCheck = { entry: 'core/master-data/index.ts', checkExport: 'checkMasterDataPack' };

/** Quality's own check of its standards against its defects and sampling tables. */
const qualityCheck = { entry: 'core/quality/index.ts', checkExport: 'checkQualityPack' };

/** The product's own English words, which a pack may translate. */
const productCatalogue = { entry: 'platform/i18n/src/index.ts', catalogueExport: 'en' };

/** The fields a pack file uses to name a catalogue message. */
const messageKeyFields = new Set(['messageKey', 'labelKey', 'hintKey', 'unitLabelKey']);

function shownPath(repoRoot, path) {
  return relative(repoRoot, path).split(sep).join('/');
}

function formatIssue(issue) {
  const key = issue.path.join('.');
  return key === '' ? issue.message : `${key}: ${issue.message}`;
}

/** The parsed file; undefined when it was reported. The API reads only files that end in `.json`. */
function readJson(path, problems, repoRoot) {
  const shown = shownPath(repoRoot, path);
  if (!path.endsWith('.json')) {
    problems.push(`${shown}: the name of a pack file ends in ".json"`);
    return undefined;
  }
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    problems.push(`${shown}: not valid JSON (${error.message})`);
    return undefined;
  }
}

function collectMessageKeys(value, found) {
  if (Array.isArray(value)) {
    value.forEach((item) => collectMessageKeys(item, found));
    return;
  }
  if (typeof value !== 'object' || value === null) {
    return;
  }
  for (const [field, child] of Object.entries(value)) {
    if (messageKeyFields.has(field) && typeof child === 'string') {
      found.add(child);
    } else {
      collectMessageKeys(child, found);
    }
  }
}

function subfolders(folder) {
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}

/** What one topic file holds; `undefined` for a file reported here as not valid. */
function readTopicContent({ path, moduleName, topicName, topicsByModule, repoRoot, problems }) {
  const shown = shownPath(repoRoot, path);
  const topics = topicsByModule[moduleName];
  if (topics === undefined) {
    problems.push(`${shown}: module "${moduleName}" does not declare pack topics`);
    return undefined;
  }
  const schema = topics[topicName];
  if (schema === undefined) {
    problems.push(`${shown}: module "${moduleName}" has no topic "${topicName}"`);
    return undefined;
  }
  const content = readJson(path, problems, repoRoot);
  if (content === undefined) {
    return undefined;
  }
  const result = schema.safeParse(content);
  if (!result.success) {
    result.error.issues.forEach((issue) => problems.push(`${shown}: ${formatIssue(issue)}`));
    return undefined;
  }
  return result.data;
}

/** The topic files of a pack, each with its content; undefined for a file reported as not valid. */
function readTopicFiles({ packFolder, topicsByModule, repoRoot, problems }) {
  return subfolders(packFolder)
    .filter((folder) => folder !== LANGUAGE_FOLDER)
    .flatMap((moduleName) =>
      readdirSync(join(packFolder, moduleName)).map((fileName) => {
        const path = join(packFolder, moduleName, fileName);
        const topicName = fileName.replace(/\.json$/, '');
        const content = readTopicContent({
          path,
          moduleName,
          topicName,
          topicsByModule,
          repoRoot,
          problems,
        });
        return { moduleName, topicName, shown: shownPath(repoRoot, path), content };
      }),
    );
}

/** Every message key the pack's topic files use, each with the file that uses it. */
function listUsedKeys(topicFiles) {
  return topicFiles.flatMap(({ shown, content }) => {
    const keys = new Set();
    collectMessageKeys(content, keys);
    return [...keys].map((key) => ({ key, shown }));
  });
}

/** The keys of each `i18n/<language>.json` file of a pack; null for a file already reported as not valid. */
function readLanguageFiles({ packFolder, repoRoot, problems }) {
  const folder = join(packFolder, LANGUAGE_FOLDER);
  if (!existsSync(folder)) {
    return [];
  }
  return readdirSync(folder).map((fileName) => {
    const path = join(folder, fileName);
    const shown = shownPath(repoRoot, path);
    const language = fileName.replace(/\.json$/, '');
    const content = readJson(path, problems, repoRoot);
    if (content === undefined) {
      return { language, shown, keys: null };
    }
    const parsed = catalogueSchema.safeParse(content);
    if (!parsed.success) {
      parsed.error.issues.forEach((issue) => problems.push(`${shown}: ${formatIssue(issue)}`));
      return { language, shown, keys: null };
    }
    return { language, shown, keys: Object.keys(parsed.data) };
  });
}

/** The pack's id, which its keys start with. A manifest without one is reported; the folder's name then stands in. */
function readPackId({ packFolder, kind, name, repoRoot, problems }) {
  const path = join(packFolder, 'pack.json');
  const shown = shownPath(repoRoot, path);
  if (!existsSync(path)) {
    problems.push(`${shown}: missing file`);
    return name;
  }
  const content = readJson(path, problems, repoRoot);
  if (content === undefined) {
    return name;
  }
  const parsed = packManifestSchema.safeParse(content);
  if (!parsed.success) {
    parsed.error.issues.forEach((issue) => problems.push(`${shown}: ${formatIssue(issue)}`));
    return name;
  }
  const manifest = parsed.data;
  if (manifest.id !== name) {
    problems.push(`${shown}: id: "${manifest.id}" differs from its folder "${name}"`);
  }
  if (manifest.kind !== kind) {
    problems.push(`${shown}: kind: "${manifest.kind}" differs from its folder "${kind}"`);
  }
  return manifest.id;
}

function readPack({ packsRoot, kind, name, topicsByModule, repoRoot, problems }) {
  const packFolder = join(packsRoot, kind, name);
  const id = readPackId({ packFolder, kind, name, repoRoot, problems });
  const topicFiles = readTopicFiles({ packFolder, topicsByModule, repoRoot, problems });
  return {
    kind,
    keyPrefix: `pack.${id}.`,
    englishFileShown: shownPath(
      repoRoot,
      join(packFolder, LANGUAGE_FOLDER, `${SOURCE_LANGUAGE}.json`),
    ),
    topicFiles,
    usedKeys: listUsedKeys(topicFiles),
    languageFiles: readLanguageFiles({ packFolder, repoRoot, problems }),
  };
}

/** The keys a pack defines: those with its prefix that its files use. */
function definedKeys({ keyPrefix, usedKeys }) {
  return usedKeys.map(({ key }) => key).filter((key) => key.startsWith(keyPrefix));
}

function checkUsedKeys({ keyPrefix, usedKeys }, problems) {
  usedKeys
    .filter(({ key }) => !key.startsWith(keyPrefix))
    .forEach(({ key, shown }) =>
      problems.push(`${shown}: "${key}" does not start with "${keyPrefix}"`),
    );
}

/** Every key a pack defines needs its English words. */
function checkSourceWords(pack, problems) {
  const source = pack.languageFiles.find(({ language }) => language === SOURCE_LANGUAGE);
  if (source?.keys === null) {
    return;
  }
  const words = new Set(source?.keys);
  new Set(definedKeys(pack)).forEach((key) => {
    if (!words.has(key)) {
      problems.push(`${pack.englishFileShown}: "${key}" is used by a pack file but missing here`);
    }
  });
}

/** A key with the pack's own prefix must be used by its files; any other key translates one that exists. */
function checkLanguageFile({ pack, file, translatableKeys, problems }) {
  const ownKeys = new Set(definedKeys(pack));
  // English is the source every translation starts from, so an industry pack may not change its words.
  // A country pack may: it carries that country's wording.
  const mayTranslate = !(pack.kind === 'industry' && file.language === SOURCE_LANGUAGE);
  file.keys.forEach((key) => {
    if (key.startsWith(pack.keyPrefix)) {
      if (!ownKeys.has(key)) {
        problems.push(`${file.shown}: "${key}" is not used by any pack file`);
      }
      return;
    }
    if (!mayTranslate) {
      problems.push(
        `${file.shown}: "${key}" does not start with "${pack.keyPrefix}", and an industry pack may not translate into English`,
      );
      return;
    }
    if (!translatableKeys.has(key)) {
      problems.push(`${file.shown}: "${key}" translates a key nobody defines`);
    }
  });
}

function findTopicFile({ topicFiles }, moduleName, topicName) {
  return topicFiles.find((file) => file.moduleName === moduleName && file.topicName === topicName);
}

/** ADR-0036 D3: a class requires only attributes the same pack defines. */
function checkItemClasses(pack, checkMasterDataPack, problems) {
  const classFile = findTopicFile(pack, 'master-data', 'item-classes');
  const attributeFile = findTopicFile(pack, 'master-data', 'attribute-definitions');
  // A file with a fault is already reported; without this, every class that needs it would be too.
  // A missing file is not skipped: then the pack defines no attribute at all.
  const attributesHaveProblems = attributeFile !== undefined && attributeFile.content === undefined;
  if (classFile?.content === undefined || attributesHaveProblems) {
    return;
  }
  checkMasterDataPack({
    attributes: attributeFile?.content.attributes ?? [],
    classes: classFile.content.classes,
  }).forEach((problem) => problems.push(`${classFile.shown}: ${formatIssue(problem)}`));
}

/** ADR-0026: a standard names a table its pack has, and a table counts classes its pack lists. */
function checkQualityFiles(pack, checkQualityPack, problems) {
  const standards = findTopicFile(pack, 'quality', 'standards');
  const defects = findTopicFile(pack, 'quality', 'defects');
  const tables = findTopicFile(pack, 'quality', 'sampling-tables');
  // A file with a fault is already reported, and the host refuses standards without defects.
  const tablesHaveProblems = tables !== undefined && tables.content === undefined;
  if (standards?.content === undefined || defects?.content === undefined || tablesHaveProblems) {
    return;
  }
  checkQualityPack(standards.content, defects.content, tables?.content).forEach(
    ({ file, path, message }) => {
      const { shown } = findTopicFile(pack, 'quality', file.replace(/\.json$/, ''));
      problems.push(`${shown}: ${path}: ${message}`);
    },
  );
}

/** ADR-0036 D1: one code has one meaning in a pack, whichever module defines it. */
function checkAttributeCodes(pack, problems) {
  const itemFile = findTopicFile(pack, 'master-data', 'attribute-definitions');
  const stockFile = findTopicFile(pack, 'inventory', 'attribute-definitions');
  const stockCodes = new Set(stockFile?.content?.attributes.map(({ code }) => code));
  itemFile?.content?.attributes
    .filter(({ code }) => stockCodes.has(code))
    .forEach(({ code }) =>
      problems.push(
        `${itemFile.shown} and ${stockFile.shown}: attribute code "${code}" is defined in both`,
      ),
    );
}

/** The topics that an industry pack and a country pack both hold. */
function checkSharedTopics({ industry, country, problems }) {
  industry.topicFiles.forEach(({ moduleName, topicName, shown }) => {
    const other = findTopicFile(country, moduleName, topicName);
    if (other) {
      problems.push(
        `${shown} and ${other.shown}: an industry pack and a country pack may not hold the same topic`,
      );
    }
  });
}

/** The keys that an industry pack and a country pack both give words for in one language. */
function checkSharedKeys({ industry, country, problems }) {
  industry.languageFiles.forEach((file) => {
    const other = country.languageFiles.find(({ language }) => language === file.language);
    // Null keys: the file was already reported as not valid.
    if (!other?.keys || !file.keys) {
      return;
    }
    const otherKeys = new Set(other.keys);
    file.keys
      .filter((key) => otherKeys.has(key))
      .forEach((key) =>
        problems.push(
          `${file.shown} and ${other.shown}: "${key}" has words in both an industry pack and a country pack`,
        ),
      );
  });
}

/** Compares every industry pack with every country pack. Two packs of one kind may share both. */
function checkClashes(packs, problems) {
  const industries = packs.filter(({ kind }) => kind === 'industry');
  const countries = packs.filter(({ kind }) => kind === 'country');
  industries.forEach((industry) =>
    countries.forEach((country) => {
      checkSharedTopics({ industry, country, problems });
      checkSharedKeys({ industry, country, problems });
    }),
  );
}

/**
 * Every problem found in the packs under `packsRoot` (`<kind>/<name>/`), each naming the file and
 * the key. `topicsByModule` maps a module's folder name to its topic schemas; `productKeys` are the
 * keys of the product's own words; `checkMasterDataPack` checks item classes against attributes, and
 * `checkQualityPack` checks quality's files against each other.
 */
export function checkPacks({
  packsRoot,
  topicsByModule,
  productKeys,
  checkMasterDataPack,
  checkQualityPack,
  repoRoot = dirname(packsRoot),
}) {
  const problems = [];
  const packs = subfolders(packsRoot).flatMap((kind) =>
    subfolders(join(packsRoot, kind)).map((name) =>
      readPack({ packsRoot, kind, name, topicsByModule, repoRoot, problems }),
    ),
  );
  const translatableKeys = new Set([...productKeys, ...packs.flatMap(definedKeys)]);
  packs.forEach((pack) => {
    checkUsedKeys(pack, problems);
    checkSourceWords(pack, problems);
    checkItemClasses(pack, checkMasterDataPack, problems);
    checkQualityFiles(pack, checkQualityPack, problems);
    checkAttributeCodes(pack, problems);
    pack.languageFiles
      .filter(({ keys }) => keys !== null)
      .forEach((file) => checkLanguageFile({ pack, file, translatableKeys, problems }));
  });
  checkClashes(packs, problems);
  return problems;
}

/**
 * Loads each core module's topic list, the checks of master data and quality and the product's message
 * keys through Vite, the way their own tests load them, so the check reads the same TypeScript source and
 * path aliases and needs no build.
 */
export async function loadDeclarations() {
  const server = await createServer({
    root,
    configFile: false,
    appType: 'custom',
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, watch: null },
    resolve: { tsconfigPaths: true },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const topicsByModule = {};
    for (const [moduleName, { entry, topicsExport }] of Object.entries(moduleEntries)) {
      const loaded = await server.ssrLoadModule(`/${entry}`);
      topicsByModule[moduleName] = loaded[topicsExport];
    }
    const { entry, catalogueExport } = productCatalogue;
    const product = await server.ssrLoadModule(`/${entry}`);
    const masterData = await server.ssrLoadModule(`/${itemClassCheck.entry}`);
    const quality = await server.ssrLoadModule(`/${qualityCheck.entry}`);
    return {
      topicsByModule,
      productKeys: Object.keys(product[catalogueExport]),
      checkMasterDataPack: masterData[itemClassCheck.checkExport],
      checkQualityPack: quality[qualityCheck.checkExport],
    };
  } finally {
    await server.close();
  }
}

async function main() {
  const declarations = await loadDeclarations();
  const problems = checkPacks({ packsRoot: join(root, 'packs'), ...declarations, repoRoot: root });
  if (problems.length > 0) {
    console.error(`Pack check failed:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
    process.exit(1);
  }
  console.log('Pack check passed.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
