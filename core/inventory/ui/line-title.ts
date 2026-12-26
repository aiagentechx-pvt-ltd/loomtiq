import type { StockLine } from '@loomtiq/contracts';

/** The handling unit names the line, else its lot, else its item. */
export function lineTitle(line: StockLine): string {
  return line.handlingUnit?.code ?? line.lot?.code ?? line.item.code;
}
