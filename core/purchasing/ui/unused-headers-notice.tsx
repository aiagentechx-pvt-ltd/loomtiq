import { InlineAlert } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** One warning that names the columns of the file the import does not read. */
export function UnusedHeadersNotice({ unusedHeaders }: { unusedHeaders: readonly string[] }) {
  const t = useMessages();
  if (unusedHeaders.length === 0) return null;
  return (
    <InlineAlert
      tone="warning"
      title={t('purchasing.importUnused.title', { count: unusedHeaders.length })}
      description={t('purchasing.importUnused.headers', { headings: unusedHeaders.join(', ') })}
    />
  );
}
