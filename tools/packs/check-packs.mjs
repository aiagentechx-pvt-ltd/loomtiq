/**
 * Fails if a pack is not valid (ADR-0024): `pack.json`, every `<module>/<topic>.json` against the
 * schema its core module exports, every message key against the pack's `i18n/en.json`, every
 * attribute an item class requires, and that no attribute code is defined by two modules.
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

const packFolderWithoutTopics = new Set(['i18n']);

/** Each core module's topic list, read from its public entry, by the module's folder name. */
const moduleEntries = {
  inventory: { entry: 'core/inventory/index.ts', topicsExport: 'inventoryPackTopics' },
  purchasing: { entry: 'core/purchasing/index.ts', topicsExport: 'purchasingPackTopics' },
  quality: { entry: 'core/quality/index.ts', topicsExport: 'qualityPackTopics' },
  labelling: { entry: 'core/labelling/index.ts', topicsExport: 'labellingPackTopics' },
  'master-data': { entry: 'core/master-data/index.ts', topicsExport: 'masterDataPackTopics' },
};

const itemClassesTopic = 'master-data/item-classes';
const itemAttributesTopic = 'master-data/attribute-definitions';
const stockAttributesTopic = 'inventory/attribute-definitions';

/** The fields a pack file uses to name a catalogue message. */
const messageKeyFields = new Set(['messageKey', 'labelKey', 'hintKey', 'unitLabelKey']);

function shownPath(repoRoot, path) {
  return relative(repoRoot, path).split(sep).join('/');
}

function formatIssue(issue) {
  const key = issue.path.join('.');
  return key === '' ? issue.message : `${key}: ${issue.message}`;
}

