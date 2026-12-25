import { itemMasterLimits, itemRoundModes, type ItemDefinitions } from '@loomtiq/contracts';
import {
  FormSection,
  LookupSelect,
  NumberField,
  ReadOnlyField,
  SwitchField,
  TextField,
  textOrDash,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { ItemDraft } from './item-draft';
import type { ItemUnit } from './item-list';

/** A class code starts with a letter or a digit, so this is none. */
const NO_CLASS = '-';

export interface ItemCoreFieldsProps {
  draft: ItemDraft;
  classes: ItemDefinitions['classes'];
  units: readonly ItemUnit[];
  /** A saved item keeps its code, base unit, decimals and rounding. */
  isNew: boolean;
  readOnly: boolean;
  /** Field name to its message. */
  errors: Readonly<Record<string, string>>;
  onChange: (field: keyof ItemDraft, next: Partial<ItemDraft>) => void;
}

export function ItemCoreFields(props: ItemCoreFieldsProps) {
  const { draft, classes, isNew, readOnly, errors, onChange } = props;
  return (
    <FormSection titleKey="form.section.general">
      {isNew ? (
        <TextField
          id="code"
          name="code"
          labelKey="item.field.code"
          required
          readOnly={readOnly}
          value={draft.code}
          error={errors['code']}
          onChange={(code) => {
            onChange('code', { code });
          }}
        />
      ) : (
        <ReadOnlyField locked labelKey="item.field.code" value={draft.code} />
      )}
      <TextField
        id="name"
        name="name"
        labelKey="item.field.name"
        required
        readOnly={readOnly}
        value={draft.name}
        error={errors['name']}
        onChange={(name) => {
          onChange('name', { name });
        }}
      />
      {isNew ? <MeasureFields {...props} /> : <LockedMeasureFields {...props} />}
      {classes.length === 0 ? null : <ClassField {...props} />}
      {isNew ? null : (
        <SwitchField
          id="active"
          labelKey="item.field.active"
          checked={draft.active}
          readOnly={readOnly}
          onChange={(active) => {
            onChange('active', { active });
          }}
        />
      )}
    </FormSection>
  );
}

/** How quantities of the item are counted. */
function MeasureFields({ draft, units, readOnly, errors, onChange }: ItemCoreFieldsProps) {
  const t = useMessages();
  return (
    <>
      <LookupSelect
        id="baseUnitId"
        name="baseUnitId"
        labelKey="item.field.baseUnit"
        required
        disabled={readOnly}
        value={draft.baseUnitId}
        error={errors['baseUnitId']}
        options={units.map(({ id, code }) => ({ value: id, label: code }))}
        onChange={(baseUnitId) => {
          onChange('baseUnitId', { baseUnitId });
        }}
      />
      <NumberField
        id="baseDecimals"
        name="baseDecimals"
        labelKey="item.field.baseDecimals"
        required
        readOnly={readOnly}
        min={0}
        max={itemMasterLimits.baseDecimalsMax}
        value={draft.baseDecimals}
        error={errors['baseDecimals']}
        onChange={(baseDecimals) => {
          onChange('baseDecimals', { baseDecimals });
        }}
      />
      <LookupSelect
        id="roundMode"
        name="roundMode"
        labelKey="item.field.roundMode"
        required
        disabled={readOnly}
        value={draft.roundMode}
        error={errors['roundMode']}
        options={itemRoundModes.map((mode) => ({
          value: mode,
          label: t(`item.field.roundMode.${mode}`),
        }))}
        onChange={(chosen) => {
          const roundMode = itemRoundModes.find((mode) => mode === chosen);
          if (roundMode) {
            onChange('roundMode', { roundMode });
          }
        }}
      />
    </>
  );
}

function LockedMeasureFields({ draft, units }: ItemCoreFieldsProps) {
  const t = useMessages();
  const unit = units.find(({ id }) => id === draft.baseUnitId);
  return (
    <>
      <ReadOnlyField locked labelKey="item.field.baseUnit" value={textOrDash(unit?.code)} />
      <ReadOnlyField locked labelKey="item.field.baseDecimals" value={String(draft.baseDecimals)} />
      <ReadOnlyField
        locked
        labelKey="item.field.roundMode"
        value={t(`item.field.roundMode.${draft.roundMode}`)}
      />
    </>
  );
}

function ClassField({ draft, classes, readOnly, errors, onChange }: ItemCoreFieldsProps) {
  const t = useMessages();
  const { itemClass } = draft;
  const isListed = itemClass === null || classes.some(({ code }) => code === itemClass);
  return (
    <LookupSelect
      id="itemClass"
      name="itemClass"
      labelKey="item.field.class"
      disabled={readOnly}
      value={itemClass ?? NO_CLASS}
      error={errors['itemClass']}
      options={[
        { value: NO_CLASS, label: t('item.field.noClass') },
        ...classes.map(({ code, label }) => ({ value: code, label })),
        // A class the pack no longer lists has no words, so its code is shown.
        ...(isListed ? [] : [{ value: itemClass, label: itemClass }]),
      ]}
      onChange={(chosen) => {
        onChange('itemClass', { itemClass: chosen === NO_CLASS ? null : chosen });
      }}
    />
  );
}
