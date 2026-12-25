import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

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
const SCHEMA_SETTING = /\bschema:\s*('[^']+'|\[\s*(?:'[^']+',?\s*)+\])/;
const QUOTED_PATH = /'([^']+)'/g;
const IMPORT_FROM = /import\s+(type\s+)?([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/g;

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

export interface WriteViolation {
  readonly file: string;
  readonly table: string;
  readonly moduleRoot: string;
}

/**
 * Production files may insert, update, or delete a module table only from that
 * module's `infra/` directory. Tests and `*.spec.ts` files are fixtures.
 */
export function findForeignTableWrites(input: {
  schemas: readonly SchemaTables[];
  files: readonly SourceFile[];
}): WriteViolation[] {
  const schemaByFile = new Map(input.schemas.map((schema) => [schema.schemaFile, schema]));
  const violations: WriteViolation[] = [];
  for (const file of input.files) {
    if (isFixture(file.path)) {
      continue;
    }
    for (const binding of importedTables(file, schemaByFile)) {
      if (isAllowedWriter(binding.schema.moduleRoot, file.path)) {
        continue;
      }
      for (const table of writtenTables(file.source, binding)) {
        violations.push({
          file: file.path,
          table,
          moduleRoot: binding.schema.moduleRoot,
        });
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
  return findForeignTableWrites({ schemas, files });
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
 * may re-export a table that another declares.
 */
function moduleSchemas(configFile: string): SchemaTables[] {
  const infra = dirname(configFile);
  const schemaFiles = listedSchemaFiles(configFile).map((file) => resolve(infra, file));
  const tables = schemaFiles.flatMap(declaredTables);
  if (tables.length === 0) {
    return [];
  }
  return schemaFiles.map((schemaFile) => ({ moduleRoot: dirname(infra), schemaFile, tables }));
}

/**
 * Reads the config as text, because importing it would load drizzle-kit. A list
 * that is not all quoted paths is refused, so no schema file is missed silently.
 */
function listedSchemaFiles(configFile: string): string[] {
  const setting = SCHEMA_SETTING.exec(readFileSync(configFile, 'utf8'))?.[1] ?? '';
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

interface Binding {
  schema: SchemaTables;
  locals: readonly string[];
  namespace: string | null;
}

function importedTables(file: SourceFile, schemas: ReadonlyMap<string, SchemaTables>): Binding[] {
  const bindings: Binding[] = [];
  for (const match of file.source.matchAll(IMPORT_FROM)) {
    if (match[1]) {
      continue;
    }
    const clause = match[2];
    const spec = match[3];
    if (!clause || !spec) {
      continue;
    }
    const schema = resolveSchema(file.path, spec, schemas);
    if (!schema) {
      continue;
    }
    const imported = importedNames(clause);
    const locals = imported.names.filter((name) => schema.tables.includes(name.exported));
    if (locals.length === 0 && !imported.namespace) {
      continue;
    }
    bindings.push({
      schema,
      locals: locals.map((name) => name.local),
      namespace: imported.namespace,
    });
  }
  return bindings;
}

function importedNames(clause: string): {
  names: { exported: string; local: string }[];
  namespace: string | null;
} {
  const trimmed = clause.trim();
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

function writtenTables(source: string, binding: Binding): string[] {
  const found = new Set<string>();
  for (const local of binding.locals) {
    if (writes(source, local)) {
      found.add(local);
    }
  }
  if (binding.namespace) {
    for (const table of binding.schema.tables) {
      if (writes(source, `${binding.namespace}.${table}`)) {
        found.add(table);
      }
    }
  }
  return [...found];
}

function writes(source: string, name: string): boolean {
  const pattern = new RegExp(`\\.(?:insert|update|delete)\\(\\s*${escapeRegExp(name)}\\b`);
  return pattern.test(source);
}

function resolveSchema(
  file: string,
  spec: string,
  schemas: ReadonlyMap<string, SchemaTables>,
): SchemaTables | null {
  if (!spec.startsWith('.')) {
    return null;
  }
  const base = resolve(dirname(file), spec);
  const candidates = [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')];
  for (const candidate of candidates) {
    const schema = schemas.get(candidate);
    if (schema) {
      return schema;
    }
  }
  return null;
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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
