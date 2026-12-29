import { useCallback, useEffect, useState } from 'react';
import type { InspectionRun, InspectionSetup, InspectionStandard } from '@loomtiq/contracts';
import type { QualityInspectionApi } from './quality-inspection-api';

export type CharacteristicRunState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'none' }
  /** `isStale` when the last read failed, so an older run is on screen. */
  | {
      kind: 'ready';
      run: InspectionRun;
      standard: InspectionStandard;
      removalReasons: InspectionSetup['unitRemovalReasons'];
      isStale: boolean;
    };

function afterFailedRead(current: CharacteristicRunState): CharacteristicRunState {
  return current.kind === 'ready' ? { ...current, isStale: true } : { kind: 'failed' };
}

/**
 * The request's run as the server last answered it. A refresh keeps the run on screen until the new
 * one arrives, also when the read fails, so typed values and held command ids are not lost.
 */
export function useCharacteristicRun(api: QualityInspectionApi, requestId: string) {
  const [state, setState] = useState<CharacteristicRunState>({ kind: 'loading' });

  const refresh = useCallback(async () => {
    try {
      const [run, setup] = await Promise.all([api.run(requestId), api.setup()]);
      if (run === null) {
        setState({ kind: 'none' });
        return;
      }
      const { code } = run.standard;
      // By code alone, as the server does: an inspection goes on when a newer version is loaded.
      const standard = setup.standards.find((candidate) => candidate.code === code);
      if (standard === undefined) {
        // The server cannot read such a run either.
        setState(afterFailedRead);
        return;
      }
      setState({
        kind: 'ready',
        run,
        standard,
        removalReasons: setup.unitRemovalReasons,
        isStale: false,
      });
    } catch {
      setState(afterFailedRead);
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
