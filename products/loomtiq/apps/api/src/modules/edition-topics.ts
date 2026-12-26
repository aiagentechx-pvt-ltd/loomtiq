import { readdirSync, readFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { gatePackTopics } from '@loomtiq/gate';
import { inventoryPackTopics } from '@loomtiq/inventory';
import { labellingPackTopics } from '@loomtiq/labelling';
import { masterDataPackTopics } from '@loomtiq/master-data';
import { productionPackTopics } from '@loomtiq/production';
import { purchasingPackTopics } from '@loomtiq/purchasing';
import { qualityPackTopics } from '@loomtiq/quality';
import type { z } from 'zod';

type PackTopics = Readonly<Record<string, z.ZodType>>;

/** Each core module's topics by its folder in a pack. Add a module here and in `tools/packs/check-packs.mjs`. */
const topicsByModule: Readonly<Record<string, PackTopics>> = {
  gate: gatePackTopics,
  inventory: inventoryPackTopics,
  labelling: labellingPackTopics,
  'master-data': masterDataPackTopics,
  production: productionPackTopics,
  purchasing: purchasingPackTopics,
  quality: qualityPackTopics,
};

const LANGUAGE_FOLDER = 'i18n';

export type PackFileCheck<Content> =
  | { readonly content: Content; readonly problems: readonly [] }
  | { readonly content: undefined; readonly problems: readonly string[] };

/** Reads one pack file and lists what is wrong with it, each problem with the file and the key. */
export function checkPackFile<Content>(
  path: string,
  schema: z.ZodType<Content>,
): PackFileCheck<Content> {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    return { content: undefined, problems: [`${path} cannot be read: ${String(error)}`] };
  }
  const parsed = schema.safeParse(raw);
  if (parsed.success) {
    return { content: parsed.data, problems: [] };
  }
  const problems = parsed.error.issues.map((issue) => {
    const key = issue.path.join('.');
    return key === '' ? `${path}: ${issue.message}` : `${path}: ${key}: ${issue.message}`;
  });
  return { content: undefined, problems };
}

export interface TopicFile {
  /** `<module folder>/<file name>`, the same in every pack that gives the topic. */
  readonly topic: string;
  readonly moduleName: string;
  readonly path: string;
}

/** The topic files of a pack. The language files are not topics. */
export function topicFilesOf(packRoot: string): TopicFile[] {
  return readdirSync(packRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== LANGUAGE_FOLDER)
    .flatMap(({ name: moduleName }) =>
      readdirSync(join(packRoot, moduleName)).map((fileName) => ({
        topic: `${moduleName}/${fileName}`,
        moduleName,
        path: join(packRoot, moduleName, fileName),
      })),
    );
}

export function topicFileProblems({ moduleName, path }: TopicFile): readonly string[] {
  const topics = topicsByModule[moduleName];
  if (topics === undefined) {
    return [`${path}: no module "${moduleName}" reads packs`];
  }
  // The loaders look for `<topic>.json` only, so any other file would be passed over in silence.
  if (extname(path) !== '.json') {
    return [`${path}: a topic file is named "<topic>.json"`];
  }
  const topicName = basename(path, '.json');
  const schema = topics[topicName];
  if (schema === undefined) {
    return [`${path}: module "${moduleName}" has no topic "${topicName}"`];
  }
  return checkPackFile(path, schema).problems;
}
