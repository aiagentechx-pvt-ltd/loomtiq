import { View } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';

interface LabelValueText {
  /** The value, already written out: a code, a name, a quantity with its unit. */
  text: string;
}

/** The label is a catalogue key, or data written out, such as an attribute code. */
export type LabelValue = LabelValueText &
  ({ labelKey: MessageKey; labelText?: never } | { labelText: string; labelKey?: never });

/** Two pairs a row on a phone, three on a tablet. */
export type GridColumns = 2 | 3;

export interface LabelValueGridProps {
  items: readonly LabelValue[];
  /** Pairs per row: two on a phone, three on a tablet. */
  columns?: GridColumns;
}

const DEFAULT_COLUMNS: GridColumns = 2;
const GRID_GAP = 10;
const LABEL_SIZE = 11;
const LABEL_SPACING = 0.55;
const VALUE_SIZE = 15;
const LABEL_VALUE_GAP = 1;

function inRows(items: readonly LabelValue[], columns: GridColumns): LabelValue[][] {
  const rows: LabelValue[][] = [];
  for (let start = 0; start < items.length; start += columns) {
    rows.push(items.slice(start, start + columns));
  }
  return rows;
}

/** Label and value pairs in equal columns; a long value wraps inside its own cell. */
export function LabelValueGrid({ items, columns = DEFAULT_COLUMNS }: LabelValueGridProps) {
  const { colours, t } = useMobileUi();
  return (
    <View style={{ gap: GRID_GAP }}>
      {inRows(items, columns).map((row, rowIndex) => (
        <View
          key={`row-${rowIndex}`}
          testID="label-value-row"
          style={{ flexDirection: 'row', gap: GRID_GAP }}
        >
          {row.map((item, cellIndex) => (
            <View
              key={`cell-${cellIndex}`}
              testID="label-value-cell"
              style={{ flex: 1, minWidth: 0, gap: LABEL_VALUE_GAP }}
            >
              <KitText
                style={{
                  fontSize: LABEL_SIZE,
                  fontWeight: '800',
                  letterSpacing: LABEL_SPACING,
                  textTransform: 'uppercase',
                  color: colours.secondary,
                }}
              >
                {item.labelKey === undefined ? item.labelText : t(item.labelKey)}
              </KitText>
              <KitText style={{ fontSize: VALUE_SIZE, fontWeight: '700', color: colours.text }}>
                {item.text}
              </KitText>
            </View>
          ))}
          {Array.from({ length: columns - row.length }, (_, gap) => (
            <View key={`gap-${gap}`} style={{ flex: 1, minWidth: 0 }} />
          ))}
        </View>
      ))}
    </View>
  );
}
