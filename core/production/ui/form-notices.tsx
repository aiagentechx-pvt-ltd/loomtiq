import { InlineAlert } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface FormNoticesProps {
  /** What is wrong with the last save, or null. */
  summary: string | null;
  hasNoUnits: boolean;
}

/** What a form says above its fields: why it was not saved, and that no unit can be chosen. */
export function FormNotices({ summary, hasNoUnits }: FormNoticesProps) {
  const t = useMessages();
  return (
    <>
      {summary === null ? null : <InlineAlert tone="error" title={summary} />}
      {hasNoUnits ? (
        <InlineAlert tone="error" title={t('production.recipeForm.error.units')} />
      ) : null}
    </>
  );
}
