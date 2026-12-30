import { useMobileUi } from '@loomtiq/mobile-ui';
import { useMinuteClock } from '../clock/use-minute-clock';

/** The clock and the device's unit, as the status strip of the receiving screens shows them. */
export function usePlaceText(device: { deviceUnitCode: string }): string {
  const { t } = useMobileUi();
  return t('floor.frame.status', { time: useMinuteClock(), unit: device.deviceUnitCode });
}
