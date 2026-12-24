import { useState } from 'react';
import type { ReportPeriod } from '@loomtiq/contracts';
import { todayPlainDate } from '@loomtiq/org/ui';
import { downloadFile } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { branchName } from '../../shell/scope-view';
import { executiveCsv } from './executive-export';
import { useFiguresOnPage } from './exported-figures';

/** Saves the figures on the page as a file. `period` is left out when nothing on the page follows it. */
export function useExecutiveExport(period?: ReportPeriod) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const { menu } = useSession();
  const { figures, tellPage, awaitNewPeriod, isComplete } = useFiguresOnPage();
  // Most cards are read only when the page opens. The tiles of a period can be of a later day: those
  // are read again when the period changes.
  const [openedAt] = useState(() => new Date());
  const branchId = menu?.activeBranchId;
  const saveFigures = () => {
    const businessDate = todayPlainDate(timeZone, openedAt);
    downloadFile({
      fileName: `executive-mis-${businessDate}.csv`,
      contentType: 'text/csv;charset=utf-8',
      text: executiveCsv(t, {
        // The branch's id until its name has loaded; empty when the person works in no branch.
        branchName: menu && branchId ? branchName(menu, branchId) : '',
        periodName: period && t(`overview.executive.period.${period}`),
        businessDate,
        figures,
      }),
    });
  };
  return { tellPage, awaitNewPeriod, isComplete, saveFigures };
}
