export interface CameraPermission {
  granted: boolean;
  canAskAgain: boolean;
  /** The platform's status word: `granted`, `denied` or `undetermined`. */
  status: string;
}

export type CameraAccess = 'waiting' | 'ask' | 'granted' | 'refused';

const UNDETERMINED_STATUS = 'undetermined';

/**
 * What the camera should do with the permission answer. `permission` is null until the platform has answered.
 * `askedByThisMount` is true once this mount has shown the permission prompt.
 */
export function decideCameraAccess(
  permission: CameraPermission | null,
  askedByThisMount: boolean,
): CameraAccess {
  if (permission === null) {
    return 'waiting';
  }
  if (permission.granted) {
    return 'granted';
  }
  if (!askedByThisMount) {
    return permission.canAskAgain ? 'ask' : 'refused';
  }
  return permission.status === UNDETERMINED_STATUS ? 'waiting' : 'refused';
}
