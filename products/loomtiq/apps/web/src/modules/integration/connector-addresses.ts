import type { MenuResponse } from '../../session/menu';
import { allows } from '../registry';

export const HUB_ADDRESS = '/connectors/hub';
export const NEW_CONNECTION = 'new';
const CONNECTION_PARAM = 'connection';

export const setupAddress = (connectionId: string) =>
  `/connectors/setup/${encodeURIComponent(connectionId)}`;

export const mappingAddress = (connectionId: string) =>
  `/connectors/mapping/${encodeURIComponent(connectionId)}`;

/** Without a connection: the runs and errors of all of them. */
export const runsAddress = (connectionId?: string) =>
  connectionId === undefined
    ? '/connectors/runs'
    : `/connectors/runs?${new URLSearchParams({ [CONNECTION_PARAM]: connectionId }).toString()}`;

/** The connection in the address of the runs page. An empty one names none. */
export const connectionParamOf = (search: URLSearchParams): string | undefined =>
  search.get(CONNECTION_PARAM) || undefined;

/** A connection belongs to the branch the user works in, so without a branch none can be made. */
export function canConnect(menu: MenuResponse | null): boolean {
  return allows(menu, 'integration.connection.save') && Boolean(menu?.activeBranchId);
}
