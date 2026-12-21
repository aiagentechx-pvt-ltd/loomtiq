import type { ReactNode } from 'react';
import { View } from 'react-native';

export interface SplitRowProps {
  left: ReactNode;
  /** Nothing when the row has only a left part. */
  right?: ReactNode;
  testID?: string;
}

const ROW_GAP = 8;

/** One line with a part at each end: a code and its tag, or a movement and its date. */
export function SplitRow({ left, right, testID }: SplitRowProps) {
  return (
    <View
      testID={testID}
      style={{ flexDirection: 'row', justifyContent: 'space-between', gap: ROW_GAP }}
    >
      <View style={{ flexShrink: 1 }}>{left}</View>
      {right}
    </View>
  );
}
