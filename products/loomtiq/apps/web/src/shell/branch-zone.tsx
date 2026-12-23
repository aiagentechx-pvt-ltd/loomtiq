import type { ReactNode } from 'react';
import { BranchTimeZoneProvider, UnexpectedError, useMessages } from '@loomtiq/ui/shell';
import { useWorkingContext } from './home-widgets';

/** The zone of a branch that stores none: the server dates that branch's documents in UTC too. */
const UNSET_BRANCH_ZONE = 'UTC';

/**
 * Draws a screen in the active branch's time zone, and only once that zone is known: screens date
 * new documents by it, so a guessed zone could save the wrong day.
 */
export function BranchZoneGate({ children }: { children: ReactNode }) {
  const t = useMessages();
  const { data: context, isLoadingError } = useWorkingContext();
  if (context?.timeZone !== undefined) {
    return (
      <BranchTimeZoneProvider timeZone={context.timeZone ?? UNSET_BRANCH_ZONE}>
        {children}
      </BranchTimeZoneProvider>
    );
  }
  // An answer without the field comes from a server older than this page.
  if (isLoadingError || context) {
    return <UnexpectedError code="SHELL-003" />;
  }
  return <p>{t('shell.loading')}</p>;
}

/**
 * For a page that dates nothing: it shows at once, with its times in UTC until the zone is known or
 * if the read fails. A page that creates documents uses `BranchZoneGate`.
 */
export function BranchZone({ children }: { children: ReactNode }) {
  const { data: context } = useWorkingContext();
  return (
    <BranchTimeZoneProvider timeZone={context?.timeZone ?? UNSET_BRANCH_ZONE}>
      {children}
    </BranchTimeZoneProvider>
  );
}
