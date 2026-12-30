import { useId } from 'react';
import { LookupSelect, PlainDateField, TextField, unitSymbol } from '@loomtiq/ui/form';
import { Button, useMessages } from '@loomtiq/ui/shell';
import { attributeField, type AttributeDefinition, type AttributeTexts } from './attribute-draft';

export interface AttributeFieldsProps {
  definitions: readonly AttributeDefinition[];
  texts: AttributeTexts;
  requiredCodes: readonly string[];
  /** Field name to its message. */
  errors: Readonly<Record<string, string>>;
  readOnly: boolean;
  onChange: (code: string, text: string) => void;
}

/** One field for each attribute, in the pack's order. */
export function AttributeFields({
  definitions,
  texts,
  requiredCodes,
  errors,
  readOnly,
  onChange,
}: AttributeFieldsProps) {
  return definitions.map((definition) => (
    <AttributeField
      key={definition.code}
      definition={definition}
      text={texts[definition.code] ?? ''}
      required={requiredCodes.includes(definition.code)}
      error={errors[attributeField(definition.code)]}
      readOnly={readOnly}
      onChange={(text) => {
        onChange(definition.code, text);
      }}
    />
  ));
}

interface AttributeFieldProps {
  definition: AttributeDefinition;
  text: string;
  required: boolean;
  error: string | undefined;
  readOnly: boolean;
  onChange: (text: string) => void;
}

function AttributeField({
  definition,
  text,
  required,
  error,
  readOnly,
  onChange,
}: AttributeFieldProps) {
  const t = useMessages();
  // Not the name: the item form and a variant's drawer can show the same attribute at once.
  const id = useId();
  const name = attributeField(definition.code);
  const field = { id, name, label: definition.label, value: text, required, error };
  switch (definition.valueType) {
    case 'text':
      return <TextField {...field} readOnly={readOnly} onChange={onChange} />;
    case 'decimal':
      return (
        <TextField
          {...field}
          inputMode="decimal"
          suffix={definition.unit === null ? undefined : unitSymbol(definition.unit)}
          readOnly={readOnly}
          onChange={onChange}
        />
      );
    case 'date':
      return (
        <PlainDateField
          {...field}
          disabled={readOnly}
          onChange={(date) => {
            onChange(date ?? '');
          }}
        />
      );
    case 'enumerated':
      return (
        <ChoiceOrNone
          {...field}
          options={definition.allowedValues}
          readOnly={readOnly}
          onChange={onChange}
        />
      );
    case 'boolean':
      return (
        <ChoiceOrNone
          {...field}
          options={[
            { value: 'true', label: t('item.attributes.yes') },
            { value: 'false', label: t('item.attributes.no') },
          ]}
          readOnly={readOnly}
          onChange={onChange}
        />
      );
  }
}

interface ChoiceOrNoneProps extends Omit<AttributeFieldProps, 'definition' | 'text'> {
  id: string;
  name: string;
  label: string;
  value: string;
  options: AttributeDefinition['allowedValues'];
}

/** The kit's select cannot be emptied, so a chosen value has its own button to clear it. */
function ChoiceOrNone({ options, readOnly, onChange, ...field }: ChoiceOrNoneProps) {
  const t = useMessages();
  return (
    <div>
      <LookupSelect
        {...field}
        options={options}
        placeholder={t('form.notSet')}
        disabled={readOnly}
        onChange={onChange}
      />
      {field.value === '' || readOnly ? null : (
        <Button
          size="small"
          aria-label={`${t('item.attributes.clear')}: ${field.label}`}
          onClick={() => {
            onChange('');
            // The button goes away with the value, so the focus moves to the field.
            document.getElementById(field.id)?.focus();
          }}
        >
          {t('item.attributes.clear')}
        </Button>
      )}
    </div>
  );
}
