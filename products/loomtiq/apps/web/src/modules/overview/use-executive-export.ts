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
  const { figures, tellPage, isComplete } = useFiguresOnPage();
  const branchId = menu?.activeBranchId;
  const saveFigures = () => {
    const businessDate = todayPlainDate(timeZone);
    downloadFile({
      fileName: `executive-mis-${businessDate}.csv`,
      contentType: 'text/csv;charset=utf-8',
      text: executiveCsv(t, {
        branchName: menu && branchId ? branchName(menu, branchId) : '',
        periodName: period && t(`overview.executive.period.${period}`),
        businessDate,
        figures,
      }),
    });
  };
  return { tellPage, isComplete, saveFigures };
}
