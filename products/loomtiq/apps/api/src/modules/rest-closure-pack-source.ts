import { restClosurePackSchema, type RestClosureReasons } from '@loomtiq/purchasing';
import { DEFAULT_EDITION } from './edition';
import { readPackTopic, wordedReasons } from './pack-source';

const REST_CLOSURE_FILE = 'rest-closure.json';

/**
 * Reads the pack's reasons to close what is still expected, in English. A pack without the file
 * has none: a rest then cannot be closed.
 */
export function loadRestClosureReasons(
  packRoot: string = DEFAULT_EDITION.industry.root,
): RestClosureReasons | undefined {
  const pack = readPackTopic(
    packRoot,
    { folder: 'purchasing', fileName: REST_CLOSURE_FILE },
    restClosurePackSchema,
  );
  return pack && wordedReasons(packRoot, pack.reasons, 'rest closure reason');
}
