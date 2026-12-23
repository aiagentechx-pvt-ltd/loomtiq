import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { translate } from '@loomtiq/i18n';
import type { FloorPerson } from '@loomtiq/mobile-kit';
import { MobileUiProvider } from '@loomtiq/mobile-ui';
import { BadgeScanCard } from './badge-scan-card';

interface CameraProps {
  barcodeTypes: string[];
  onCode: (code: string) => void;
  onRefused: () => void;
}

let mockCamera: CameraProps;

jest.mock('@loomtiq/mobile-kit/device', () => ({
  BarcodeCamera: (props: CameraProps) => {
    mockCamera = props;
    return null;
  },
}));

const TOKEN = 'lq1.V2hhdCBhIHNlY3JldCB0b2tlbiE';

async function renderCard({ codePinAllowed } = { codePinAllowed: true }) {
  const onPerson = jest.fn((_person: FloorPerson) => undefined);
  await render(
    <MobileUiProvider>
      <BadgeScanCard codePinAllowed={codePinAllowed} onPerson={onPerson} />
    </MobileUiProvider>,
  );
  return onPerson;
}

const showToCamera = (code: string) => act(async () => mockCamera.onCode(code));

const scanWithScanner = async (code: string) => {
  const catcher = screen.getByTestId('scan-catcher', { includeHiddenElements: true });
  await fireEvent.changeText(catcher, code);
  await fireEvent(catcher, 'submitEditing', { nativeEvent: { text: code } });
};

afterEach(() => jest.restoreAllMocks());

const shownTree = () => JSON.stringify(screen.toJSON());

it('#646 TC1 a badge in front of the camera is handed on once', async () => {
  const onPerson = await renderCard();
  expect(mockCamera.barcodeTypes).toEqual(['qr']);
  await showToCamera(TOKEN);
  await showToCamera(TOKEN);
  await scanWithScanner(TOKEN);
  expect(onPerson.mock.calls).toEqual([[{ badgeToken: TOKEN }]]);
});

it('#646 TC2 a code that is no badge is ignored without a word, and the next badge still works', async () => {
  const onPerson = await renderCard();
  const before = shownTree();
  await showToCamera('https://example.com/menu');
  expect(onPerson).not.toHaveBeenCalled();
  expect(shownTree()).toBe(before);

  await showToCamera('EMP-0042');
  expect(onPerson.mock.calls).toEqual([[{ employeeCode: 'EMP-0042' }]]);
});

it('#646 TC2 an employee-code badge on a device that takes none says to ask the supervisor', async () => {
  const onPerson = await renderCard({ codePinAllowed: false });
  await showToCamera('EMP-0042');
  expect(screen.getByText(translate('floor.badge.notAllowed'))).toBeTruthy();
  expect(onPerson).not.toHaveBeenCalled();
});

it('#646 TC3 a badge read by the hand scanner is handed on', async () => {
  const onPerson = await renderCard();
  await scanWithScanner(TOKEN);
  expect(onPerson.mock.calls).toEqual([[{ badgeToken: TOKEN }]]);
});

it('#646 TC1 a badge printed with a line break after the code is still read by the camera', async () => {
  const onPerson = await renderCard();
  await showToCamera('EMP-0042\n');
  expect(onPerson.mock.calls).toEqual([[{ employeeCode: 'EMP-0042' }]]);
});

it('#646 TC4 a refused camera says so, also to a screen reader, and the hand scanner still works', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  const onPerson = await renderCard();
  await act(async () => mockCamera.onRefused());
  expect(screen.getByText(translate('floor.badge.cameraRefused'))).toBeTruthy();
  expect(announce).toHaveBeenCalledWith(translate('floor.badge.cameraRefused'));
  await scanWithScanner(TOKEN);
  expect(onPerson).toHaveBeenCalledTimes(1);
});

it('#646 TC5 the badge secret is never shown or logged', async () => {
  const logs = (['log', 'warn', 'error'] as const).map((level) =>
    jest.spyOn(console, level).mockImplementation(() => undefined),
  );
  await renderCard();
  await showToCamera(`${TOKEN} broken`);
  await scanWithScanner(TOKEN);
  expect(shownTree()).not.toContain(TOKEN);
  expect(JSON.stringify(logs.map((log) => log.mock.calls))).not.toContain(TOKEN);
});
