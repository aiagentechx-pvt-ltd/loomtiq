import { inboundStages, purchasingLimits, type InboundStage } from '@loomtiq/contracts';
import { LookupSelect, PlainDateField, TextField, type SelectOption } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { slotColumns } from './inbound-cells';

export interface InboundFilterValues {
  /** An empty string means every supplier or stage, and no limit for a date. */
  supplierId: string;
  stage: InboundStage | '';
  arrivalFrom: string;
  arrivalTo: string;
  search: string;
}

export const noInboundFilters: InboundFilterValues = {
  supplierId: '',
  stage: '',
  arrivalFrom: '',
  arrivalTo: '',
  search: '',
};

export function hasInboundFilter(values: InboundFilterValues): boolean {
  return Object.values(values).some((value) => value !== '');
}

function isInboundStage(value: string): value is InboundStage {
  return inboundStages.some((stage) => stage === value);
}

interface InboundFilterFieldProps {
  values: InboundFilterValues;
  onChange: (values: InboundFilterValues) => void;
}

function InboundSearchField({ values, onChange }: InboundFilterFieldProps) {
  const t = useMessages();
  const searchTooLong = values.search.trim().length > purchasingLimits.searchLengthMax;
  return (
    <TextField
      labelKey="purchasing.filter.search"
      name="search"
      filter
      value={values.search}
      hint={t('purchasing.filter.searchHint')}
      error={
        searchTooLong
          ? t('purchasing.filter.searchTooLong', { max: purchasingLimits.searchLengthMax })
          : undefined
      }
      onChange={(search) => {
        onChange({ ...values, search });
      }}
    />
  );
}

/** Categories have no data yet: the select is off and says why, in words anyone can read. */
function InboundCategorySlot() {
  const t = useMessages();
  const allLabel = t('purchasing.filter.allCategories');
  return (
    <LookupSelect
      labelKey="purchasing.filter.category"
      name="category"
      filter
      disabled
      placeholder={allLabel}
      hint={t(slotColumns.category.reasonKey)}
      options={[{ value: '', label: allLabel }]}
    />
  );
}

interface InboundSupplierSelectProps extends InboundFilterFieldProps {
  suppliers: readonly SelectOption<string>[];
}

function InboundSupplierSelect({ values, suppliers, onChange }: InboundSupplierSelectProps) {
  const t = useMessages();
  const allLabel = t('purchasing.filter.all');
  return (
    <LookupSelect
      labelKey="purchasing.filter.supplier"
      name="supplierId"
      filter
      placeholder={allLabel}
      value={values.supplierId}
      options={[{ value: '', label: allLabel }, ...suppliers]}
      onChange={(supplierId) => {
        onChange({ ...values, supplierId });
      }}
    />
  );
}

interface InboundStageSelectProps extends InboundFilterFieldProps {
  stageOptions: readonly InboundStage[];
}

function InboundStageSelect({ values, stageOptions, onChange }: InboundStageSelectProps) {
  const t = useMessages();
  const allLabel = t('purchasing.filter.all');
  const options: SelectOption<InboundStage | ''>[] = [
    { value: '', label: allLabel },
    ...stageOptions.map((stage) => ({ value: stage, label: t(`purchasing.stage.${stage}`) })),
  ];
  return (
    <LookupSelect
      labelKey="purchasing.filter.stage"
      name="stage"
      filter
      placeholder={allLabel}
      value={values.stage}
      options={options}
      onChange={(chosen) => {
        onChange({ ...values, stage: isInboundStage(chosen) ? chosen : '' });
      }}
    />
  );
}

function InboundArrivalDates({ values, onChange }: InboundFilterFieldProps) {
  return (
    <>
      <PlainDateField
        labelKey="purchasing.filter.arrivalFrom"
        name="arrivalFrom"
        value={values.arrivalFrom}
        optional
        onChange={(date) => {
          onChange({ ...values, arrivalFrom: date ?? '' });
        }}
      />
      <PlainDateField
        labelKey="purchasing.filter.arrivalTo"
        name="arrivalTo"
        value={values.arrivalTo}
        optional
        onChange={(date) => {
          onChange({ ...values, arrivalTo: date ?? '' });
        }}
      />
    </>
  );
}

/** The first toolbar row's right side: the search and the Category slot, as the mockup draws them. */
export function InboundSearchRow({ values, onChange }: InboundFilterFieldProps) {
  return (
    <div className="lq-list-toolbar" style={{ marginInlineStart: 'auto' }}>
      <InboundSearchField values={values} onChange={onChange} />
      <InboundCategorySlot />
    </div>
  );
}

export interface InboundFilterRowProps {
  values: InboundFilterValues;
  suppliers: readonly SelectOption<string>[];
  /** Stages the Stage filter offers; empty hides the filter. */
  stageOptions: readonly InboundStage[];
  showArrivalDates: boolean;
  onChange: (values: InboundFilterValues) => void;
}

/** The second toolbar row: Supplier, Stage and the arrival dates, compact. */
export function InboundFilterRow({
  values,
  suppliers,
  stageOptions,
  showArrivalDates,
  onChange,
}: InboundFilterRowProps) {
  return (
    <div className="lq-filter-row">
      <InboundSupplierSelect values={values} suppliers={suppliers} onChange={onChange} />
      {stageOptions.length > 0 ? (
        <InboundStageSelect values={values} stageOptions={stageOptions} onChange={onChange} />
      ) : null}
      {showArrivalDates ? <InboundArrivalDates values={values} onChange={onChange} /> : null}
    </div>
  );
}
