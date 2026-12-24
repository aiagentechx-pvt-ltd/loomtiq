import type { Health } from '@loomtiq/contracts';
import type { useMessages } from '@loomtiq/ui/shell';

/** The connections to choose from. The one asked for is there too before its name was read. */
export function connectionOptions(
  connections: Readonly<Health['rows']>,
  connectionId: string | undefined,
  t: ReturnType<typeof useMessages>,
): { value: string; label: string }[] {
  const options = connections.map(({ connection }) => ({
    value: connection.id,
    label: connection.name,
  }));
  const isListed = options.some(({ value }) => value === connectionId);
  return connectionId === undefined || isListed
    ? options
    : [...options, { value: connectionId, label: t('integration.runs.thisConnection') }];
}
