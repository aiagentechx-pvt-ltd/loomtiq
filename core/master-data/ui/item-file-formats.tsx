import { itemImportUploadSchema } from '@loomtiq/contracts';
import { LookupSelect } from '@loomtiq/ui/form';
import type { ItemFileFormats } from './item-api';

const { decimalSeparator, dateFormat } = itemImportUploadSchema.shape;

export interface ItemFileFormatsFieldsProps {
  formats: ItemFileFormats;
  disabled: boolean;
  onChange: (formats: ItemFileFormats) => void;
}

/** How the item file writes numbers and dates. The server never guesses it from the file. */
export function ItemFileFormatsFields({ formats, disabled, onChange }: ItemFileFormatsFieldsProps) {
  return (
    <div className="lq-form-grid">
      <LookupSelect
        id="decimalSeparator"
        name="decimalSeparator"
        labelKey="item.import.decimalSeparator"
        disabled={disabled}
        value={formats.decimalSeparator}
        options={decimalSeparator.options.map(asOption)}
        onChange={(chosen) => {
          onChange({ ...formats, decimalSeparator: decimalSeparator.parse(chosen) });
        }}
      />
      <LookupSelect
        id="dateFormat"
        name="dateFormat"
        labelKey="item.import.dateFormat"
        disabled={disabled}
        value={formats.dateFormat}
        options={dateFormat.options.map(asOption)}
        onChange={(chosen) => {
          onChange({ ...formats, dateFormat: dateFormat.parse(chosen) });
        }}
      />
    </div>
  );
}

function asOption(format: string) {
  return { value: format, label: format };
}
