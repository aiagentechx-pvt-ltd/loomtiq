import { useState } from 'react';
import { httpLabellingApi, JobHistoryScreen } from '@loomtiq/labelling/ui';
import { AccessDenied } from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { allowsScreen } from '../registry';

/** Route chunk. The print log loads with this page, not with the shell entry. */
export default function JobHistoryPage() {
  const menu = useSession().menu;
  const [api] = useState(() => httpLabellingApi());
  if (!menu || !allowsScreen(menu, 'labelling.printer.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <JobHistoryScreen api={api} />;
}
