import { LookupSelect } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';

export interface ReasonFieldProps<Reason extends string> {
  /** The codes the server accepts, each with its words in the catalogue. */
  reasons: readonly Reason[];
  wordsOf: (reason: Reason) => MessageKey;
  /** Null until one is chosen. */
  chosen: Reason | null;
  onChange: (reason: Reason | null) => void;
}

/** The reason a person chooses from a fixed list. */
export function ReasonField<Reason extends string>({
  reasons,
  wordsOf,
  chosen,
  onChange,
}: ReasonFieldProps<Reason>) {
  const t = useMessages();
  return (
    <LookupSelect
      labelKey="production.order.reason"
      name="reasonCode"
      required
      value={chosen ?? ''}
      options={reasons.map((reason) => ({ value: reason, label: t(wordsOf(reason)) }))}
      onChange={(value) => {
        onChange(reasons.find((reason) => reason === value) ?? null);
      }}
    />
  );
}
