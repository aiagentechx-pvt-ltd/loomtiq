import type { SelectOption } from '../components/controls';

export type LineItemsColumnKind = 'text' | 'quantity' | 'select' | 'checkbox';

export interface LineItemsColumn {
  key: string;
  label: string;
  kind: LineItemsColumnKind;
  options?: readonly SelectOption<string>[];
  width?: number | string;
}
