import { parseDecimal } from '@loomtiq/decimal';
import type { LabelTemplate } from '@loomtiq/print';
import type { LabelTemplateEntry } from '../pack/label-templates-topic';
import type { LabelKind } from './label-kind-rules';

/** ADR-0033 D5: a layout may differ from the printer's label stock by at most this much. */
const SIZE_TOLERANCE_MM = '1';

export interface LabelStock {
  readonly widthMm: number;
  readonly heightMm: number;
}

export type TemplateChoice =
  { readonly template: LabelTemplate } | { readonly problem: 'missing' | 'size_mismatch' };

function differsBeyondTolerance(templateMm: string, stockMm: number): boolean {
  return parseDecimal(templateMm).minus(stockMm).abs().greaterThan(SIZE_TOLERANCE_MM);
}

/**
 * The layout for this kind and handling-unit type, else the kind's layout with no type. It must fit
 * the printer's label stock within 1 mm each way.
 */
export function chooseTemplate(
  entries: readonly LabelTemplateEntry[],
  wanted: { kind: LabelKind; handlingUnitTypeKey: string | null },
  stock: LabelStock,
): TemplateChoice {
  const ofKind = entries.filter((entry) => entry.kind === wanted.kind);
  const chosen =
    ofKind.find((entry) => entry.handlingUnitTypeKey === wanted.handlingUnitTypeKey) ??
    ofKind.find((entry) => entry.handlingUnitTypeKey === null);
  if (!chosen) {
    return { problem: 'missing' };
  }
  const { template } = chosen;
  if (
    differsBeyondTolerance(template.widthMm, stock.widthMm) ||
    differsBeyondTolerance(template.heightMm, stock.heightMm)
  ) {
    return { problem: 'size_mismatch' };
  }
  return { template };
}
