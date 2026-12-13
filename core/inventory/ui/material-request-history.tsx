import { useCallback } from 'react';
import { RecordHistory } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { MaterialRequestApi } from './material-request-api';

/** The fields the module audits for a request header (raise, cancel, issue), each with its label. */
const fieldLabelKeys: Readonly<Record<string, MessageKey>> = {
  number: 'inventory.history.field.number',
  state: 'inventory.history.field.state',
  line_count: 'inventory.history.field.line_count',
  cancel_reason_code: 'inventory.history.field.cancel_reason_code',
};

const idFieldSuffix = '_id';

/** Who raised, changed, cancelled or issued one request, and when. */
export function MaterialRequestHistory({
  api,
  materialRequestId,
}: {
  api: MaterialRequestApi;
  materialRequestId: string;
}) {
  const t = useMessages();
  const load = useCallback(
    (pageToken: string | undefined) => api.history(materialRequestId, pageToken),
    [api, materialRequestId],
  );
  const describeField = (fieldName: string) => {
    const labelKey = fieldLabelKeys[fieldName];
    return {
      label: labelKey === undefined ? fieldName : t(labelKey),
      hidesValues: fieldName.endsWith(idFieldSuffix),
    };
  };
  return <RecordHistory load={load} describeField={describeField} />;
}
