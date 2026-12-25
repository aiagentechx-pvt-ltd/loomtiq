// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { createRef, useImperativeHandle, type Ref } from 'react';
import { PhotoCamera, type PhotoCameraHandle } from '../src/device/photo-camera';

const PHOTO_URI = 'file:///cache/Camera/photo.jpg';
const native = vi.hoisted(() => ({
  permission: { granted: true, canAskAgain: true, status: 'granted' },
  requestPermission: vi.fn(),
  takePictureAsync: vi.fn(),
}));

interface FakeCameraProps {
  ref: Ref<Pick<typeof native, 'takePictureAsync'>>;
  onCameraReady: () => void;
}

vi.mock('expo-camera', () => ({
  useCameraPermissions: () => [native.permission, native.requestPermission],
  CameraView: function FakeCamera({ ref, onCameraReady }: FakeCameraProps) {
    useImperativeHandle(ref, () => ({ takePictureAsync: native.takePictureAsync }), []);
    return <button onClick={onCameraReady}>camera</button>;
  },
}));

async function openCamera() {
  const camera = createRef<PhotoCameraHandle>();
  const onReady = vi.fn();
  const onRefused = vi.fn();
  const element = () => <PhotoCamera ref={camera} onReady={onReady} onRefused={onRefused} />;
  const view = render(element());
  await act(() => Promise.resolve());
  return { ...view, camera, onReady, onRefused, drawAgain: () => view.rerender(element()) };
}

beforeEach(() => {
  native.permission = { granted: true, canAskAgain: true, status: 'granted' };
  native.requestPermission.mockReset().mockResolvedValue({ granted: false });
  native.takePictureAsync.mockReset().mockResolvedValue({ uri: PHOTO_URI });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('photo camera', () => {
  it('#1778 TC1 takes a photo and gives its file with its size', async () => {
    const readFile = vi.fn(() => Promise.resolve(new Response(new Uint8Array([1, 2, 3]))));
    vi.stubGlobal('fetch', readFile);
    const { camera } = await openCamera();
    const photo = await camera.current?.takePhoto();
    expect(readFile).toHaveBeenCalledWith(PHOTO_URI);
    expect(photo).toEqual({
      uri: PHOTO_URI,
      name: 'photo.jpg',
      contentType: 'image/jpeg',
      bytes: new Uint8Array([1, 2, 3]),
    });
    expect(photo?.bytes.byteLength).toBe(3);
  });

  it('#1778 TC1 says when a photo can be taken', async () => {
    const { onReady, getByText } = await openCamera();
    expect(onReady).not.toHaveBeenCalled();
    getByText('camera').click();
    expect(onReady).toHaveBeenCalledTimes(1);
  });

  it('#1778 TC1 fails when the device cannot read the photo it took', async () => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(null, { status: 404 })));
    const { camera } = await openCamera();
    await expect(camera.current?.takePhoto()).rejects.toThrow(PHOTO_URI);
  });

  it('#1778 TC2 says once when access is refused, and draws nothing', async () => {
    native.permission = { granted: false, canAskAgain: false, status: 'denied' };
    const { camera, onRefused, drawAgain, container } = await openCamera();
    drawAgain();
    expect(onRefused).toHaveBeenCalledTimes(1);
    expect(container.childElementCount).toBe(0);
    await expect(camera.current?.takePhoto()).rejects.toThrow('not drawn');
  });

  it('#1778 TC2 asks for access once and says when the person refuses it', async () => {
    native.permission = { granted: false, canAskAgain: true, status: 'undetermined' };
    const { onRefused, drawAgain } = await openCamera();
    drawAgain();
    expect(native.requestPermission).toHaveBeenCalledTimes(1);
    expect(onRefused).toHaveBeenCalledTimes(1);
  });
});
