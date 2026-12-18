import { useMemo } from 'react';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import type { DeviceData } from '@loomtiq/contracts';
import { DataGrid } from '@loomtiq/ui/grid';
import { useBranchClock, useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { DeviceCell, LastSeenCell, RevokeMenu, StateChip } from './device-display';

/** Revoked devices are quieter than the ones in use. */
const MUTED_ROW = { color: 'var(--lq-text-secondary)' } as const;

/** Puts every cell's content in the middle of the two-line row. */
const CENTRED = { display: 'flex', alignItems: 'center' } as const;

/** Two lines of text and the icon tile. */
const ROW_HEIGHT = 56;

type Cell = ICellRendererParams<DeviceData>;

interface ColumnSpec {
  t: (key: MessageKey) => string;
  colId: string;
  headerKey: MessageKey;
  flex: number;
}

function column({ t, colId, headerKey, flex }: ColumnSpec): ColDef<DeviceData> {
  return { colId, headerName: t(headerKey), flex, sortable: false, cellStyle: CENTRED };
}

export interface DeviceGridProps {
  devices: readonly DeviceData[];
  branchName: (branchId: string) => string;
  now: Date;
  canRevoke: boolean;
  onRevoke: (device: DeviceData) => void;
}

/** The devices as a table: two-line device cell, enrolment date, last seen, state and a row menu. */
export function DeviceGrid({ devices, branchName, now, canRevoke, onRevoke }: DeviceGridProps) {
  const t = useMessages();
  const clock = useBranchClock();
  const columns = useMemo<ColDef<DeviceData>[]>(
    () => [
      {
        ...column({ t, colId: 'device', headerKey: 'access.devices.column.device', flex: 3 }),
        cellRenderer: ({ data: device }: Cell) =>
          device ? <DeviceCell device={device} branch={branchName(device.branchId)} /> : null,
      },
      {
        ...column({ t, colId: 'enrolled', headerKey: 'access.devices.column.enrolled', flex: 2 }),
        valueGetter: ({ data: device }) => (device ? clock.formatDate(device.enrolledAt) : ''),
      },
      {
        ...column({ t, colId: 'lastSeen', headerKey: 'access.devices.column.lastSeen', flex: 2 }),
        cellRenderer: ({ data: device }: Cell) =>
          device ? <LastSeenCell device={device} now={now} /> : null,
      },
      {
        ...column({ t, colId: 'state', headerKey: 'access.devices.column.state', flex: 2 }),
        cellRenderer: ({ data: device }: Cell) => (device ? <StateChip device={device} /> : null),
      },
      {
        ...column({ t, colId: 'actions', headerKey: 'access.devices.column.actions', flex: 1 }),
        cellRenderer: ({ data: device }: Cell) =>
          device && canRevoke && device.state === 'active' ? (
            <RevokeMenu device={device} branch={branchName(device.branchId)} onRevoke={onRevoke} />
          ) : null,
      },
    ],
    [branchName, canRevoke, clock, now, onRevoke, t],
  );
  return (
    <DataGrid<DeviceData>
      rows={[...devices]}
      columnDefs={columns}
      showSelection={false}
      rowHeight={ROW_HEIGHT}
      getRowStyle={({ data: device }) => (device?.state === 'revoked' ? MUTED_ROW : undefined)}
      getRowId={(params) => params.data.id}
    />
  );
}
