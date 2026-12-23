import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';
import { Viewfinder } from '../viewfinder/viewfinder';
import { ScanDockField } from './scan-dock-field';
import { ScanDockModes, type CaptureMode } from './scan-dock-modes';
import { ScanDockStatus } from './scan-dock-status';
import { SCAN_DOCK_CAMERA_HEIGHT, scanDockStyles } from './scan-dock-styles';
import { useScanDockInput } from './use-scan-dock-input';

export interface ScanDockProps {
  /** Receives the trimmed code once, when Enter, the submit button or the camera ends it. */
  onScan: (code: string) => void;
  /** The code the screen took last; shown under the field. */
  lastCode?: string;
  /** What the field says while empty; the field's own label when absent. */
  placeholderKey?: MessageKey;
  /** The app's camera, given a callback for the code it read. Without it the Camera mode is off. */
  camera?: (onCode: (code: string) => void) => ReactNode;
  /** Why RFID is off. RFID is always off for now. */
  rfidOffReasonKey?: MessageKey;
  /** The scans waiting to send. Without it the offline queue is shown as turned off. */
  offlineCount?: number;
  /** True while another field on the screen is open; the scan field takes the focus back after it. */
  focusLent?: boolean;
}

const DEFAULT_RFID_OFF_REASON: MessageKey = 'floor.dock.off.rfid';
const CAMERA_OFF_REASON: MessageKey = 'floor.off.notBuilt';
const DEVICE_LINE: Record<CaptureMode, MessageKey> = {
  camera: 'floor.dock.device.cameraOn',
  scanner: 'floor.dock.device.tapField',
  type: 'floor.dock.device.typeCode',
  // RFID is turned off, so this line is never drawn.
  rfid: 'floor.dock.device.tapField',
};

/**
 * A field that keeps focus for a scanner whose DataWedge profile types the code and then Enter.
 * In Scanner mode the soft keyboard stays down so it does not cover the screen; Type mode brings
 * it up for typing by hand, and Camera mode reads one code and goes back to Scanner.
 */
export function ScanDock({
  onScan,
  lastCode,
  placeholderKey = 'floor.dock.label',
  camera,
  rfidOffReasonKey = DEFAULT_RFID_OFF_REASON,
  offlineCount,
  focusLent = false,
}: ScanDockProps) {
  const ui = useMobileUi();
  const { t } = ui;
  const styles = scanDockStyles(ui);
  const { inputRef, text, setText, mode, sendTyped, takeCameraCode, selectMode } = useScanDockInput(
    onScan,
    focusLent,
  );

  const offReasons = {
    ...(camera === undefined ? { camera: CAMERA_OFF_REASON } : {}),
    rfid: rfidOffReasonKey,
  };
  const deviceKey = DEVICE_LINE[mode];

  return (
    <View style={styles.dock}>
      <ScanDockModes styles={styles} current={mode} offReasons={offReasons} onSelect={selectMode} />
      {mode === 'camera' && camera !== undefined && (
        <Viewfinder height={SCAN_DOCK_CAMERA_HEIGHT}>{camera(takeCameraCode)}</Viewfinder>
      )}
      <ScanDockField
        styles={styles}
        inputRef={inputRef}
        text={text}
        onChangeText={setText}
        onSubmit={sendTyped}
        placeholderKey={placeholderKey}
        keyboardShown={mode === 'type'}
      />
      <ScanDockStatus styles={styles} deviceKey={deviceKey} offlineCount={offlineCount} />
      {lastCode !== undefined && (
        <KitText style={styles.label}>
          {t('scanResult.lastScans')}: {lastCode}
        </KitText>
      )}
    </View>
  );
}
