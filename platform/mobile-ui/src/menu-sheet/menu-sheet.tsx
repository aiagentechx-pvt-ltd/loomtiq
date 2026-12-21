import type { ReactNode } from 'react';
import { Modal, Pressable, View } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { EyebrowHeading } from '../eyebrow-heading/eyebrow-heading';
import { useMobileUi } from '../provider/mobile-ui-provider';

const SHEET_RADIUS = 18;
const SHEET_PADDING = 14;
const SHEET_GAP = 10;

export interface MenuSheetProps {
  visible: boolean;
  /** Called when the backdrop is pressed or the system Back is used. */
  onClose: () => void;
  titleKey: MessageKey;
  /** Where the sheet opens from; the ☰ menu opens from the top. */
  edge?: 'top' | 'bottom';
  /** Kit parts, such as FieldButton. */
  children: ReactNode;
}

/** A sheet that opens over the screen with its title and children; a backdrop press or Back closes it. */
export function MenuSheet({ visible, onClose, titleKey, edge = 'top', children }: MenuSheetProps) {
  const { colours } = useMobileUi();
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: edge === 'top' ? 'flex-start' : 'flex-end' }}>
        <Pressable
          importantForAccessibility="no"
          testID="menu-sheet-backdrop"
          onPress={onClose}
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            backgroundColor: colours.backdrop,
          }}
        />
        <View
          testID="menu-sheet"
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          style={{
            gap: SHEET_GAP,
            padding: SHEET_PADDING,
            borderRadius: SHEET_RADIUS,
            backgroundColor: colours.surface,
          }}
        >
          <EyebrowHeading messageKey={titleKey} />
          {children}
        </View>
      </View>
    </Modal>
  );
}
