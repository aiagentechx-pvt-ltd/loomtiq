import { gateCheckKeys, type GateCheck } from '@loomtiq/contracts';
import { Checkbox } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

type GateCheckKey = (typeof gateCheckKeys)[number];

/** The checks the guard has ticked; null until the guard touches the checklist, so no answer is sent. */
export type ChecksDraft = ReadonlySet<GateCheckKey> | null;

/** One answer per key once the checklist was touched, an unticked row as `passed: false`; none before. */
export function checksPayload(draft: ChecksDraft): GateCheck[] {
  if (draft === null) return [];
  return gateCheckKeys.map((key) => ({ key, passed: draft.has(key) }));
}

export interface SecurityChecklistProps {
  ticked: ChecksDraft;
  onChange: (ticked: ChecksDraft) => void;
}

/** The four security checks, in the mockup's order, as `Checkbox` rows. */
export function SecurityChecklist({ ticked, onChange }: SecurityChecklistProps) {
  const t = useMessages();

  function toggle(key: GateCheckKey) {
    const next = new Set(ticked);
    if (!next.delete(key)) next.add(key);
    onChange(next);
  }

  return (
    <fieldset className="lq-form-section">
      <legend>{t('gate.checks.title')}</legend>
      {gateCheckKeys.map((key) => (
        <Checkbox key={key} checked={ticked?.has(key) ?? false} onChange={() => toggle(key)}>
          {t(`gate.checks.${key}`)}
        </Checkbox>
      ))}
    </fieldset>
  );
}
