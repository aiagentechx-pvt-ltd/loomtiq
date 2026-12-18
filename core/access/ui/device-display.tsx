import type { CSSProperties } from 'react';
import type { DeviceData } from '@loomtiq/contracts';
import { Glyph, RowMenu, StatusChip } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { ageOf } from './device-model';

const TILE_SIZE = 32;
const DOT_SIZE = 6;

const TILE: CSSProperties = {
  display: 'inline-flex',
  flex: 'none',
  alignItems: 'center',
  justifyContent: 'center',
  width: TILE_SIZE,
  height: TILE_SIZE,
  borderRadius: 8,
  background: 'var(--lq-primary-soft)',
  color: 'var(--lq-primary)',
};

const TWO_LINES: CSSProperties = { display: 'flex', flexDirection: 'column', lineHeight: 1.35 };
const QUIET: CSSProperties = { color: 'var(--lq-text-secondary)', fontSize: 12 };

/** What a device is called: where it is kept, or its branch when no place was given. */
export function deviceTitle(device: DeviceData, branch: string): string {
  return device.locationLabel ?? branch;
}

/** The icon tile, the place label in bold and the branch under it. */
export function DeviceCell({ device, branch }: { device: DeviceData; branch: string }) {
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
      <span style={TILE} aria-hidden="true">
        <Glyph name="monitor" />
      </span>
      <span style={TWO_LINES}>
        <strong>{deviceTitle(device, branch)}</strong>
        <span style={QUIET}>{branch}</span>
      </span>
    </span>
  );
}

/** Last seen as "18 minutes ago" with the exact time under it, or "Not used yet" with the enrolment. */
export function LastSeenCell({ device, now }: { device: DeviceData; now: Date }) {
  const t = useMessages();
  const clock = useBranchClock();
  const seen = device.lastSeenAt;
  const age = seen === null ? null : ageOf(seen, now);
  const colour = seen === null ? 'var(--lq-warning)' : 'var(--lq-primary)';
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      {device.state === 'active' ? (
        <span
          aria-hidden="true"
          style={{
            width: DOT_SIZE,
            height: DOT_SIZE,
            borderRadius: '50%',
            background: colour,
            flex: 'none',
          }}
        />
      ) : null}
      <span style={TWO_LINES}>
        <span>
          {age === null ? t('access.devices.neverSeen') : t(age.key, { count: age.count })}
        </span>
        <span style={QUIET}>
          {seen === null
            ? t('access.devices.enrolledOn', { when: clock.formatDate(device.enrolledAt) })
            : clock.formatDateTime(seen)}
        </span>
      </span>
    </span>
  );
}

/** Active and used, active and not used yet, or revoked. */
export function StateChip({ device }: { device: DeviceData }) {
  const t = useMessages();
  if (device.state === 'revoked') {
    return <StatusChip tone="neutral">{t('access.devices.state.revoked')}</StatusChip>;
  }
  if (device.lastSeenAt === null) {
    return (
      <StatusChip tone="warning" shape="triangle">
        {t('access.devices.neverSeen')}
      </StatusChip>
    );
  }
  return (
    <StatusChip tone="success" icon="check">
      {t('access.devices.state.active')}
    </StatusChip>
  );
}

/** The row or card menu of a device in use. It offers Revoke only. */
export function RevokeMenu({
  device,
  branch,
  onRevoke,
}: {
  device: DeviceData;
  branch: string;
  onRevoke: (device: DeviceData) => void;
}) {
  const t = useMessages();
  return (
    <RowMenu
      label={t('access.devices.rowActions', { device: deviceTitle(device, branch) })}
      items={[
        {
          key: 'revoke',
          label: t('access.devices.revoke'),
          onClick: () => {
            onRevoke(device);
          },
        },
      ]}
    />
  );
}
