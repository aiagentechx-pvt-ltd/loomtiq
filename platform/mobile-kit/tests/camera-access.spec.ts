import { decideCameraAccess } from '../src/scan/camera-access';
import type { CameraPermission } from '../src/scan/camera-access';

const UNDETERMINED: CameraPermission = {
  granted: false,
  canAskAgain: true,
  status: 'undetermined',
};
const GRANTED: CameraPermission = { granted: true, canAskAgain: true, status: 'granted' };
const DENIED_CAN_ASK: CameraPermission = { granted: false, canAskAgain: true, status: 'denied' };
const DENIED_BLOCKED: CameraPermission = { granted: false, canAskAgain: false, status: 'denied' };

describe('camera access', () => {
  it('waits until the platform has answered', () => {
    expect(decideCameraAccess(null, false)).toBe('waiting');
  });

  it('draws the camera when access is granted', () => {
    expect(decideCameraAccess(GRANTED, false)).toBe('granted');
    expect(decideCameraAccess(GRANTED, true)).toBe('granted');
  });

  it('asks when access has not been decided yet', () => {
    expect(decideCameraAccess(UNDETERMINED, false)).toBe('ask');
  });

  it('asks again when an earlier denial left Android willing to ask', () => {
    expect(decideCameraAccess(DENIED_CAN_ASK, false)).toBe('ask');
  });

  it('waits for the answer while the request this mount made is open', () => {
    expect(decideCameraAccess(UNDETERMINED, true)).toBe('waiting');
  });

  it('refuses when access was denied after the request this mount made, even if Android would ask again', () => {
    expect(decideCameraAccess(DENIED_CAN_ASK, true)).toBe('refused');
  });

  it('refuses without asking when access was already blocked at mount', () => {
    expect(decideCameraAccess(DENIED_BLOCKED, false)).toBe('refused');
  });
});
