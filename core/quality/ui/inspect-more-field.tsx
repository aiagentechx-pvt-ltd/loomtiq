import { NumberField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { InspectMore } from './inspect-more';

export interface InspectMoreFieldProps {
  inspectMore: InspectMore;
  error: string | undefined;
  /** Turned off while a decision is on its way. */
  disabled: boolean;
}

/** How many further units to ask for. A number that cannot be sent is kept, so it can be corrected. */
export function InspectMoreField({ inspectMore, error, disabled }: InspectMoreFieldProps) {
  const t = useMessages();
  const { furtherUnits, setFurtherUnits, unitsLeft } = inspectMore;
  return (
    <NumberField
      labelKey="quality.disposition.inspectMore.furtherUnits"
      name="furtherUnits"
      value={furtherUnits}
      required
      readOnly={disabled}
      hint={t('quality.disposition.inspectMore.hint', { maximum: unitsLeft })}
      {...(error === undefined ? {} : { error })}
      onChange={setFurtherUnits}
    />
  );
}
