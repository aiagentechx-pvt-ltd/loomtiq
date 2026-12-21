import { View } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';
import type { scanDockStyles } from './scan-dock-styles';

interface ScanDockStatusProps {
  styles: ReturnType<typeof scanDockStyles>;
  deviceKey: MessageKey;
  /** The scans waiting to send; the queue shows as turned off when absent. */
  offlineCount?: number;
}

/** The device line on the left and the offline queue count on the right. */
export function ScanDockStatus({ styles, deviceKey, offlineCount }: ScanDockStatusProps) {
  const { t } = useMobileUi();
  return (
    <View style={styles.statusRow}>
      <View style={styles.device}>
        <View style={styles.deviceDot} />
        <KitText style={styles.deviceLabel}>{t(deviceKey)}</KitText>
      </View>
      {offlineCount === undefined ? (
        <KitText style={styles.offlineOff}>{t('floor.dock.off.offlineQueue')}</KitText>
      ) : (
        <KitText style={styles.offline}>
          {t('floor.dock.offlineQueue', { count: offlineCount })}
        </KitText>
      )}
    </View>
  );
}
