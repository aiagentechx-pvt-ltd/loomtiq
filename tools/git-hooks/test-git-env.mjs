import { devNull, tmpdir } from 'node:os';

/** What git sets while a hook runs. In a test it would point at this clone, not at the test's own. */
const HOOK_VARIABLES = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX'];

/** An environment in which git sees only the test's folder: no hook variables, no global settings. */
export function testGitEnv() {
  const inherited = Object.entries(process.env).filter(([name]) => !HOOK_VARIABLES.includes(name));
  return {
    ...Object.fromEntries(inherited),
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CEILING_DIRECTORIES: tmpdir(),
  };
}