function readJson(path, problems, repoRoot) {
  const shown = shownPath(repoRoot, path);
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

/** Reads one topic file and returns its parsed content, or `undefined` when it has a problem. */
function checkTopicFile({ path, moduleName, topicName, topics, repoRoot, problems, usedKeys }) {
  const shown = shownPath(repoRoot, path);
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
  collectMessageKeys(result.data, usedKeys);
  return result.data;
}

/** ADR-0036 D3: a class requires only attributes the same pack defines. */
function checkItemClasses({ packFolder, contentByTopic, checkMasterDataPack, repoRoot, problems }) {
  const itemClasses = contentByTopic.get(itemClassesTopic);
  const attributesPath = join(packFolder, `${itemAttributesTopic}.json`);
  // A file with a fault is already reported; without this, every class that needs it would be too.
  // A missing file is not skipped: then the pack defines no attribute at all.
  const attributesHaveProblems =
    existsSync(attributesPath) && !contentByTopic.has(itemAttributesTopic);
  if (itemClasses === undefined || attributesHaveProblems) {
    return;
  }
  const shown = shownPath(repoRoot, join(packFolder, `${itemClassesTopic}.json`));
  checkMasterDataPack({
    attributes: contentByTopic.get(itemAttributesTopic)?.attributes ?? [],
    classes: itemClasses.classes,
  }).forEach((problem) => problems.push(`${shown}: ${formatIssue(problem)}`));
}

/** ADR-0036 D1: one code has one meaning in a pack, whichever module defines it. */
function checkAttributeCodes({ packFolder, contentByTopic, repoRoot, problems }) {
  const shownTopic = (topic) => shownPath(repoRoot, join(packFolder, `${topic}.json`));
  const stockAttributes = contentByTopic.get(stockAttributesTopic)?.attributes ?? [];
  const stockCodes = new Set(stockAttributes.map((attribute) => attribute.code));
  const itemAttributes = contentByTopic.get(itemAttributesTopic)?.attributes ?? [];
  itemAttributes
    .filter((attribute) => stockCodes.has(attribute.code))
    .forEach((attribute) =>
      problems.push(
        `${shownTopic(itemAttributesTopic)}: attribute code "${attribute.code}" is also defined in ${shownTopic(stockAttributesTopic)}`,
      ),
    );
}

function checkMessageKeys({ packFolder, repoRoot, problems, usedKeys }) {
  const cataloguePath = join(packFolder, 'i18n', 'en.json');
  const shown = shownPath(repoRoot, cataloguePath);
  if (!existsSync(cataloguePath)) {
    usedKeys.forEach((key) => problems.push(`${shown}: missing file, needed for "${key}"`));
    return;
  }
  const content = readJson(cataloguePath, problems, repoRoot);
  if (content === undefined) {
    return;
  }
  const parsed = catalogueSchema.safeParse(content);
  if (!parsed.success) {
    parsed.error.issues.forEach((issue) => problems.push(`${shown}: ${formatIssue(issue)}`));
    return;
  }
  const words = Object.keys(parsed.data);
  usedKeys.forEach((key) => {
    if (!words.includes(key)) {
      problems.push(`${shown}: "${key}" is used by a pack file but missing here`);
    }
  });
  words.forEach((key) => {
    if (!usedKeys.has(key)) {
      problems.push(`${shown}: "${key}" is not used by any pack file`);
    }
  });
}

function checkPack({ packFolder, topicsByModule, checkMasterDataPack, repoRoot, problems }) {
  const manifestPath = join(packFolder, 'pack.json');
  const manifestShown = shownPath(repoRoot, manifestPath);
  if (!existsSync(manifestPath)) {
    problems.push(`${manifestShown}: missing file`);
    return;
  }
  const manifest = readJson(manifestPath, problems, repoRoot);
  if (manifest !== undefined) {
    const parsed = packManifestSchema.safeParse(manifest);
    if (!parsed.success) {
      parsed.error.issues.forEach((issue) =>
        problems.push(`${manifestShown}: ${formatIssue(issue)}`),
      );
    }
  }

  const usedKeys = new Set();
  const contentByTopic = new Map();
  for (const moduleName of subfolders(packFolder)) {
    if (packFolderWithoutTopics.has(moduleName)) {
      continue;
    }
    const moduleFolder = join(packFolder, moduleName);
    for (const fileName of readdirSync(moduleFolder)) {
      const topicName = fileName.replace(/\.json$/, '');
      const content = checkTopicFile({
        path: join(moduleFolder, fileName),
        moduleName,
        topicName,
        topics: topicsByModule[moduleName],
        repoRoot,
        problems,
        usedKeys,
      });
      if (content !== undefined) {
        contentByTopic.set(`${moduleName}/${topicName}`, content);
      }
    }
  }
  checkItemClasses({ packFolder, contentByTopic, checkMasterDataPack, repoRoot, problems });
  checkAttributeCodes({ packFolder, contentByTopic, repoRoot, problems });
  checkMessageKeys({ packFolder, repoRoot, problems, usedKeys });
}

/**
 * Every problem found in the packs under `packsRoot` (`<kind>/<name>/`), each naming the file and
 * the key. `topicsByModule` maps a module's folder name to its topic schemas; `checkMasterDataPack`
 * is master data's own check of its item classes against its attributes.
 */
export function checkPacks({
  packsRoot,
  topicsByModule,
  checkMasterDataPack,
  repoRoot = dirname(packsRoot),
}) {
  const problems = [];
  for (const kind of subfolders(packsRoot)) {
    for (const name of subfolders(join(packsRoot, kind))) {
      checkPack({
        packFolder: join(packsRoot, kind, name),
        topicsByModule,
        checkMasterDataPack,
        repoRoot,
        problems,
      });
    }
  }
  return problems;
}

/**
 * Loads each core module's topic list, and master data's class check, through Vite, the way the
 * modules' own tests load them, so the check reads the same TypeScript source and path aliases and
 * needs no build.
 */
export async function loadPackRules() {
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
    const { checkMasterDataPack } = await server.ssrLoadModule(
      `/${moduleEntries['master-data'].entry}`,
    );
    return { topicsByModule, checkMasterDataPack };
  } finally {
    await server.close();
  }
}

async function main() {
  const packRules = await loadPackRules();
  const problems = checkPacks({ packsRoot: join(root, 'packs'), ...packRules, repoRoot: root });
  if (problems.length > 0) {
    console.error(`Pack check failed:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
    process.exit(1);
  }
  console.log('Pack check passed.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
