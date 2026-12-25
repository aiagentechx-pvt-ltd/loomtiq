import { useCallback, useEffect, useState } from 'react';
import type { InspectionRun, InspectionStandard } from '@loomtiq/contracts';
import type { QualityInspectionApi } from './quality-inspection-api';

export type CharacteristicRunState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'none' }
  /** `standard` is null when the setup no longer lists the standard the run was started with. */
  | { kind: 'ready'; run: InspectionRun; standard: InspectionStandard | null };

/** The request's run as the server last answered it. A refresh keeps the run on screen until the new one arrives. */
export function useCharacteristicRun(api: QualityInspectionApi, requestId: string) {
  const [state, setState] = useState<CharacteristicRunState>({ kind: 'loading' });

  const refresh = useCallback(async () => {
    try {
      const [run, setup] = await Promise.all([api.run(requestId), api.setup()]);
      if (run === null) {
        setState({ kind: 'none' });
        return;
      }
      const { code, version } = run.standard;
      const standard = setup.standards.find(
        (candidate) => candidate.code === code && candidate.version === version,
      );
      setState({ kind: 'ready', run, standard: standard ?? null });
    } catch {
      setState({ kind: 'failed' });
    }
  }, [api, requestId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const retry = () => {
    setState({ kind: 'loading' });
    void refresh();
  };
  return { state, refresh, retry };
}
