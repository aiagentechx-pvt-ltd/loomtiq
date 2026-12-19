import type { IRowNode } from 'ag-grid-community';
import { translate } from '../i18n/translate';
import { gridSelectionWidth } from '../theme/grid';
import { isDetailRow } from './data-grid-detail';

export function dataGridSelection(showSelection: boolean) {
  if (!showSelection) {
    return {};
  }
  return {
    rowSelection: {
      mode: 'multiRow' as const,
      checkboxes: true,
      headerCheckbox: true,
      enableClickSelection: false,
      isRowSelectable: (node: IRowNode) => node.rowPinned !== 'bottom' && !isDetailRow(node.data),
      hideDisabledCheckboxes: true,
    },
    selectionColumnDef: {
      width: gridSelectionWidth,
      maxWidth: gridSelectionWidth,
      minWidth: gridSelectionWidth,
      pinned: 'left' as const,
      headerName: translate('grid.selectRow'),
      suppressHeaderMenuButton: true,
    },
  };
}
