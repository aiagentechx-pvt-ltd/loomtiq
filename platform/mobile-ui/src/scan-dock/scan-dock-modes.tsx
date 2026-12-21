import { Pressable, View } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';
import type { scanDockStyles } from './scan-dock-styles';

export type CaptureMode = 'camera' | 'scanner' | 'type' | 'rfid';

const MODE_ORDER: readonly CaptureMode[] = ['camera', 'scanner', 'type', 'rfid'];
const MODE_LABEL: Record<CaptureMode, MessageKey> = {
  camera: 'floor.dock.mode.camera',
  scanner: 'floor.dock.mode.scanner',
  type: 'floor.dock.mode.type',
  rfid: 'floor.dock.mode.rfid',
};

interface ScanDockModesProps {
  styles: ReturnType<typeof scanDockStyles>;
  current: CaptureMode;
  /** A mode with a reason is turned off: drawn muted, not pressable, and read out with the reason. */
  offReasons: Partial<Record<CaptureMode, MessageKey>>;
  onSelect: (mode: CaptureMode) => void;
}

/** The four capture mode buttons: Camera, Scanner, Type and RFID. */
export function ScanDockModes({ styles, current, offReasons, onSelect }: ScanDockModesProps) {
  const { t } = useMobileUi();
  return (
    <View style={styles.modes}>
      {MODE_ORDER.map((mode) => {
        const offReasonKey = offReasons[mode];
        const isOff = offReasonKey !== undefined;
        const isOn = !isOff && mode === current;
        return (
          <Pressable
            key={mode}
            accessibilityRole="button"
            accessibilityState={{ disabled: isOff, selected: isOn }}
            accessibilityHint={isOff ? t(offReasonKey) : undefined}
            disabled={isOff}
            onPress={() => onSelect(mode)}
            style={[styles.mode, isOn && styles.modeOn, isOff && styles.modeOff]}
          >
            <KitText
              style={[styles.modeLabel, isOn && styles.modeLabelOn, isOff && styles.modeLabelOff]}
            >
              {t(MODE_LABEL[mode])}
            </KitText>
          </Pressable>
        );
      })}
    </View>
  );
}
