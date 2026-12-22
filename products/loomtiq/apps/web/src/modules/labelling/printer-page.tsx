import { useState } from 'react';
import { httpLabellingApi, PrinterScreen } from '@loomtiq/labelling/ui';
import { AccessDenied } from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { allowsScreen } from '../registry';

/** Route chunk. The printer setup loads with this page, not with the shell entry. */
export default function PrinterPage() {
  const menu = useSession().menu;
  const [api] = useState(() => httpLabellingApi());
  if (!menu || !allowsScreen(menu, 'labelling.printer.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <PrinterScreen api={api} grants={menu.menus} />;
}
