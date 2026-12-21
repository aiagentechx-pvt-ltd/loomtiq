import type { DeviceData } from '@loomtiq/contracts';
import { KpiTile, KpiTiles } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { DeviceSummary } from './device-model';

/** Active devices, seen today, not used yet and inactive: the four counts above the list. */
export function DeviceTiles({
  summary,
  deviceLabel,
}: {
  summary: DeviceSummary;
  /** Names a device by its place, for the first one still waiting. */
  deviceLabel: (device: DeviceData) => string;
}) {
  const t = useMessages();
  const clock = useBranchClock();
  const [waiting] = summary.neverSeen;
  return (
    <KpiTiles>
      <KpiTile
        label={t('access.devices.kpi.active')}
        value={String(summary.activeCount)}
        detail={t(
          summary.branchCount === 1
            ? 'access.devices.kpi.activeDetail.one'
            : 'access.devices.kpi.activeDetail.other',
          { count: summary.branchCount },
        )}
      />
      <KpiTile
        label={t('access.devices.kpi.seenToday')}
        value={String(summary.seenTodayCount)}
        detail={
          summary.lastSeenToday
            ? t('access.devices.kpi.seenTodayDetail', {
                time: clock.formatTime(summary.lastSeenToday),
              })
            : t('access.devices.kpi.seenTodayNone')
        }
      />
      <KpiTile
        label={t('access.devices.kpi.neverSeen')}
        value={String(summary.neverSeen.length)}
        tone={waiting ? 'amber' : undefined}
        detail={waiting ? deviceLabel(waiting) : t('access.devices.kpi.noneWaiting')}
      />
      <KpiTile
        label={t('access.devices.kpi.inactive')}
        value={String(summary.revokedCount)}
        detail={t('access.devices.kpi.inactiveDetail')}
      />
    </KpiTiles>
  );
}
