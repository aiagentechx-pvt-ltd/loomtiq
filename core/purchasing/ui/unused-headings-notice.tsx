import { InlineAlert } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** One warning that names the columns of the file the import does not read. */
export function UnusedHeadingsNotice({ unusedHeadings }: { unusedHeadings: readonly string[] }) {
  const t = useMessages();
  if (unusedHeadings.length === 0) return null;
  return (
    <InlineAlert
      tone="warning"
      title={t('purchasing.importUnused.title', { count: unusedHeadings.length })}
      description={t('purchasing.importUnused.headings', { headings: unusedHeadings.join(', ') })}
    />
  );
}
