// Fails when the files the browser loads for the sign-in page weigh more than budget.json allows.
// Run with `pnpm bundle:check` after a web build. The built index.html names those files; pages
// loaded on demand are not in it and do not count.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const GZIP_LEVEL = 9;
const LOADED_AT_ONCE = new Set(['modulepreload', 'stylesheet']);

function attributeOf(tag, name) {
  return new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
}

/** The paths of the entry script, its preloaded modules and the stylesheets, in page order. */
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
    throw new Error(`No web build at ${page}. Run: pnpm exec nx run loomtiq-web:build`);
  }
  const files = entryFiles(readFileSync(page, 'utf8')).map((path) => ({
    path,
    gzipBytes: gzipSync(readFileSync(join(distFolder, path)), { level: GZIP_LEVEL }).length,
  }));
  return { files, totalGzipBytes: files.reduce((total, file) => total + file.gzipBytes, 0) };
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
  if (totalGzipBytes > maxGzipBytes) {
    console.error(
      `The sign-in bundle is ${totalGzipBytes} bytes gzipped, ${totalGzipBytes - maxGzipBytes} over the budget of ${maxGzipBytes}. ` +
        'Load the new code on demand, or raise tools/bundle-budget/budget.json in a reviewed change.',
    );
    process.exit(1);
  }
  console.log(`Sign-in bundle OK: ${totalGzipBytes} of ${maxGzipBytes} bytes gzipped.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
