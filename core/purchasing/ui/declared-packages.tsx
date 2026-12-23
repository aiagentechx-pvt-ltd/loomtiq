import { useRef } from 'react';
import {
  Button,
  EmptyState,
  InlineAlert,
  LoadingState,
  PlanTableCard,
  quantityText,
  SectionCard,
  Stack,
  unitSymbol,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import {
  lineQuantityOf,
  packageFieldKey,
  packageTypeOf,
  type ChosenLine,
  type PackageDraft,
  type PackageField,
} from './declared-packages-logic';
import { ChoiceCell, EntryCell } from './entry-cell';
import { PackageAttributeFields } from './package-attribute-fields';
import { attributeFieldKey, withType } from './package-attributes-logic';
import { lineUnitOf, quantityProblem } from './quantity-entry';
import type { NewExpectedReceiptForm } from './use-new-expected-receipt';

/** The columns of the packages table, which a package's attributes span. */
const PACKAGE_COLUMNS = 7;

interface PackageRowProps {
  line: ChosenLine['line'];
  draft: PackageDraft;
  /** Where the package sits on the line, from zero. */
  index: number;
  form: NewExpectedReceiptForm;
  onRemove: () => void;
}

function PackageRow({ line, draft, index, form, onRemove }: PackageRowProps) {
  const t = useMessages();
  const names = { number: index + 1, order: line.purchaseOrder.number, line: line.lineNumber };
  const cell = (field: PackageField) => ({
    label: t(`purchasing.newExpectedReceipt.package.${field}`, names),
    value: draft[field],
    problem: form.packageProblems[packageFieldKey(line.purchaseOrderLineId, index, field)],
    onChange: (value: string) => form.changePackage(line, { ...draft, [field]: value }),
  });
  // `false` would turn the boxes on again inside `LockedFields`.
  const weightsOff = form.packageRules.weightUnit === null ? true : undefined;
  const { packageTypes } = form.packageRules;
  function changeType(typeKey: string) {
    const to = packageTypeOf({ typeKey }, form.packageRules);
    if (to !== undefined) {
      form.changePackage(line, withType(draft, packageTypeOf(draft, form.packageRules), to));
    }
  }
  return (
    <tr>
      <td>
        <EntryCell {...cell('label')} />
      </td>
      <td>
        <ChoiceCell
          {...cell('typeKey')}
          options={packageTypes.map(({ typeKey, label }) => ({ value: typeKey, label }))}
          onChange={changeType}
        />
      </td>
      <td>
        <EntryCell {...cell('lotCode')} />
      </td>
      <td className="lq-qty">
        <EntryCell {...cell('quantity')} />
      </td>
      <td className="lq-qty">
        <EntryCell {...cell('netWeight')} disabled={weightsOff} />
      </td>
      <td className="lq-qty">
        <EntryCell {...cell('grossWeight')} disabled={weightsOff} />
      </td>
      <td>
        <Button
          kind="link"
          aria-label={t('purchasing.newExpectedReceipt.package.remove', names)}
          onClick={onRemove}
        >
          {t('purchasing.newExpectedReceipt.removePackage')}
        </Button>
      </td>
    </tr>
  );
}

/** The attributes of the package's type under its row, because each type asks for its own. */
function AttributesRow({ line, draft, index, form }: Omit<PackageRowProps, 'onRemove'>) {
  const t = useMessages();
  const attributes = packageTypeOf(draft, form.packageRules)?.attributes ?? [];
  if (attributes.length === 0 && draft.droppedAttributes.length === 0) {
    return null;
  }
  const names = { number: index + 1, order: line.purchaseOrder.number, line: line.lineNumber };
  return (
    <tr>
      <td colSpan={PACKAGE_COLUMNS}>
        <PackageAttributeFields
          label={t('purchasing.newExpectedReceipt.attributesOf', names)}
          attributes={attributes}
          values={draft.attributes}
          problemOf={(code) =>
            form.packageProblems[attributeFieldKey(line.purchaseOrderLineId, index, code)]
          }
          dropped={draft.droppedAttributes}
          onChange={(values) => form.changePackage(line, { ...draft, attributes: values })}
          onDismissDropped={() => form.dismissDroppedAttributes(line, draft.key)}
        />
      </td>
    </tr>
  );
}

function PackageRows(props: PackageRowProps) {
  return (
    <>
      <PackageRow {...props} />
      <AttributesRow {...props} />
    </>
  );
}

function PackagesTableHead({ unit, weightUnit }: { unit: string; weightUnit: string | null }) {
  const t = useMessages();
  const headed = (words: string, code: string | null) =>
    code === null ? words : `${words} (${unitSymbol(code)})`;
  return (
    <thead>
      <tr>
        <th scope="col">{t('purchasing.newExpectedReceipt.column.packageNumber')}</th>
        <th scope="col">{t('purchasing.newExpectedReceipt.column.type')}</th>
        <th scope="col">{t('purchasing.newExpectedReceipt.column.lot')}</th>
        <th scope="col" className="lq-qty">
          {headed(t('purchasing.newExpectedReceipt.column.quantity'), unit)}
        </th>
        <th scope="col" className="lq-qty">
          {headed(t('purchasing.newExpectedReceipt.column.netWeight'), weightUnit)}
        </th>
        <th scope="col" className="lq-qty">
          {headed(t('purchasing.newExpectedReceipt.column.grossWeight'), weightUnit)}
        </th>
        <th scope="col">{t('purchasing.newExpectedReceipt.column.actions')}</th>
      </tr>
    </thead>
  );
}

function LinePackages({ chosen, form }: { chosen: ChosenLine; form: NewExpectedReceiptForm }) {
  const t = useMessages();
  const addRef = useRef<HTMLDivElement>(null);
  const { line, packages } = chosen;
  const { unit } = line.openQuantity;
  const names = { order: line.purchaseOrder.number, line: line.lineNumber };
  const declared = lineQuantityOf(chosen);
  const canDeclare = quantityProblem(declared, lineUnitOf(line), t) === null;
  function removePackage(key: string) {
    form.removePackage(line, key);
    // The pressed button goes away with its row, so the keyboard would start again at the top.
    addRef.current?.querySelector('button')?.focus();
  }
  return (
    <SectionCard
      variant="inset"
      title={`${t('purchasing.newExpectedReceipt.packagesOfLine', names)} · ${line.item.code} ${line.item.name}`}
      headerEnd={t('purchasing.newExpectedReceipt.declaredOfOpen', {
        declared: quantityText(canDeclare ? { value: declared, unit } : null),
        open: quantityText(line.openQuantity),
      })}
    >
      <Stack>
        {packages.length === 0 ? null : (
          <PlanTableCard label={t('purchasing.newExpectedReceipt.packagesOfLine', names)}>
            <table
              className="lq-plan-table"
              aria-label={t('purchasing.newExpectedReceipt.packagesOfLine', names)}
            >
              <PackagesTableHead
                unit={unit}
                weightUnit={form.packageRules.weightUnit?.code ?? null}
              />
              <tbody>
                {packages.map((draft, index) => (
                  <PackageRows
                    key={draft.key}
                    line={line}
                    draft={draft}
                    index={index}
                    form={form}
                    onRemove={() => removePackage(draft.key)}
                  />
                ))}
              </tbody>
            </table>
          </PlanTableCard>
        )}
        <div ref={addRef}>
          <Button
            aria-label={t('purchasing.newExpectedReceipt.addPackageTo', names)}
            onClick={() => form.addPackage(line)}
          >
            {t('purchasing.newExpectedReceipt.addPackage')}
          </Button>
        </div>
      </Stack>
    </SectionCard>
  );
}

function PackagesOfLines({ form }: { form: NewExpectedReceiptForm }) {
  const t = useMessages();
  const { state, retry } = form.packageTypes;
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed' || state.rows.length === 0) {
    return (
      <InlineAlert
        tone="warning"
        title={t('purchasing.newExpectedReceipt.noPackageTypes')}
        action={
          state.kind === 'failed' ? { label: t('list.error.retry'), onClick: retry } : undefined
        }
      />
    );
  }
  if (form.chosenLines.length === 0) {
    return (
      <EmptyState compact kind="nothing-yet" titleKey="purchasing.newExpectedReceipt.chooseLines" />
    );
  }
  return form.chosenLines.map((chosen) => (
    <LinePackages key={chosen.line.purchaseOrderLineId} chosen={chosen} form={form} />
  ));
}

/** The packages of each chosen order line. A line with packages declares their sum. */
export function DeclaredPackages({ form }: { form: NewExpectedReceiptForm }) {
  const t = useMessages();
  return (
    <SectionCard title={t('purchasing.newExpectedReceipt.packages')}>
      <Stack>
        <PackagesOfLines form={form} />
      </Stack>
    </SectionCard>
  );
}
