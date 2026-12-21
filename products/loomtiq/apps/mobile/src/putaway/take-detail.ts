import type { MessageKey, MessageValues } from '@loomtiq/i18n';
import type { HandlingUnitRow } from './putaway-steps';

type Translate = (key: MessageKey, values?: MessageValues) => string;

/** The units inside the outermost unit: the row's `unitCount` counts the outermost itself. */
function unitsInside({ unitCount }: HandlingUnitRow, t: Translate): string | undefined {
  const count = unitCount - 1;
  if (count === 0) return undefined;
  return count === 1
    ? t('floor.putaway.unitsInside.one')
    : t('floor.putaway.unitsInside.many', { count });
}

/** The line of the "Take" card: pack type, the units inside, then the first item and lot. */
export function takeDetail(row: HandlingUnitRow, t: Translate): string {
  const parts = [row.handlingUnit.typeKey];
  const inside = unitsInside(row, t);
  if (inside !== undefined) parts.push(inside);
  const [first] = row.contents;
  if (first !== undefined) {
    parts.push(`${first.item.code} ${first.item.name}`);
    if (first.lot !== null) parts.push(first.lot.code);
  }
  return parts.join(' · ');
}
