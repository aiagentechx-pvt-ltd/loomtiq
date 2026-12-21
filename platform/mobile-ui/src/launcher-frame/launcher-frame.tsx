import type { ReactNode } from 'react';
import { Platform, ScrollView, StatusBar, View } from 'react-native';
import { useMobileUi } from '../provider/mobile-ui-provider';
import { KitText } from '../kit-text/kit-text';

const STATUS_STRIP_HEIGHT = 28;
const STATUS_STRIP_FONT_SIZE = 11;

export interface LauncherFrameProps {
  unitCode: string;
  connection: 'online' | 'offline';
  /** The brand header, drawn under the status strip. */
  header: ReactNode;
  /** The bottom bar: the typed sign-in and the shared-device line. */
  footer: ReactNode;
  children: ReactNode;
}

/**
 * The signed-out page: status strip (unit on the left, connection on the right), a header,
 * scrolling content and a footer on the card surface. Android draws under the system status
 * bar, so the frame adds its height at the top.
 */
export function LauncherFrame({
  unitCode,
  connection,
  header,
  footer,
  children,
}: LauncherFrameProps) {
  const { colours, t } = useMobileUi();
  const systemBarHeight = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) : 0;
  const stripText = {
    fontSize: STATUS_STRIP_FONT_SIZE,
    fontWeight: '800',
    color: colours.chromeText,
  } as const;

  return (
    <View style={{ flex: 1, backgroundColor: colours.chromeBg }}>
      <View style={{ flex: 1, paddingTop: systemBarHeight, backgroundColor: colours.muted }}>
        <View
          style={{
            height: STATUS_STRIP_HEIGHT,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
            backgroundColor: colours.chromeBg,
          }}
        >
          <KitText style={stripText}>{t('floor.status.unit', { unit: unitCode })}</KitText>
          <KitText style={stripText}>
            {t(connection === 'online' ? 'shell.connection.online' : 'shell.connection.offline')}
          </KitText>
        </View>
        {header}
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingVertical: 14, paddingHorizontal: 16, gap: 12 }}
        >
          {children}
        </ScrollView>
        <View
          style={{
            gap: 8,
            paddingTop: 10,
            paddingHorizontal: 16,
            paddingBottom: 14,
            borderTopWidth: 1,
            borderTopColor: colours.border,
            backgroundColor: colours.surface,
          }}
        >
          {footer}
        </View>
      </View>
    </View>
  );
}
