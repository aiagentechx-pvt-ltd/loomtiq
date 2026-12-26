import { extraLineReasonsPackSchema, type ProductionPorts } from '@loomtiq/production';
import { readPackTopic } from './pack-source';

/** The pack's reasons for a line beyond a recipe. A pack without the file has none, so every extra line is refused. */
export function loadExtraLineReasons(
  packRoot: string,
): ReturnType<Required<ProductionPorts>['extraReasons']> {
  const file = { folder: 'production', fileName: 'production-extra-reasons.json' };
  return readPackTopic(packRoot, file, extraLineReasonsPackSchema)?.reasons ?? [];
}
