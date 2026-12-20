import type { ReactNode } from 'react';
import { View } from 'react-native';
import { MessageText } from '../message-text/message-text';
import { Viewfinder } from '../viewfinder/viewfinder';

const CARD_GAP = 10;
const VIEW_HEIGHT = 150;

export interface ViewfinderCardProps {
  /** The camera, which fills the view behind the frame and the line. */
  children?: ReactNode;
}

/** The "Scan your ID badge" card: title, a viewfinder, and a hint. */
export function ViewfinderCard({ children }: ViewfinderCardProps) {
  return (
    <View style={{ gap: CARD_GAP }}>
      <MessageText messageKey="floor.signIn.scanTitle" variant="title" />
      <Viewfinder height={VIEW_HEIGHT}>{children}</Viewfinder>
      <MessageText messageKey="floor.signIn.scanHint" variant="support" />
    </View>
  );
}
