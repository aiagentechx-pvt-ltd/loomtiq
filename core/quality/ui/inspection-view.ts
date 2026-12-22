import { useCallback } from 'react';
import type { InspectionRun } from '@loomtiq/contracts';
import { useLoaded } from '@loomtiq/ui/form';
import type { QualityInspectionApi } from './quality-inspection-api';

/** What the decision screen reads of an inspection: the run, and the words of its measures. */
export type InspectionReads = Pick<QualityInspectionApi, 'run' | 'setup'>;

export interface InspectionView {
  run: InspectionRun;
  /** The standard's word for a measure code; the code itself when the standard does not list it. */
  measureLabel: (code: string) => string;
}

export type InspectionViewState =
  | { kind: 'none' }
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; view: InspectionView };

async function loadView(api: InspectionReads, requestId: string): Promise<InspectionView | null> {
  const [run, setup] = await Promise.all([api.run(requestId), api.setup()]);
  if (run === null) return null;
  const standard = setup.standards.find(
    (candidate) =>
      candidate.code === run.standard.code && candidate.version === run.standard.version,
  );
  return {
    run,
    measureLabel: (code) =>
      standard?.measures.find((measure) => measure.code === code)?.label ?? code,
  };
}

/** The request's inspection, or `none` when the host wires no inspection reads or the request has none. */
export function useInspectionView(
  api: InspectionReads | undefined,
  requestId: string,
): InspectionViewState {
  const load = useCallback(
    () => (api === undefined ? Promise.resolve(null) : loadView(api, requestId)),
    [api, requestId],
  );
  const loaded = useLoaded(load);
  if (loaded.kind !== 'ready') return api === undefined ? { kind: 'none' } : loaded;
  return loaded.value === null ? { kind: 'none' } : { kind: 'ready', view: loaded.value };
}
