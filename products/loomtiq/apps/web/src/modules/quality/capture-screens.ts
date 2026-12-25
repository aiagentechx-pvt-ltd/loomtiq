import type { ComponentType } from 'react';
import type { QualityInspectionApi } from '@loomtiq/quality/ui';
import { lazyWithReload } from '@loomtiq/ui/shell';

export interface CaptureScreenProps {
  api: QualityInspectionApi;
  requestId: string;
  canCapture: boolean;
  onFinished: () => void;
}

interface MethodScreens {
  capture: ComponentType<CaptureScreenProps>;
  /** The route of the page that sets the method's limits, when it has settable ones. */
  limitsPath?: string;
}

/** The method of every inspection before the api named it. */
export const defaultScoringMethod = 'four_point';

/** The screens of each scoring method, by its key (ADR-0035 D4). Each loads when it is first shown. */
const screensByMethod: ReadonlyMap<string, MethodScreens> = new Map([
  [
    defaultScoringMethod,
    {
      capture: lazyWithReload(async () => ({
        default: (await import('@loomtiq/fabric-inspection/ui')).FourPointCaptureScreen,
      })),
      limitsPath: 'quality/point-limits',
    },
  ],
  [
    'characteristic_limits',
    {
      capture: lazyWithReload(async () => ({
        default: (await import('@loomtiq/quality/ui')).CharacteristicCaptureScreen,
      })),
    },
  ],
]);

export function captureScreenOf(
  scoringMethodKey: string,
): ComponentType<CaptureScreenProps> | undefined {
  return screensByMethod.get(scoringMethodKey)?.capture;
}

/** False only for the limits page of a method that no loaded standard uses. */
export function isMethodPageInUse(
  path: string,
  scoringMethodsInUse: readonly string[] | undefined,
): boolean {
  // An older api names no methods, so every page shows as before.
  if (scoringMethodsInUse === undefined) return true;
  const limitsPage = [...screensByMethod].find(([, screens]) => screens.limitsPath === path);
  if (limitsPage === undefined) return true;
  const [methodKey] = limitsPage;
  return scoringMethodsInUse.includes(methodKey);
}
