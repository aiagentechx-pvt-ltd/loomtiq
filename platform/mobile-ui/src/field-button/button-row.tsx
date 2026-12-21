import { Children, type ReactNode } from 'react';
import { View } from 'react-native';

export interface ButtonRowProps {
  /** The buttons of the row; each takes an equal share of the width. */
  children: ReactNode;
}

const ROW_GAP = 10;

/** The mockups' row of buttons: they sit side by side and share the width equally. */
export function ButtonRow({ children }: ButtonRowProps) {
  return (
    <View style={{ flexDirection: 'row', gap: ROW_GAP }}>
      {Children.map(children, (child) => (
        <View testID="button-row-cell" style={{ flex: 1 }}>
          {child}
        </View>
      ))}
    </View>
  );
}
