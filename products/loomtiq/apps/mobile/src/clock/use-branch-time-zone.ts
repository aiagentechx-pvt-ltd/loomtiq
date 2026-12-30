import { workingContextSchema } from '@loomtiq/contracts';
import { useRead } from '../lookup/use-read';
import { AUTH_CONTEXT_PATH } from '../putaway/putaway-queue';

/** The branch's time zone, read with every round. Until it is known, or when it cannot be read, the device's own zone is used. */
export function useBranchTimeZone(round: number): string | undefined {
  const context = useRead(AUTH_CONTEXT_PATH, round, workingContextSchema);
  return context.kind === 'ready' ? (context.value.timeZone ?? undefined) : undefined;
}
