import { deviceDataSchema, type DeviceData } from '@loomtiq/contracts';
import { branchPlainDate } from '@loomtiq/ui/form';
import type { MessageKey } from '@loomtiq/ui/shell';
import type { AdminFailure } from './admin-api';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export type DeviceTab = 'active' | 'revoked';

/** How long ago an instant was, as a catalogue key and a count. */
export interface Age {
  key: MessageKey;
  count: number;
}

export function ageOf(instant: string, now: Date): Age {
  const elapsed = Math.max(0, now.getTime() - Date.parse(instant));
  if (elapsed < MINUTE_MS) {
    return { key: 'access.devices.ago.now', count: 0 };
  }
  if (elapsed < HOUR_MS) {
    return unitAge(elapsed / MINUTE_MS, 'minute');
  }
  if (elapsed < DAY_MS) {
    return unitAge(elapsed / HOUR_MS, 'hour');
  }
  return unitAge(elapsed / DAY_MS, 'day');
}

function unitAge(units: number, unit: 'minute' | 'hour' | 'day'): Age {
  const count = Math.floor(units);
  return count === 1
    ? { key: `access.devices.ago.${unit}`, count }
    : { key: `access.devices.ago.${unit}s`, count };
}

export interface DeviceSummary {
  activeCount: number;
  branchCount: number;
  seenTodayCount: number;
  /** The latest sign-in of today, or null when no device was seen today. */
  lastSeenToday: string | null;
  neverSeen: readonly DeviceData[];
  revokedCount: number;
}

/** The counts the four tiles and the two tabs show. "Today" is the branch's calendar day. */
export function summariseDevices(
  devices: readonly DeviceData[],
  timeZone: string,
  now: Date,
): DeviceSummary {
  const active = devices.filter((device) => device.state === 'active');
  const today = branchPlainDate(now, timeZone);
  const seenToday = active.filter(
    (device) =>
      device.lastSeenAt !== null && branchPlainDate(device.lastSeenAt, timeZone) === today,
  );
  const latest = seenToday
    .map((device) => device.lastSeenAt)
    .filter((instant): instant is string => instant !== null)
    .sort()
    .at(-1);
  return {
    activeCount: active.length,
    branchCount: new Set(active.map((device) => device.branchId)).size,
    seenTodayCount: seenToday.length,
    lastSeenToday: latest ?? null,
    neverSeen: active.filter((device) => device.lastSeenAt === null),
    revokedCount: devices.length - active.length,
  };
}

export interface DeviceFilter {
  tab: DeviceTab;
  branchId: string;
  text: string;
}

/** The devices of one tab, narrowed by branch and by text in the place label or the branch name. */
export function filterDevices(
  devices: readonly DeviceData[],
  filter: DeviceFilter,
  branchName: (branchId: string) => string,
): DeviceData[] {
  const needle = filter.text.trim().toLowerCase();
  return devices.filter((device) => {
    if (device.state !== filter.tab) {
      return false;
    }
    if (filter.branchId !== '' && device.branchId !== filter.branchId) {
      return false;
    }
    const haystack = `${device.locationLabel ?? ''} ${branchName(device.branchId)}`.toLowerCase();
    return haystack.includes(needle);
  });
}

/** What a stale write (WRITE-003) says: the device as it is now and who changed it. */
export interface StaleDevice {
  device: DeviceData;
  changedBy: string;
}

/** The device the server holds, from a WRITE-003 refusal about `deviceId`. Null for any other failure, a body that is not a device, or a different device. */
export function staleDeviceOf(failure: AdminFailure, deviceId: string): StaleDevice | null {
  if (failure.code !== 'WRITE-003' || !failure.conflict) {
    return null;
  }
  const server = deviceDataSchema.safeParse(failure.conflict.server);
  return server.success && server.data.id === deviceId
    ? { device: server.data, changedBy: failure.conflict.changedBy.displayName }
    : null;
}
