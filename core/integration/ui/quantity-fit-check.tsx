import { useState } from 'react';
import { inventoryReadLimits } from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';
import { QuantityField, quantityText, SectionCard, type LookupOption } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { MappingRow } from './mapping-draft';

/** Every browser can format this many. More than a mapping can keep, so the verdict stays right. */
const TYPED_DECIMALS_MAX = 20;
/** A quantity sent is never negative, and `parseDecimal` throws on anything but plain digits. */
const PLAIN_QUANTITY = new RegExp(
  `^(?:0|[1-9]\\d{0,${inventoryReadLimits.integerDigits - 1}})(?:\\.\\d{1,${TYPED_DECIMALS_MAX}})?$`,
);

type QuantityFit = 'fits' | 'tooMany' | 'notANumber';

/** The rule of `checkRecordDecimals` in `domain/unit-decimals.ts`: zeros at the end do not count, and nothing is rounded. */
function quantityFit(value: string, decimals: string): QuantityFit {
  if (!PLAIN_QUANTITY.test(value)) {
    return 'notANumber';
  }
  return parseDecimal(value).decimalPlaces() <= Number(decimals) ? 'fits' : 'tooMany';
}

/** Tries a quantity against the rows on screen, saved or not. It sends nothing. */
export function QuantityFitCheck({
  rows,
  units,
}: {
  rows: readonly MappingRow[];
  units: readonly LookupOption[];
}) {
  const t = useMessages();
  const [typed, setTyped] = useState('');
  const [chosenUnit, setChosenUnit] = useState<string | null>(null);
  const mapped = rows.filter((row) => row.unit !== '' && row.decimals !== '');
  const row = mapped.find(({ unit }) => unit === chosenUnit) ?? mapped[0];
  const value = typed.trim();
  const fit = row === undefined || value === '' ? null : quantityFit(value, row.decimals);
  const mappedUnits = [...new Set(mapped.map(({ unit }) => unit))];

  return (
    <SectionCard title={t('integration.mapping.check.title')}>
      {row === undefined ? (
        <p className="lq-section-note">{t('integration.mapping.check.noUnits')}</p>
      ) : (
        <QuantityField
          labelKey="integration.mapping.check.quantity"
          name="checkedQuantity"
          value={typed}
          unitId={row.unit}
          units={mappedUnits.map((unit) => ({
            value: unit,
            label: units.find((option) => option.value === unit)?.label ?? unit,
          }))}
          error={fit === 'notANumber' ? t('integration.mapping.check.notANumber') : undefined}
          onChange={setTyped}
          onUnitChange={setChosenUnit}
        />
      )}
      <div role="status">
        {row !== undefined && (fit === 'fits' || fit === 'tooMany')
          ? t(`integration.mapping.check.${fit}`, {
              quantity: quantityText({ value, unit: row.unit }),
              decimals: row.decimals,
            })
          : null}
      </div>
      <p className="lq-section-note">{t('integration.mapping.check.note')}</p>
    </SectionCard>
  );
}
