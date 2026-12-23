import { InlineAlert, LookupSelect, PlainDateField, TextField, unitSymbol } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { enteredValueOf, type PackageAttribute } from './package-attributes-logic';

interface AttributeFieldProps {
  attribute: PackageAttribute;
  /** As typed; empty when the clerk has not given it. */
  value: string;
  problem: string | undefined;
  onChange: (value: string) => void;
}

function AttributeField({ attribute, value, problem, onChange }: AttributeFieldProps) {
  const t = useMessages();
  const { code, label, required, valueType } = attribute;
  const field = { name: code, required, optional: !required, value, error: problem };
  switch (valueType) {
    case 'text':
      return <TextField label={label} {...field} onChange={onChange} />;
    case 'decimal':
      return (
        <TextField
          label={attribute.unit === null ? label : `${label} (${unitSymbol(attribute.unit)})`}
          inputMode="decimal"
          {...field}
          onChange={onChange}
        />
      );
    case 'date':
      return <PlainDateField label={label} {...field} onChange={(date) => onChange(date ?? '')} />;
    case 'boolean':
    case 'enumerated': {
      // Only an enumerated attribute has allowed values; without them it is yes or no.
      const answers = attribute.allowedValues ?? [
        { value: 'true', label: t('purchasing.newExpectedReceipt.yes') },
        { value: 'false', label: t('purchasing.newExpectedReceipt.no') },
      ];
      // An answer that need not be given can be taken back.
      const none = { value: '', label: t('purchasing.newExpectedReceipt.notGiven') };
      return (
        <LookupSelect
          label={label}
          {...field}
          options={required ? answers : [none, ...answers]}
          onChange={onChange}
        />
      );
    }
  }
}

export interface PackageAttributeFieldsProps {
  /** Names the package, because every package shows the same field names. */
  label: string;
  attributes: readonly PackageAttribute[];
  /** The typed values, by the attribute's code. */
  values: Readonly<Record<string, string>>;
  problemOf: (code: string) => string | undefined;
  /** The attributes whose values a change of type removed. */
  dropped: readonly string[];
  onChange: (values: Readonly<Record<string, string>>) => void;
  onDismissDropped: () => void;
}

/** What the package's type asks about it, as one field for each attribute. */
export function PackageAttributeFields({
  label,
  attributes,
  values,
  problemOf,
  dropped,
  onChange,
  onDismissDropped,
}: PackageAttributeFieldsProps) {
  const t = useMessages();
  return (
    <div className="lq-section-card-body">
      {dropped.length === 0 ? null : (
        <InlineAlert
          tone="info"
          title={t('purchasing.newExpectedReceipt.attributesDropped', {
            names: dropped.join(', '),
          })}
          onDismiss={onDismissDropped}
        />
      )}
      {attributes.length === 0 ? null : (
        <div role="group" aria-label={label} className="lq-form-grid lq-form-grid-3">
          {attributes.map((attribute) => (
            <AttributeField
              key={attribute.code}
              attribute={attribute}
              value={enteredValueOf(values, attribute.code)}
              problem={problemOf(attribute.code)}
              onChange={(value) => onChange({ ...values, [attribute.code]: value })}
            />
          ))}
        </div>
      )}
    </div>
  );
}
