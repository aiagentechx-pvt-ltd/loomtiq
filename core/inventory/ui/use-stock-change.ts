import { branchPlainDate } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { lineTitle } from './line-title';
import {
  postStockChange,
  stockChangeAttemptOf,
  stockChangeAttemptSchema,
  type ChosenStock,
  type StockAction,
  type StockChange,
  type StockChangeApis,
  type StockChangeAttempt,
} from './stock-change-commands';
import { usePageHeldCommand } from './use-page-held-command';

/** What a change was, and the name of the stock. */
type ChangeAbout = Pick<StockChangeAttempt, 'action' | 'name'>;

/** The dialog that is open, and the stock it is about. */
interface OpenedChange {
  action: StockAction;
  stock: ChosenStock;
}

export interface UseStockChangeOptions {
  /** Undefined while the app gives no way to change stock: nothing is sent then. */
  apis: StockChangeApis | undefined;
  /** Called after a change with the line to show next, or null when that is not known. */
  onChanged: (stockKeyId: string | null) => void;
  /** Called after a refusal: the stock may no longer be what the page shows. */
  onRefused: () => void;
}

/** Moves, holds or releases the stock of one line. */
export function useStockChange({ apis, onChanged, onRefused }: UseStockChangeOptions) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const { ids, sendAttempt, failHere, openOn, page } = usePageHeldCommand<
    StockChangeAttempt,
    ChangeAbout,
    string | null,
    OpenedChange
  >({
    place: 'inventory.stock',
    schema: stockChangeAttemptSchema,
    post: apis && ((attempt) => postStockChange(apis, attempt)),
    aboutOf: ({ action, name }) => ({ action, name }),
    onSaved: onChanged,
    onRefused,
  });

  /** Sends what the person entered, or the change that has no answer yet. */
  async function confirm(stock: ChosenStock, change: StockChange) {
    const businessDate = branchPlainDate(new Date(), timeZone);
    const attempt = page.unanswered ?? stockChangeAttemptOf({ stock, change, businessDate, ids });
    if (attempt === undefined) {
      const { action } = change;
      const words = t(`inventory.detail.${action}.error.invalid`);
      failHere({ action, name: lineTitle(stock.line) }, words);
      return;
    }
    await sendAttempt(attempt);
  }

  return {
    ...page,
    open: (action: StockAction, stock: ChosenStock) => openOn({ action, stock }),
    confirm,
  };
}

export type StockChanger = ReturnType<typeof useStockChange>;
