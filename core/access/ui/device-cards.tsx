import type { CSSProperties } from 'react';
import type { DeviceData } from '@loomtiq/contracts';
import { RecordCard } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { deviceTitle, RevokeMenu, StateChip } from './device-display';
import { ageOf } from './device-model';

const CARD_GRID: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
  gap: 12,
  padding: 16,
};

export interface DeviceCardsProps {
  devices: readonly DeviceData[];
  branchName: (branchId: string) => string;
  now: Date;
  canRevoke: boolean;
  onRevoke: (device: DeviceData) => void;
}

/** The same devices as cards: place label and state, then branch, enrolment and last seen. */
export function DeviceCards({ devices, branchName, now, canRevoke, onRevoke }: DeviceCardsProps) {
  const t = useMessages();
  const clock = useBranchClock();
  return (
    <div style={CARD_GRID}>
      {devices.map((device) => {
        const branch = branchName(device.branchId);
        const age = device.lastSeenAt === null ? null : ageOf(device.lastSeenAt, now);
        return (
          <RecordCard
            key={device.id}
            title={deviceTitle(device, branch)}
            status={<StateChip device={device} />}
            facts={[
              { key: 'branch', label: t('access.assignment.branch'), value: branch },
              {
                key: 'enrolled',
                label: t('access.devices.column.enrolled'),
                value: clock.formatDate(device.enrolledAt),
              },
              {
                key: 'lastSeen',
                label: t('access.devices.column.lastSeen'),
                value: age ? t(age.key, { count: age.count }) : t('access.devices.neverSeen'),
              },
            ]}
            actions={
              canRevoke && device.state === 'active' ? (
                <RevokeMenu device={device} branch={branch} onRevoke={onRevoke} />
              ) : undefined
            }
          />
        );
      })}
    </div>
  );
}
