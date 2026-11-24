/**
 * Wraps @nx/eslint so every lint target runs from the workspace root with one
 * shared eslint-suppressions.json (R01). Per-project cwd would otherwise look
 * for a suppressions file next to each project and store relative paths that
 * do not match a root baseline.
 */
import { createNodesV2 as upstreamCreateNodesV2 } from '@nx/eslint/plugin';

const SUPPRESSIONS_FLAG = '--suppressions-location=eslint-suppressions.json';

const [configGlob, createUpstream] = upstreamCreateNodesV2;

function patchProjects(projects) {
  if (!projects) {
    return;
  }
  for (const [projectRoot, project] of Object.entries(projects)) {
    const lintTarget = project?.targets?.lint;
    if (!lintTarget?.command) {
      continue;
    }
    const lintRoot = projectRoot === '.' ? '.' : projectRoot;
    lintTarget.command = `eslint ${lintRoot} ${SUPPRESSIONS_FLAG}`;
    lintTarget.options = {
      ...lintTarget.options,
      cwd: '.',
    };
    const inputs = lintTarget.inputs ?? [];
    if (!inputs.includes('{workspaceRoot}/eslint-suppressions.json')) {
      lintTarget.inputs = [...inputs, '{workspaceRoot}/eslint-suppressions.json'];
    }
  }
}

function patchCreateNodesResult(result) {
  // createNodesFromFiles returns [configFile, { projects }] tuples.
  if (Array.isArray(result)) {
    for (const entry of result) {
      if (Array.isArray(entry) && entry[1]?.projects) {
        patchProjects(entry[1].projects);
      } else if (entry?.projects) {
        patchProjects(entry.projects);
      }
    }
    return result;
  }
  patchProjects(result?.projects);
  return result;
}

async function createWithRootSuppressions(configFiles, options, context) {
  const result = await createUpstream(configFiles, options, context);
  return patchCreateNodesResult(result);
}

export const createNodesV2 = [configGlob, createWithRootSuppressions];
/** Nx still loads createNodes on some paths; same implementation as createNodesV2. */
export const createNodes = [configGlob, createWithRootSuppressions];
