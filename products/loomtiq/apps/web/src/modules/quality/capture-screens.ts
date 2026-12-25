import { lazy, type ComponentType } from 'react';
import type { QualityInspectionApi } from '@loomtiq/quality/ui';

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
      capture: lazy(async () => ({
        default: (await import('@loomtiq/fabric-inspection/ui')).FourPointCaptureScreen,
      })),
      limitsPath: 'quality/point-limits',
    },
  ],
  [
    'characteristic_limits',
    {
      capture: lazy(async () => ({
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

/**
 * Whether a route may show for the methods the loaded standards use. Only a limits page depends on
 * them. An older api names no methods, and then every page shows as before.
 */
export function methodInUseAllows(
  path: string,
  scoringMethods: readonly string[] | undefined,
): boolean {
  const limitsMethod = [...screensByMethod].find(([, screens]) => screens.limitsPath === path)?.[0];
  return (
    limitsMethod === undefined ||
    scoringMethods === undefined ||
    scoringMethods.includes(limitsMethod)
  );
}
