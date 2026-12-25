import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { z } from 'zod';

const tsconfigPathsSchema = z.object({
  compilerOptions: z.object({
    paths: z.record(z.string(), z.tuple([z.string()])),
  }),
});

const SKIP_DIRECTORIES = new Set([
  'node_modules',
  'dist',
  'coverage',
  'tmp',
  '.git',
  '.nx',
  'storybook-static',
]);

const TABLE_EXPORT = /export const (\w+) = [\w.]+\.table\(/g;
const DRIZZLE_CONFIG = join(sep, 'infra', 'drizzle.config.ts');
const MAIN_SCHEMA = join(sep, 'infra', 'schema.ts');
// The closing [,}] refuses a list that code goes on to change, such as [...].concat(more).
const SCHEMA_SETTING = /\bschema:\s*('[^']+'|\[\s*(?:'[^']+',?\s*)+\])\s*[,}]/;
// Strings are matched first and kept, so a // or /* inside one is not taken for a comment.
const STRING_OR_COMMENT = /(`(?:\\.|[^`\\])*`|'[^'\n]*'|"[^"\n]*")|\/\*[\s\S]*?\*\/|\/\/.*/g;
const QUOTED_PATH = /'([^']+)'/g;
const IMPORT_FROM = /import\s+(type\s+)?([^'"]*?)\s+from\s+['"]([^'"]+)['"]/g;
const DEFAULT_IMPORT = /^\w+\s*,\s*/;
const EXPORT_FROM = /export\s+(\*|\{[^}]*\})\s+from\s+['"]([^'"]+)['"]/g;

export interface SchemaTables {
  readonly moduleRoot: string;
  readonly schemaFile: string;
  /** The module's tables, whichever of its schema files declares them. */
  readonly tables: readonly string[];
}

export interface SourceFile {
  readonly path: string;
  readonly source: string;
}

/** The entry file of each workspace package, by the name it is imported with. */
type PackageEntries = ReadonlyMap<string, string>;

/** The module root that owns each table a file exports, by its exported name. */
type TableOwners = ReadonlyMap<string, string>;

export interface WriteCheckInput {
  readonly schemas: readonly SchemaTables[];
  readonly files: readonly SourceFile[];
  readonly packageEntries: PackageEntries;
}

export interface WriteViolation {
  readonly file: string;
  readonly table: string;
  readonly moduleRoot: string;
}

/**
 * Production files may insert, update, or delete a module table only from that
 * module's `infra/` directory. Tests and `*.spec.ts` files are fixtures.
 */
export function findForeignTableWrites(input: WriteCheckInput): WriteViolation[] {
  const tablesFrom = tableLookup(input);
  const violations: WriteViolation[] = [];
  for (const file of input.files) {
    if (isFixture(file.path)) {
      continue;
    }
    for (const { table, moduleRoot, expression } of importedTables(file, tablesFrom)) {
      if (!isAllowedWriter(moduleRoot, file.path) && writes(file.source, expression)) {
        violations.push({ file: file.path, table, moduleRoot });
      }
    }
  }
  return violations;
}

export function scanWorkspace(root: string): WriteViolation[] {
  const schemas = discoverSchemas(root);
  const files: SourceFile[] = [];
  walk(root, (path) => {
    if (!path.endsWith('.ts') && !path.endsWith('.tsx')) {
      return;
    }
    files.push({ path, source: readFileSync(path, 'utf8') });
  });
  return findForeignTableWrites({ schemas, files, packageEntries: readPackageEntries(root) });
}

function readPackageEntries(root: string): PackageEntries {
  const config = tsconfigPathsSchema.parse(
    JSON.parse(readFileSync(join(root, 'tsconfig.base.json'), 'utf8')),
  );
  return new Map(
    Object.entries(config.compilerOptions.paths).map(([name, [entry]]) => [
      name,
      resolve(root, entry),
    ]),
  );
}

/**
 * Lists each module's schema files from its `infra/drizzle.config.ts`: a table
 * outside that list gets no migration, so the list is complete. `platform/iam`
 * has no `infra/` folder, so its tables are not checked.
 */
export function discoverSchemas(root: string): SchemaTables[] {
  const found: SchemaTables[] = [];
  walk(root, (path) => {
    if (path.endsWith(DRIZZLE_CONFIG)) {
      found.push(...moduleSchemas(path));
    }
    if (path.endsWith(MAIN_SCHEMA) && !existsSync(join(dirname(path), 'drizzle.config.ts'))) {
      throw new Error(`No drizzle.config.ts lists the schema files beside ${path}`);
    }
  });
  return found;
}

/**
 * Every schema file carries all the module's tables, because one schema file
 * may import a table from another and export it in a separate statement.
 */
function moduleSchemas(configFile: string): SchemaTables[] {
  const infra = dirname(configFile);
  const schemaFiles = listedSchemaFiles(configFile).map((file) => resolve(infra, file));
  const tables = schemaFiles.flatMap(declaredTables);
  return schemaFiles.map((schemaFile) => ({ moduleRoot: dirname(infra), schemaFile, tables }));
}

/**
 * Reads the config as text, because importing it would load drizzle-kit. A list
 * that is not all quoted paths is refused, so no schema file is missed silently.
 */
function listedSchemaFiles(configFile: string): string[] {
  const source = withoutComments(readFileSync(configFile, 'utf8'));
  const setting = SCHEMA_SETTING.exec(source)?.[1] ?? '';
  const files = [...setting.matchAll(QUOTED_PATH)].flatMap((match) => match[1] ?? []);
  if (files.length === 0) {
    throw new Error(`The schema setting is not a quoted path or a list of them in ${configFile}`);
  }
  return files;
}

function declaredTables(schemaFile: string): string[] {
  const source = readFileSync(schemaFile, 'utf8');
  return [...source.matchAll(TABLE_EXPORT)].flatMap((match) => match[1] ?? []);
}

type TableLookup = (importer: string, spec: string) => TableOwners;

/**
 * Finds the tables behind an import, through every `export * from` and
 * `export { … } from` on the way. Outside a module's own schema files, it does
 * not follow a table that a file imports and exports in separate statements. It
 * never follows `export * as … from`.
 */
function tableLookup(input: WriteCheckInput): TableLookup {
  const sources = new Map(input.files.map((file) => [file.path, file.source]));
  const schemas = new Map(input.schemas.map((schema) => [schema.schemaFile, schema]));
  const ownersByFile = new Map<string, TableOwners>();

  function tablesFrom(importer: string, spec: string): TableOwners {
    const candidates = importCandidates(importer, spec, input.packageEntries);
    const file = candidates.find((path) => schemas.has(path) || sources.has(path));
    return file ? tablesOf(file) : new Map();
  }

  function tablesOf(file: string): TableOwners {
    const known = ownersByFile.get(file);
    if (known) {
      return known;
    }
    const schema = schemas.get(file);
    const owners = new Map(schema?.tables.map((table) => [table, schema.moduleRoot]));
    // Stored before it is complete, so files that re-export each other end the search.
    ownersByFile.set(file, owners);
    const source = withoutComments(sources.get(file) ?? '');
    for (const [, clause = '', spec = ''] of source.matchAll(EXPORT_FROM)) {
      for (const [name, moduleRoot] of reExported(clause, tablesFrom(file, spec))) {
        owners.set(name, moduleRoot);
      }
    }
    return owners;
  }

  return tablesFrom;
}

function reExported(clause: string, owners: TableOwners): TableOwners {
  if (clause === '*') {
    return owners;
  }
  const renamed = new Map<string, string>();
  for (const { exported: originalName, local: newName } of importedNames(clause).names) {
    const moduleRoot = owners.get(originalName);
    if (moduleRoot) {
      renamed.set(newName, moduleRoot);
    }
  }
  return renamed;
}

interface ImportedTable {
  readonly table: string;
  readonly moduleRoot: string;
  /** How the importing file names the table, such as `order` or `production.order`. */
  readonly expression: string;
}

function importedTables(file: SourceFile, tablesFrom: TableLookup): ImportedTable[] {
  const imports: ImportedTable[] = [];
  for (const [, typeOnly, clause, spec] of withoutComments(file.source).matchAll(IMPORT_FROM)) {
    if (typeOnly || !clause || !spec) {
      continue;
    }
    const owners = tablesFrom(file.path, spec);
    const { names, namespace } = importedNames(clause);
    for (const { exported, local } of names) {
      const moduleRoot = owners.get(exported);
      if (moduleRoot) {
        imports.push({ table: local, moduleRoot, expression: local });
      }
    }
    if (namespace) {
      for (const [table, moduleRoot] of owners) {
        imports.push({ table, moduleRoot, expression: `${namespace}.${table}` });
      }
    }
  }
  return imports;
}

function importedNames(clause: string): {
  names: { exported: string; local: string }[];
  namespace: string | null;
} {
  const trimmed = clause.trim().replace(DEFAULT_IMPORT, '');
  const namespace = /^\*\s+as\s+(\w+)$/.exec(trimmed);
  if (namespace?.[1]) {
    return { names: [], namespace: namespace[1] };
  }
  const body = trimmed.replace(/^\{|\}$/g, '');
  const names: { exported: string; local: string }[] = [];
  for (const part of body.split(',')) {
    const piece = part.trim();
    if (!piece || piece.startsWith('type ')) {
      continue;
    }
    const [exported, alias] = piece.split(/\s+as\s+/);
    if (!exported) {
      continue;
    }
    names.push({ exported: exported.trim(), local: (alias ?? exported).trim() });
  }
  return { names, namespace: null };
}

function writes(source: string, name: string): boolean {
  const pattern = new RegExp(`\\.(?:insert|update|delete)\\(\\s*${escapeRegExp(name)}\\b`);
  return pattern.test(source);
}

function importCandidates(
  importer: string,
  spec: string,
  packageEntries: PackageEntries,
): readonly string[] {
  if (!spec.startsWith('.')) {
    const entry = packageEntries.get(spec);
    return entry ? [entry] : [];
  }
  const base = resolve(dirname(importer), spec);
  const withoutJs = base.replace(/\.js$/, '');
  return [base, `${withoutJs}.ts`, `${withoutJs}.tsx`, join(base, 'index.ts')];
}

function isAllowedWriter(moduleRoot: string, file: string): boolean {
  return isInsideInfra(moduleRoot, file) || isAuditAppender(moduleRoot, file);
}

function isInsideInfra(moduleRoot: string, file: string): boolean {
  const infra = join(moduleRoot, 'infra');
  const fromInfra = relative(infra, file);
  return fromInfra !== '' && !fromInfra.startsWith(`..${sep}`) && !fromInfra.startsWith('..');
}

/**
 * `audit.audit_entry` is append-only. Its one writer is the audit framework
 * service in `platform/audit`, not a product repository.
 */
function isAuditAppender(moduleRoot: string, file: string): boolean {
  return (
    moduleRoot.endsWith(`${sep}platform${sep}audit`) &&
    file === join(moduleRoot, 'src', 'application', 'append-audit.ts')
  );
}

function isFixture(file: string): boolean {
  return (
    file.endsWith('.spec.ts') ||
    file.endsWith('.spec.tsx') ||
    file.endsWith('.test.ts') ||
    file.includes(`${sep}tests${sep}`)
  );
}

function walk(directory: string, visit: (path: string) => void): void {
  let entries;
  try {
    entries = readdirSync(directory);
  } catch {
    return;
  }
  for (const entry of entries) {
    if (SKIP_DIRECTORIES.has(entry)) {
      continue;
    }
    const path = join(directory, entry);
    let info;
    try {
      info = statSync(path);
    } catch {
      continue;
    }
    if (info.isDirectory()) {
      walk(path, visit);
      continue;
    }
    if (existsSync(path)) {
      visit(path);
    }
  }
}

function withoutComments(source: string): string {
  return source.replace(STRING_OR_COMMENT, '$1');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
