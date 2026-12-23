// Fails when the scripts and stylesheets that the built index.html names weigh more than
// budget.json allows. The browser loads them all before the sign-in page shows. Fonts the
// stylesheets ask for and pages loaded on demand do not count.
// Run with `pnpm bundle:check` after a web build.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const GZIP_LEVEL = 9;
const LOADED_AT_ONCE = new Set(['modulepreload', 'stylesheet']);

function attributeOf(tag, name) {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
}

/** The paths of the scripts first, then of the preloaded modules and the stylesheets. */
export function entryFiles(html) {
  const scripts = [];
  const links = [];
  for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/g)) {
    if (tag.startsWith('<script')) {
      scripts.push(attributeOf(tag, 'src'));
    } else if (LOADED_AT_ONCE.has(attributeOf(tag, 'rel'))) {
      links.push(attributeOf(tag, 'href'));
    }
  }
  // An inline script has no src: it is part of the page, not a file.
  const scriptFiles = scripts.filter((path) => path !== undefined);
  if (scriptFiles.length === 0) {
    throw new Error('The built index.html has no entry script, so there is nothing to measure.');
  }
  return [...scriptFiles, ...links];
}

/** The gzip size of each entry file of a build, and their total. */
export function measureBundle(distFolder) {
  const page = join(distFolder, 'index.html');
  if (!existsSync(page)) {
    throw new Error(
      `No web build at ${page}. Run: pnpm exec nx run loomtiq-web:build --skip-nx-cache`,
    );
  }
  const files = entryFiles(readFileSync(page, 'utf8')).map((path) => ({
    path,
    gzipBytes: gzipSync(readFileSync(join(distFolder, path)), { level: GZIP_LEVEL }).length,
  }));
  return { files, totalGzipBytes: files.reduce((total, file) => total + file.gzipBytes, 0) };
}

/** How many bytes a bundle is over its budget; 0 when it fits. */
export function bytesOverBudget(totalGzipBytes, maxGzipBytes) {
  return Math.max(0, totalGzipBytes - maxGzipBytes);
}

function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const { maxGzipBytes } = JSON.parse(readFileSync(join(here, 'budget.json'), 'utf8'));
  const { files, totalGzipBytes } = measureBundle(
    join(here, '../../products/loomtiq/apps/web/dist'),
  );

  for (const { path, gzipBytes } of files) {
    console.log(`${String(gzipBytes).padStart(8)}  ${path}`);
  }
  const bytesOver = bytesOverBudget(totalGzipBytes, maxGzipBytes);
  if (bytesOver > 0) {
    console.error(
      `The sign-in bundle is ${totalGzipBytes} bytes gzipped, ${bytesOver} over the budget of ${maxGzipBytes}. ` +
        'Load the new code on demand, or raise tools/bundle-budget/budget.json in a reviewed change.',
    );
    process.exit(1);
  }
  console.log(`Sign-in bundle OK: ${totalGzipBytes} of ${maxGzipBytes} bytes gzipped.`);
}

// The real path: in a clone opened through a link, the plain one would never match, and the check
// would pass without measuring anything.
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  main();
}
